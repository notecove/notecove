/**
 * @jest-environment node
 *
 * daemon-entry.ts is the real executable glue reached by bootstrap.ts under
 * `ELECTRON_RUN_AS_NODE=1`: parses argv into bootstrapHeadlessDaemon's options, loads/creates a
 * persisted instanceId, and reads the app version from package.json. Only the pure argv-parsing
 * piece is unit tested here — process lifecycle (signal handling, actually calling
 * bootstrapHeadlessDaemon) is covered by the real-child-process integration tier instead.
 */
import { mkdtemp, mkdir, writeFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  parseDaemonArgs,
  loadVersion,
  formatReadyMessage,
  type ReadyMessageInfo,
} from '../daemon-entry';

describe('loadVersion', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'nc-load-version-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('finds @notecove/desktop package.json several levels above a bundled chunk', async () => {
    // Mirrors electron-vite's real output layout, where daemon-entry.ts is bundled into
    // dist-electron/main/chunks/<hash>.js — three levels below the package root, not the two
    // levels that held true for the unbundled src/main/ layout this code used to assume.
    await writeFile(
      join(root, 'package.json'),
      JSON.stringify({ name: '@notecove/desktop', version: '9.9.9' })
    );
    const chunkDir = join(root, 'dist-electron', 'main', 'chunks');
    await mkdir(chunkDir, { recursive: true });

    await expect(loadVersion(chunkDir)).resolves.toBe('9.9.9');
  });

  it('finds @notecove/desktop package.json two levels above the unbundled src/main layout', async () => {
    await writeFile(
      join(root, 'package.json'),
      JSON.stringify({ name: '@notecove/desktop', version: '1.2.3' })
    );
    const srcMainDir = join(root, 'src', 'main');
    await mkdir(srcMainDir, { recursive: true });

    await expect(loadVersion(srcMainDir)).resolves.toBe('1.2.3');
  });

  it('skips a closer package.json that is not @notecove/desktop', async () => {
    await writeFile(
      join(root, 'package.json'),
      JSON.stringify({ name: '@notecove/desktop', version: '4.5.6' })
    );
    const nodeModulesPkgDir = join(root, 'dist-electron', 'main', 'node_modules', 'some-dep');
    await mkdir(nodeModulesPkgDir, { recursive: true });
    await writeFile(
      join(root, 'dist-electron', 'main', 'node_modules', 'some-dep', 'package.json'),
      JSON.stringify({ name: 'some-dep', version: '0.0.1' })
    );

    await expect(loadVersion(nodeModulesPkgDir)).resolves.toBe('4.5.6');
  });

  it('throws when no @notecove/desktop package.json is found within the search bound', async () => {
    const deepDir = join(root, 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h');
    await mkdir(deepDir, { recursive: true });

    await expect(loadVersion(deepDir)).rejects.toThrow(/@notecove\/desktop/);
  });
});

describe('formatReadyMessage', () => {
  const info: ReadyMessageInfo = {
    socketPath: '/tmp/nc-daemon/inst-1.sock',
    profileId: 'profile-abc123',
    profileName: 'Work Laptop',
    authTokenPath: '/home/user/.notecove/headless/data/cli-auth-token',
  };
  // Never passed to formatReadyMessage — ReadyMessageInfo deliberately has no field for it.
  const rawToken = 'super-secret-token-value';

  it('includes the socket, profile, and token file path', () => {
    const message = formatReadyMessage(info);

    expect(message).toContain(info.socketPath);
    expect(message).toContain(info.profileName);
    expect(message).toContain(info.authTokenPath);
  });

  it('includes a notecove init --token-file example pointing at the token file', () => {
    const message = formatReadyMessage(info);

    expect(message).toMatch(/notecove init .*--token-file/);
    expect(message).toContain(info.authTokenPath);
    expect(message).toContain(`--profile ${info.profileId}`);
  });

  it('mentions authorizing the CLI on the remote', () => {
    const message = formatReadyMessage(info);

    expect(message).toMatch(/on the remote/);
  });

  it('never includes the raw token value', () => {
    const message = formatReadyMessage(info);

    expect(message).not.toContain(rawToken);
  });
});

describe('parseDaemonArgs', () => {
  it('parses --data-dir, --instance-id and --profile', () => {
    const args = parseDaemonArgs([
      '--data-dir',
      '/tmp/nc-data',
      '--instance-id',
      'inst-1',
      '--profile',
      'Work',
    ]);

    expect(args).toEqual({ dataDir: '/tmp/nc-data', instanceId: 'inst-1', profileName: 'Work' });
  });

  it('instanceId and profileName are null when omitted', () => {
    const args = parseDaemonArgs(['--data-dir', '/tmp/nc-data']);

    expect(args).toEqual({ dataDir: '/tmp/nc-data', instanceId: null, profileName: null });
  });

  it('throws when --data-dir is missing', () => {
    expect(() => parseDaemonArgs(['--instance-id', 'inst-1'])).toThrow(/--data-dir/);
  });

  it('throws when --data-dir has no value', () => {
    expect(() => parseDaemonArgs(['--data-dir'])).toThrow(/--data-dir/);
  });
});
