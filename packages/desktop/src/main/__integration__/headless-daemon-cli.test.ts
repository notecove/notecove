/**
 * @jest-environment node
 *
 * Integration tier (see jest.integration.config.js — NOT part of default `pnpm test`). Spawns the
 * real compiled headless daemon (dist-electron/main/index.js, produced by `pretest:integration`)
 * as a genuine ELECTRON_RUN_AS_NODE=1 child process, then drives the real `notecove init` /
 * `notecove project list` CLI command objects against its real Unix socket. This is the only tier
 * that exercises bootstrap.ts's headless dispatch, daemon-entry.ts, and the pre-shared-token
 * CLI-auth flow end to end through a real separate OS process — none of that is reachable from a
 * unit test, which mocks `electron` and never spawns anything.
 */

import { spawn, type ChildProcessWithoutNullStreams } from 'child_process';
import { mkdtemp, rm, readFile, writeFile, access, realpath } from 'fs/promises';
import os, { tmpdir } from 'os';
import { join } from 'path';
import { randomBytes } from 'crypto';
import { ProfileStorage } from '@notecove/shared';
import { getHeadlessCliAuthTokenPath } from '@notecove/shared/constants/paths';
import { getSdFileSystem } from '../storage/sd-file-system';
import { listInstances, isInstanceAlive } from '@notecove/shared/constants/instance-registry';
import type { RunningInstanceInfo } from '@notecove/shared/types/instance-types';
// Imports the notecove CLI sources, which are checked/linted by the CLI package's own config —
// see the desktop tsconfig.json `exclude` and eslint.config.mjs `allowDefaultProject` entries for
// this file (same pattern as cli-server/__tests__/cli-sd-encryption-integration.test.ts).
import { createInitCommand } from '../../../../cli/src/commands/init';
import { listCommand as projectListCommand } from '../../../../cli/src/commands/project/list';
import { createCommand as projectCreateCommand } from '../../../../cli/src/commands/project/create';
import { createCreateCommand as createSdCreateCommand } from '../../../../cli/src/commands/sd/create';
import { createCreateCommand as createTaskCreateCommand } from '../../../../cli/src/commands/task/create';
import { listCommand as taskListCommand } from '../../../../cli/src/commands/task/list';
import { createCreateCommand as createNoteCreateCommand } from '../../../../cli/src/commands/note/create';
import { createListCommand as createNoteListCommand } from '../../../../cli/src/commands/note/list';
import {
  setExplicitConfigPath,
  resetExplicitConfigPath,
} from '../../../../cli/src/config/notecove-file';

const MAIN_PATH = join(__dirname, '..', '..', '..', 'dist-electron', 'main', 'index.js');

class ExitCalled extends Error {}

