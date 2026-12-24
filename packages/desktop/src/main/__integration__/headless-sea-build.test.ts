/**
 * @jest-environment node
 *
 * Integration tier (see jest.integration.config.js — NOT part of default `pnpm test`). Builds the
 * real headless SEA binary (scripts/build-headless-sea.ts — the same script the release pipeline
 * runs) into a scratch dir, then spawns that binary DIRECTLY as its own process (no `electron`
 * binary, no ELECTRON_RUN_AS_NODE — a plain OS process running the embedded Node runtime) and
 * drives real `notecove` CLI command objects against its real Unix socket. This is the only tier
 * that exercises the actual packaged SEA artifact end to end; headless-daemon-cli.test.ts covers
 * the same daemon logic via the electron-run-as-node path and does the exhaustive CLI CRUD
 * coverage, so this file only needs to prove the SEA packaging itself works, not re-cover CLI
 * behavior.
 */

import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from 'child_process';
import { mkdtemp, rm, readFile, access } from 'fs/promises';
import os, { tmpdir } from 'os';
import { join } from 'path';
import { randomBytes } from 'crypto';
import { ProfileStorage } from '@notecove/shared';
import { getSdFileSystem } from '../storage/sd-file-system';
import { listInstances, isInstanceAlive } from '@notecove/shared/constants/instance-registry';
import type { RunningInstanceInfo } from '@notecove/shared/types/instance-types';
// Imports the notecove CLI sources, same cross-package pattern as headless-daemon-cli.test.ts.
import { createInitCommand } from '../../../../cli/src/commands/init';
import { listCommand as projectListCommand } from '../../../../cli/src/commands/project/list';
import {
  setExplicitConfigPath,
  resetExplicitConfigPath,
} from '../../../../cli/src/config/notecove-file';

const DESKTOP_ROOT = join(__dirname, '..', '..', '..');

class ExitCalled extends Error {}

describe('headless SEA binary + real CLI integration', () => {
  let buildOutDir: string;
  let binaryPath: string;
  let cliBinaryPath: string;
  let buildOutput: string;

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

  // Building the SEA binary rebuilds native modules for plain Node's ABI (not Electron's),
  // bundles with esbuild, generates the SEA blob, and injects it via postject — measured around
  // 15-30s on a warm host; the 180s margin here is headroom for a cold/loaded CI box.
  beforeAll(async () => {
    buildOutDir = await mkdtemp(join(tmpdir(), 'nc-sea-integration-build-'));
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
      `SEA daemon never registered instance ${instanceId} within ${timeoutMs}ms.\n` +
        `registryDir=${getInstanceRegistryDir()}\n` +
        `lastInstances=${JSON.stringify(lastInstances)}\n` +
        `build output:\n${buildOutput}\n` +
        `child output:\n${childOutput.join('')}`
    );
  }

  async function waitForAuthToken(timeoutMs = 10000): Promise<string> {
    const tokenPath = join(dataDir, 'cli-auth-token');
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
    homeDir = await mkdtemp(join(tmpdir(), 'nc-sea-integration-home-'));
    dataDir = await mkdtemp(join(tmpdir(), 'nc-sea-integration-data-'));
    configDir = await mkdtemp(join(tmpdir(), 'nc-sea-integration-config-'));
    // See headless-daemon-cli.test.ts for why both the spy and the env var are needed.
    homedirSpy = jest.spyOn(os, 'homedir').mockReturnValue(homeDir);
    process.env.HOME = homeDir;

    profileName = 'sea-integration-test';
    const profile = await new ProfileStorage(getSdFileSystem(), dataDir).createProfile(
      profileName,
      false
    );
    profileId = profile.id;
    instanceId = randomBytes(8).toString('hex');

    childOutput = [];
    // The SEA binary embeds the Node runtime itself -- spawned directly, with no `electron`
    // binary and no ELECTRON_RUN_AS_NODE, unlike headless-daemon-cli.test.ts.
    child = spawn(
      binaryPath,
      ['--data-dir', dataDir, '--instance-id', instanceId, '--profile', profileName],
      {
        env: { ...process.env, HOME: homeDir },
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

  it('also builds the notecove CLI as its own self-contained SEA binary in the same output dir', () => {
    const version = execFileSync(cliBinaryPath, ['--version'], { encoding: 'utf-8' }).trim();
    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('registers the real spawned SEA-binary daemon in the instance registry under its own profile', async () => {
    const instance = await waitForInstance();
    expect(instance.profileId).toBe(profileId);
    expect(instance.profileName).toBe(profileName);
  });

  it('completes init with the correct pre-shared token and drives an authenticated request over the real socket', async () => {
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
});
