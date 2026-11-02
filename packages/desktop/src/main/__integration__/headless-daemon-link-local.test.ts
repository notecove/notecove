/**
 * @jest-environment node
 *
 * Integration tier (see jest.integration.config.js — NOT part of default `pnpm test`). Builds the
 * real headless SEA binary (scripts/build-headless-sea.ts — the same script the release
 * pipeline runs; see headless-sea-build.test.ts) once, then spawns TWO instances of it directly
 * (no `electron` binary, no ELECTRON_RUN_AS_NODE — plain OS processes running the embedded Node
 * runtime), each with its own profile/HOME/data-dir, then:
 *
 *   1. creates a storage directory on daemon A (`notecove sd create`)
 *   2. seeds a second path on disk with a copy of that SD's files — `notecove link`'s own
 *      prerequisite (see website/src/content/howto/sync-storage-directories.md's
 *      "Prerequisites": "A copy of the same storage directory present at a path on each
 *      side"); `link` itself only ever bridges ongoing CRDT/activity-log sync between two
 *      already-matching `sd-id` roots, it never bootstraps a bare directory from scratch
 *   3. spawns a real `notecove link --local` subprocess (the SEA-built `notecove` CLI binary)
 *      bridging the two copies — no network/ssh, same machine
 *   4. attaches daemon B to the second path (`notecove sd attach`)
 *   5. creates a note on each daemon and asserts it converges to the other, through each
 *      daemon's own real CLI socket — never touching the other daemon's process directly
 *
 * This exercises the one combination none of the other suites cover: the real packaged
 * headless daemon's `sd create`/`sd attach` RPCs feeding a REAL `LocalFsTransport`-backed
 * `notecove link` process, as opposed to `headless-daemon-cli.test.ts` (one daemon, no link,
 * electron-run-as-node) or `cli-link-ssh-remote.spec.ts` (Electron GUI instances with
 * auto-created SDs, over ssh).
 *
 * Earlier drafts of this test spawned the daemons via `dist-electron/main/index.js` under
 * ELECTRON_RUN_AS_NODE=1 (the lightweight pattern headless-daemon-cli.test.ts uses). `sd attach`
 * crashed there with `TypeError: Cannot read properties of undefined (reading 'isPackaged')`
 * from `@electron-toolkit/utils` — its `inspectStorageDirPath` call lazily imports
 * `sd-operations-factory.js`, which Vite's chunking happens to co-locate with `menu.ts`/
 * `window-manager.ts` (GUI-only code that reads `electron.app.isPackaged` at module-load time,
 * which is `undefined` under ELECTRON_RUN_AS_NODE). That's an artifact of reusing the GUI
 * bundle as a cheap daemon stand-in, not a reachable bug in the real headless daemon —
 * build-headless-sea.ts's own build step verifies no eager top-level `electron` import is
 * reachable from the daemon entry point. Using the real SEA binary here sidesteps it entirely
 * and gives `sd attach` its first real headless-daemon coverage.
 */

import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from 'child_process';
import { mkdtemp, rm, readFile, access, realpath, cp } from 'fs/promises';
import os, { tmpdir } from 'os';
import { join } from 'path';
import { randomBytes } from 'crypto';
import { ProfileStorage } from '@notecove/shared';
import { getSdFileSystem } from '../storage/sd-file-system';
import { listInstances, isInstanceAlive } from '@notecove/shared/constants/instance-registry';
import type { RunningInstanceInfo } from '@notecove/shared/types/instance-types';
// Imports the notecove CLI sources — see headless-daemon-cli.test.ts's identical comment on
// why the CLI package's own tsconfig/eslint allowDefaultProject entries cover this file too.
import { createInitCommand } from '../../../../cli/src/commands/init';
import { createCreateCommand as createSdCreateCommand } from '../../../../cli/src/commands/sd/create';
import { createAttachCommand } from '../../../../cli/src/commands/sd/attach';
import { createCreateCommand as createNoteCreateCommand } from '../../../../cli/src/commands/note/create';
import { createListCommand as createNoteListCommand } from '../../../../cli/src/commands/note/list';
import {
  setExplicitConfigPath,
  resetExplicitConfigPath,
} from '../../../../cli/src/config/notecove-file';

const DESKTOP_ROOT = join(__dirname, '..', '..', '..');