describe('headless daemon + real CLI integration', () => {
  let homeDir: string;
  let dataDir: string;
  let configDir: string;
  let originalHome: string | undefined;
  let homedirSpy: jest.SpiedFunction<typeof os.homedir>;
  let child: ChildProcessWithoutNullStreams | undefined;
  let instanceId: string;
  let profileId: string;
  let profileName: string;
  let childOutput: string[];
  let consoleLogSpy: jest.SpiedFunction<typeof console.log>;
  let consoleErrorSpy: jest.SpiedFunction<typeof console.error>;
  let exitSpy: jest.SpiedFunction<typeof process.exit>;

  beforeAll(async () => {
    try {
      await access(MAIN_PATH);
    } catch {
      throw new Error(
        `Built app not found at ${MAIN_PATH}. Run \`pnpm pretest:integration\` before ` +
          '`pnpm test:integration`.'
      );
    }
  });

  // A cold daemon boot (spawn + full migration chain against a brand-new better-sqlite3
  // database + registry write) measured well under 2s end-to-end once the test was correctly
  // isolated from the real machine's HOME (see the homedirSpy comment in beforeEach) — the
  // generous margin here is just headroom for a loaded CI box, not expected real-world cost.
  async function waitForInstance(timeoutMs = 20000): Promise<RunningInstanceInfo> {
    const deadline = Date.now() + timeoutMs;
    let lastInstances: RunningInstanceInfo[] = [];
    while (Date.now() < deadline) {
      const instances = await listInstances();
      lastInstances = instances;
      const instance = instances.find((i) => i.instanceId === instanceId && isInstanceAlive(i));
      if (instance) return instance;
      await new Promise((r) => setTimeout(r, 200));
    }
    const { getInstanceRegistryDir } = await import('@notecove/shared/constants/paths');
    throw new Error(
      `Daemon never registered instance ${instanceId} within ${timeoutMs}ms.\n` +
        `registryDir=${getInstanceRegistryDir()}\n` +
        `lastInstances=${JSON.stringify(lastInstances)}\n` +
        `child output:\n` +
        childOutput.join('')
    );
  }

  async function waitForAuthToken(timeoutMs = 10000): Promise<string> {
    const tokenPath = getHeadlessCliAuthTokenPath(dataDir);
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

  beforeEach(async () => {
    originalHome = process.env.HOME;
    homeDir = await mkdtemp(join(tmpdir(), 'nc-integration-home-'));
    dataDir = await mkdtemp(join(tmpdir(), 'nc-integration-data-'));
    configDir = await mkdtemp(join(tmpdir(), 'nc-integration-config-'));
    // getSocketPath/InstanceRegistry resolve under os.homedir() with no override hook of their
    // own. The spawned child gets HOME explicitly in its own `env` below, which is sufficient for
    // it (a real OS-level env var, read via libuv's getenv()). This process's own registry reads
    // need a different mechanism: Jest's node test environment doesn't propagate a live
    // process.env.HOME mutation down to libuv's getenv("HOME") the way plain Node does, so
    // os.homedir() here would keep returning the real machine home (and thus see any real running
    // instance) without this spy. Confirmed via a standalone debug test before adding this.
    homedirSpy = jest.spyOn(os, 'homedir').mockReturnValue(homeDir);
    process.env.HOME = homeDir;

    profileName = 'integration-test';
    const profile = await new ProfileStorage(getSdFileSystem(), dataDir).createProfile(
      profileName,
      false
    );
    profileId = profile.id;
    instanceId = randomBytes(8).toString('hex');

    childOutput = [];
    const electronBinaryPath = jest.requireActual<string>('electron');
    child = spawn(
      electronBinaryPath,
      [MAIN_PATH, '--data-dir', dataDir, '--instance-id', instanceId, '--profile', profileName],
      {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', HOME: homeDir },
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    child.stdout.on('data', (chunk: Buffer) => childOutput.push(chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => childOutput.push(chunk.toString()));

    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    exitSpy = jest.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new ExitCalled(`process.exit(${code ?? 0})`);
    }) as never);

    await waitForInstance();
  }, 25000);

  afterEach(async () => {
    consoleLogSpy.mockRestore();
    consoleErrorSpy.mockRestore();
    exitSpy.mockRestore();
    resetExplicitConfigPath();

    if (child && child.exitCode === null && !child.killed) {
      const dyingChild = child;
      await new Promise<void>((resolve) => {
        const timeout = setTimeout(() => {
          dyingChild.kill('SIGKILL');
          resolve();
        }, 5000);
        dyingChild.once('exit', () => {
          clearTimeout(timeout);
          resolve();
        });
        dyingChild.kill('SIGTERM');
      });
    }
    child = undefined;

    process.env.HOME = originalHome;
    homedirSpy.mockRestore();
    await rm(homeDir, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
    await rm(configDir, { recursive: true, force: true });
  }, 15000);

  it('registers the real spawned daemon in the instance registry under its own profile', async () => {
    const instance = await waitForInstance();
    expect(instance.profileId).toBe(profileId);
    expect(instance.profileName).toBe(profileName);
  });

  it('rejects notecove init when the pre-shared token is wrong', async () => {
    await waitForAuthToken();
    const configPath = join(configDir, '.notecove');
    setExplicitConfigPath(configPath);

    await expect(
      createInitCommand().parseAsync(
        [
          'node',
          'init',
          '--profile',
          profileId,
          '--tasks-project',
          'TEST',
          '--token',
          'wrong-token',
        ],
        { from: 'node' }
      )
    ).rejects.toThrow(ExitCalled);

    expect(consoleErrorSpy.mock.calls.flat().join(' ')).toMatch(/denied/i);
    await expect(access(configPath)).rejects.toThrow();
  });

  it('completes init with the correct pre-shared token and drives an authenticated request', async () => {
    const token = await waitForAuthToken();
    const configPath = join(configDir, '.notecove');
    setExplicitConfigPath(configPath);

    await createInitCommand().parseAsync(
      ['node', 'init', '--profile', profileId, '--tasks-project', 'TEST', '--token', token],
      { from: 'node' }
    );

    const written = JSON.parse(await readFile(configPath, 'utf-8')) as { sharedSecret: string };
    expect(written.sharedSecret).toBeTruthy();

    consoleLogSpy.mockClear();
    await projectListCommand.parseAsync(['node', 'list', '--json'], { from: 'node' });

    const jsonCall = consoleLogSpy.mock.calls.at(-1)?.[0];
    expect(() => JSON.parse(jsonCall as string)).not.toThrow();
    expect(JSON.parse(jsonCall as string)).toEqual([]);
  });

  it('completes init with --token-file pointing at the real cli-auth-token file', async () => {
    await waitForAuthToken();
    const configPath = join(configDir, '.notecove');
    setExplicitConfigPath(configPath);
    const tokenFilePath = getHeadlessCliAuthTokenPath(dataDir);

    await createInitCommand().parseAsync(
      [
        'node',
        'init',
        '--profile',
        profileId,
        '--tasks-project',
        'TEST',
        '--token-file',
        tokenFilePath,
      ],
      { from: 'node' }
    );

    const written = JSON.parse(await readFile(configPath, 'utf-8')) as { sharedSecret: string };
    expect(written.sharedSecret).toBeTruthy();

    consoleLogSpy.mockClear();
    await projectListCommand.parseAsync(['node', 'list', '--json'], { from: 'node' });

    const jsonCall = consoleLogSpy.mock.calls.at(-1)?.[0];
    expect(JSON.parse(jsonCall as string)).toEqual([]);
  });

  it('rejects notecove init when the profile does not match any running instance', async () => {
    const token = await waitForAuthToken();
    const configPath = join(configDir, '.notecove');
    setExplicitConfigPath(configPath);

    await expect(
      createInitCommand().parseAsync(
        [
          'node',
          'init',
          '--profile',
          'no-such-profile-id',
          '--tasks-project',
          'TEST',
          '--token',
          token,
        ],
        { from: 'node' }
      )
    ).rejects.toThrow(ExitCalled);

    expect(consoleErrorSpy.mock.calls.flat().join(' ')).toMatch(
      /no running notecove instance found for profile/i
    );
    await expect(access(configPath)).rejects.toThrow();
  });

  it('fails a non-interactive command when its config profile does not match any running instance', async () => {
    const token = await waitForAuthToken();
    const configPath = join(configDir, '.notecove');
    setExplicitConfigPath(configPath);

    await createInitCommand().parseAsync(
      ['node', 'init', '--profile', profileId, '--tasks-project', 'TEST', '--token', token],
      { from: 'node' }
    );

    // Every command besides `init` re-resolves the running instance from the config's
    // profileId the same way `init` does (see getClient in cli/src/utils/index.ts) — editing
    // the written config to a profile nothing is running under exercises that exact path
    // without needing a second real daemon.
    const written = JSON.parse(await readFile(configPath, 'utf-8')) as Record<string, unknown>;
    written.profileId = 'no-such-profile-id';
    await writeFile(configPath, JSON.stringify(written));

    consoleErrorSpy.mockClear();
    await expect(
      projectListCommand.parseAsync(['node', 'list', '--json'], { from: 'node' })
    ).rejects.toThrow(ExitCalled);

    expect(consoleErrorSpy.mock.calls.flat().join(' ')).toMatch(
      /no running notecove instance found for profile/i
    );
  });

  it('creates and lists a task and a note through the CLI, asserting JSON output and exit codes', async () => {
    const token = await waitForAuthToken();
    const configPath = join(configDir, '.notecove');
    setExplicitConfigPath(configPath);

    await createInitCommand().parseAsync(
      [
        'node',
        'init',
        '--profile',
        profileId,
        '--all-tasks',
        '--all-notes',
        '--sd-admin',
        '--token',
        token,
      ],
      { from: 'node' }
    );

    // A brand-new daemon/profile has zero storage directories and zero projects — both a task
    // and a note need at least one SD to exist first, and a task also needs its project.
    // realpath: on macOS, tmpdir() is under /var, a symlink to /private/var. The SD
    // file-system layer resolves paths to their real location internally, so creating the SD
    // at the symlinked path while later storage reads resolve the real one causes task/note
    // creation to appear to succeed while the immediate read-back after creation can never
    // find the data (see cli-sd-encryption-integration.test.ts's identical realpath call).
    const sdPath = await realpath(await mkdtemp(join(tmpdir(), 'nc-integration-sd-')));
    consoleLogSpy.mockClear();
    await createSdCreateCommand().parseAsync(
      ['node', 'create', 'Integration SD', '--path', sdPath, '--json'],
      { from: 'node' }
    );
    const sd = JSON.parse(consoleLogSpy.mock.calls.at(-1)?.[0] as string) as { id: string };
    expect(sd.id).toBeTruthy();

    await projectCreateCommand.parseAsync(
      ['node', 'create', 'Integration Project', '--slug', 'TEST'],
      {
        from: 'node',
      }
    );

    // --- task CRUD ---
    consoleLogSpy.mockClear();
    consoleErrorSpy.mockClear();
    await createTaskCreateCommand().parseAsync(
      ['node', 'create', 'Integration task', '--project', 'TEST', '--json'],
      { from: 'node' }
    );
    const createdTask = JSON.parse(consoleLogSpy.mock.calls.at(-1)?.[0] as string) as {
      id: string;
      title: string;
      slug: { full: string };
    };
    expect(createdTask.title).toBe('Integration task');
    expect(createdTask.slug.full).toMatch(/^TEST-/);

    consoleLogSpy.mockClear();
    await taskListCommand.parseAsync(['node', 'list', '--project', 'TEST', '--json'], {
      from: 'node',
    });
    const taskList = JSON.parse(consoleLogSpy.mock.calls.at(-1)?.[0] as string) as Array<{
      id: string;
    }>;
    expect(taskList).toHaveLength(1);
    expect(taskList[0]?.id).toBe(createdTask.id);

    // Exit-code path: creating a task against a project that was never created fails cleanly.
    consoleErrorSpy.mockClear();
    exitSpy.mockClear();
    await expect(
      createTaskCreateCommand().parseAsync(
        ['node', 'create', 'Orphan task', '--project', 'NOPE', '--json'],
        { from: 'node' }
      )
    ).rejects.toThrow(ExitCalled);
    expect(consoleErrorSpy.mock.calls.flat().join(' ')).toMatch(/failed to create task/i);
    expect(exitSpy).toHaveBeenCalledWith(1);

    // --- note CRUD ---
    consoleLogSpy.mockClear();
    await createNoteCreateCommand().parseAsync(
      ['node', 'create', '--content', 'Integration note content', '--json'],
      { from: 'node' }
    );
    const createdNote = JSON.parse(consoleLogSpy.mock.calls.at(-1)?.[0] as string) as {
      id: string;
      contentPreview: string;
    };
    expect(createdNote.contentPreview).toContain('Integration note content');

    consoleLogSpy.mockClear();
    await createNoteListCommand().parseAsync(['node', 'list', '--json'], { from: 'node' });
    const noteList = JSON.parse(consoleLogSpy.mock.calls.at(-1)?.[0] as string) as Array<{
      id: string;
    }>;
    expect(noteList).toHaveLength(1);
    expect(noteList[0]?.id).toBe(createdNote.id);

    await rm(sdPath, { recursive: true, force: true });
  });
});