class ExitCalled extends Error {}

interface Daemon {
  homeDir: string;
  dataDir: string;
  configDir: string;
  configPath: string;
  instanceId: string;
  profileId: string;
  profileName: string;
  child: ChildProcessWithoutNullStreams;
  childOutput: string[];
}

describe('headless daemon + notecove link --local integration', () => {
  let originalHome: string | undefined;
  let homedirSpy: jest.SpiedFunction<typeof os.homedir>;
  let daemonA: Daemon;
  let daemonB: Daemon;
  let linkProc: ChildProcessWithoutNullStreams | undefined;
  let linkOutput: string[];
  let sdPathA: string;
  let sdPathB: string;
  let consoleLogSpy: jest.SpiedFunction<typeof console.log>;
  let consoleErrorSpy: jest.SpiedFunction<typeof console.error>;
  let exitSpy: jest.SpiedFunction<typeof process.exit>;
  let buildOutDir: string;
  let binaryPath: string;
  let cliBinaryPath: string;
  let buildOutput: string;

  // See headless-sea-build.test.ts's identical comment: building the SEA binary rebuilds
  // native modules for plain Node's ABI, bundles with esbuild, and injects the blob via
  // postject — measured around 15-30s on a warm host; the 180s margin is headroom for a
  // cold/loaded CI box. Built once for both daemons spawned by this suite.
  beforeAll(async () => {
    buildOutDir = await mkdtemp(join(tmpdir(), 'nc-link-integration-build-'));
    try {
      buildOutput = execFileSync(
        'pnpm',
        ['run', 'build:headless-sea', '--', '--out', buildOutDir],
        { cwd: DESKTOP_ROOT, encoding: 'utf-8' }
      );
    } catch (err) {
      const stdout = (err as { stdout?: string }).stdout ?? '';
      const stderr = (err as { stderr?: string }).stderr ?? '';
      throw new Error(`build:headless-sea failed.\nstdout:\n${stdout}\nstderr:\n${stderr}`, {
        cause: err,
      });
    }
    binaryPath = join(buildOutDir, 'notecove-headless');
    cliBinaryPath = join(buildOutDir, 'notecove');
    await access(binaryPath);
    await access(cliBinaryPath);
  }, 180000);

  afterAll(async () => {
    await rm(buildOutDir, { recursive: true, force: true });
  });

  async function spawnDaemon(profileName: string): Promise<Daemon> {
    const homeDir = await mkdtemp(join(tmpdir(), 'nc-integration-home-'));
    const dataDir = await mkdtemp(join(tmpdir(), 'nc-integration-data-'));
    const configDir = await mkdtemp(join(tmpdir(), 'nc-integration-config-'));

    const profile = await new ProfileStorage(getSdFileSystem(), dataDir).createProfile(
      profileName,
      false
    );
    const profileId = profile.id;
    const instanceId = randomBytes(8).toString('hex');

    const childOutput: string[] = [];
    // The SEA binary embeds the Node runtime itself -- spawned directly, with no `electron`
    // binary and no ELECTRON_RUN_AS_NODE. See this file's top comment for why.
    const child = spawn(
      binaryPath,
      ['--data-dir', dataDir, '--instance-id', instanceId, '--profile', profileName],
      {
        env: { ...process.env, HOME: homeDir },
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    child.stdout.on('data', (chunk: Buffer) => childOutput.push(chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => childOutput.push(chunk.toString()));

    return {
      homeDir,
      dataDir,
      configDir,
      configPath: join(configDir, '.notecove'),
      instanceId,
      profileId,
      profileName,
      child,
      childOutput,
    };
  }

  // See headless-daemon-cli.test.ts's identical comment: a cold daemon boot measured well
  // under 2s once correctly isolated from the real machine's HOME; the margin here is just
  // headroom for a loaded CI box.
  async function waitForInstance(daemon: Daemon, timeoutMs = 20000): Promise<RunningInstanceInfo> {
    const deadline = Date.now() + timeoutMs;
    let lastInstances: RunningInstanceInfo[] = [];
    while (Date.now() < deadline) {
      const instances = await listInstances();
      lastInstances = instances;
      const instance = instances.find(
        (i) => i.instanceId === daemon.instanceId && isInstanceAlive(i)
      );
      if (instance) return instance;
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(
      `Daemon never registered instance ${daemon.instanceId} within ${timeoutMs}ms.\n` +
        `lastInstances=${JSON.stringify(lastInstances)}\n` +
        `build output:\n${buildOutput}\nchild output:\n${daemon.childOutput.join('')}`
    );
  }

  async function waitForAuthToken(daemon: Daemon, timeoutMs = 10000): Promise<string> {
    const tokenPath = join(daemon.dataDir, 'cli-auth-token');
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        return (await readFile(tokenPath, 'utf-8')).trim();
      } catch {
        await new Promise((r) => setTimeout(r, 200));
      }
    }
    throw new Error(`cli-auth-token never appeared at ${tokenPath}`);
  }

  /**
   * Every CLI command object resolves "which running instance matches this profile" via
   * `listInstances()`, which reads the instance-registry dir under `os.homedir()` at call
   * time — there's no socket path stored in the written `.notecove` config. With two daemons
   * registered under two different homeDirs in the SAME test process, the homedir mock (see
   * headless-daemon-cli.test.ts's comment on why Jest needs this spy at all) and the active
   * config path must be switched together before every command, depending on which daemon
   * that command is meant to reach.
   */
  function useDaemon(daemon: Daemon): void {
    homedirSpy.mockReturnValue(daemon.homeDir);
    setExplicitConfigPath(daemon.configPath);
  }

  async function initDaemon(daemon: Daemon): Promise<void> {
    useDaemon(daemon);
    const token = await waitForAuthToken(daemon);
    await createInitCommand().parseAsync(
      ['node', 'init', '--profile', daemon.profileId, '--all-notes', '--sd-admin', '--token', token],
      { from: 'node' }
    );
  }

  async function listNoteIds(daemon: Daemon): Promise<string[]> {
    useDaemon(daemon);
    consoleLogSpy.mockClear();
    await createNoteListCommand().parseAsync(['node', 'list', '--json'], { from: 'node' });
    const notes = JSON.parse(consoleLogSpy.mock.calls.at(-1)?.[0] as string) as Array<{
      id: string;
    }>;
    return notes.map((n) => n.id);
  }

  async function waitForNote(daemon: Daemon, noteId: string, timeoutMs = 60000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    let lastIds: string[] = [];
    while (Date.now() < deadline) {
      lastIds = await listNoteIds(daemon);
      if (lastIds.includes(noteId)) return;
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error(
      `Note ${noteId} never synced to ${daemon.profileName} within ${timeoutMs}ms. ` +
        `Last seen ids: ${JSON.stringify(lastIds)}\nlink output:\n${linkOutput.join('')}`
    );
  }

  async function killChild(child: ChildProcessWithoutNullStreams | undefined): Promise<void> {
    if (!child || child.exitCode !== null || child.killed) return;
    await new Promise<void>((resolve) => {
      const timeout = setTimeout(() => {
        child.kill('SIGKILL');
        resolve();
      }, 5000);
      child.once('exit', () => {
        clearTimeout(timeout);
        resolve();
      });
      child.kill('SIGTERM');
    });
  }

  beforeEach(async () => {
    originalHome = process.env.HOME;
    // getSocketPath/InstanceRegistry resolve under os.homedir() with no override hook of their
    // own — see headless-daemon-cli.test.ts's comment for why this spy is needed at all under
    // Jest's node test environment.
    homedirSpy = jest.spyOn(os, 'homedir').mockReturnValue('');

    daemonA = await spawnDaemon('integration-link-a');
    daemonB = await spawnDaemon('integration-link-b');

    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    exitSpy = jest.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new ExitCalled(`process.exit(${code ?? 0})`);
    }) as never);

    useDaemon(daemonA);
    await waitForInstance(daemonA);
    useDaemon(daemonB);
    await waitForInstance(daemonB);

    linkProc = undefined;
    linkOutput = [];
    sdPathA = await realpath(await mkdtemp(join(tmpdir(), 'nc-integration-sd-a-')));
    sdPathB = await realpath(await mkdtemp(join(tmpdir(), 'nc-integration-sd-b-')));
  }, 30000);

  afterEach(async () => {
    consoleLogSpy.mockRestore();
    consoleErrorSpy.mockRestore();
    exitSpy.mockRestore();
    resetExplicitConfigPath();

    if (linkProc) linkProc.kill('SIGTERM');
    await killChild(daemonA?.child);
    await killChild(daemonB?.child);

    process.env.HOME = originalHome;
    homedirSpy.mockRestore();

    for (const dir of [
      daemonA?.homeDir,
      daemonA?.dataDir,
      daemonA?.configDir,
      daemonB?.homeDir,
      daemonB?.dataDir,
      daemonB?.configDir,
      sdPathA,
      sdPathB,
    ]) {
      if (dir) await rm(dir, { recursive: true, force: true });
    }
  }, 20000);

  it(
    'replicates notes created on either headless daemon to the other via notecove link --local',
    async () => {
      await initDaemon(daemonA);
      await initDaemon(daemonB);

      // --- create the SD on daemon A ---
      useDaemon(daemonA);
      consoleLogSpy.mockClear();
      await createSdCreateCommand().parseAsync(
        ['node', 'create', 'Link Local Integration SD', '--path', sdPathA, '--json'],
        { from: 'node' }
      );
      const sd = JSON.parse(consoleLogSpy.mock.calls.at(-1)?.[0] as string) as {
        id: string;
        path: string;
      };
      expect(sd.id).toBeTruthy();

      // `notecove link` only bridges ongoing sync between two roots that already carry the
      // same sd-id; seed sdPathB with a copy of sdPathA's initial (empty) SD structure, per
      // the documented prerequisite.
      await cp(sdPathA, sdPathB, { recursive: true });

      // --- bridge sdPathA <-> sdPathB with a real `notecove link --local` subprocess ---
      const linkDbDir = await mkdtemp(join(tmpdir(), 'nc-integration-link-db-'));
      linkProc = spawn(
        cliBinaryPath,
        [
          'link',
          '--root',
          sdPathA,
          '--sd-id',
          sd.id,
          '--local',
          sdPathB,
          '--db-path',
          join(linkDbDir, 'root.sqlite'),
          '--local-db-path',
          join(linkDbDir, 'local-target.sqlite'),
        ],
        { stdio: ['ignore', 'pipe', 'pipe'] }
      );
      linkProc.stdout.on('data', (chunk: Buffer) => linkOutput.push(chunk.toString()));
      linkProc.stderr.on('data', (chunk: Buffer) => linkOutput.push(chunk.toString()));

      try {
        // --- wait for sdPathB to be recognized as a storage directory, then attach daemon B ---
        const deadline = Date.now() + 30000;
        let attached = false;
        let lastError: unknown;
        while (Date.now() < deadline && !attached) {
          useDaemon(daemonB);
          consoleErrorSpy.mockClear();
          try {
            await createAttachCommand().parseAsync(
              ['node', 'attach', 'Link Local Integration SD', '--path', sdPathB, '--json'],
              { from: 'node' }
            );
            attached = true;
          } catch (err) {
            lastError = `${String(err)} | console.error: ${JSON.stringify(consoleErrorSpy.mock.calls)}`;
            await new Promise((r) => setTimeout(r, 500));
          }
        }
        if (!attached) {
          throw new Error(
            `sd attach on daemon B never succeeded within 30000ms: ${String(lastError)}\n` +
              `link output:\n${linkOutput.join('')}\n` +
              `daemon B output:\n${daemonB.childOutput.join('')}`
          );
        }

        // --- bidirectional note convergence ---
        useDaemon(daemonA);
        consoleLogSpy.mockClear();
        await createNoteCreateCommand().parseAsync(
          ['node', 'create', '--content', 'Note created on daemon A', '--json'],
          { from: 'node' }
        );
        const noteFromA = JSON.parse(consoleLogSpy.mock.calls.at(-1)?.[0] as string) as {
          id: string;
        };
        await waitForNote(daemonB, noteFromA.id);

        useDaemon(daemonB);
        consoleLogSpy.mockClear();
        await createNoteCreateCommand().parseAsync(
          ['node', 'create', '--content', 'Note created on daemon B', '--json'],
          { from: 'node' }
        );
        const noteFromB = JSON.parse(consoleLogSpy.mock.calls.at(-1)?.[0] as string) as {
          id: string;
        };
        await waitForNote(daemonA, noteFromB.id);
      } finally {
        if (linkProc) linkProc.kill('SIGTERM');
        await rm(linkDbDir, { recursive: true, force: true });
      }
    },
    120000
  );
});
