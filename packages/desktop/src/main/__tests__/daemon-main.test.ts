/**
 * @jest-environment node
 *
 * daemon-main.ts is the headless entry point (GH #33): run as plain Node via
 * `ELECTRON_RUN_AS_NODE=1`, with no BrowserWindow, no menu, no renderer IPC. It wires
 * ConfigManager, the SqliteDatabase, CRDTManagerImpl, HeadlessSdKeyService, InstanceRegistry
 * and cli-server together using an explicit dataDir instead of `app.getPath('userData')`.
 *
 * 'electron' is mocked as the literal path string Electron resolves to under
 * ELECTRON_RUN_AS_NODE=1 (see headless.ts's isHeadlessDaemon doc comment) rather than an
 * object that throws on property access: destructuring/property access on a string yields
 * `undefined` for app/dialog/BrowserWindow, matching real runtime behavior exactly. This
 * means importing a module that happens to reference `electron` is harmless (as in real
 * ELECTRON_RUN_AS_NODE=1), while daemon-main.ts actually *calling* any Electron API (e.g.
 * `app.getPath(...)`) would throw "Cannot read properties of undefined" — which is exactly
 * the failure this test is designed to catch.
 */
jest.mock('electron', () => '/fake/path/to/electron-binary');

import { mkdtemp, rm, access } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import net from 'net';
import { bootstrapHeadlessDaemon } from '../daemon-main';
import { getProfileStorage } from '../profile-picker';

// Redirect the instance-registry/socket paths (normally under the real home directory) into
// a per-test temp dir, the same way instance-registry.test.ts does.
let testRegistryDir: string;
let testSocketDir: string;
jest.mock('@notecove/shared/constants/paths', () => {
  const { join: joinPath } = jest.requireActual<typeof import('path')>('path');
  return {
    getInstanceRegistryDir: () => testRegistryDir,
    getInstanceFilePath: (instanceId: string) => joinPath(testRegistryDir, `${instanceId}.json`),
    getSocketDir: () => testSocketDir,
    getSocketPath: (instanceId: string) => joinPath(testSocketDir, `${instanceId}.sock`),
  };
});

describe('bootstrapHeadlessDaemon', () => {
  let dataDir: string;

  beforeEach(async () => {
    // Unix socket paths have a short OS limit (~103 bytes on macOS) — keep every segment
    // of this path terse, since the mocked getSocketPath below has none of the real
    // implementation's path-shortening safeguard (@notecove/shared's own hashing fallback).
    dataDir = await mkdtemp(join(tmpdir(), 'nc-dm-data-'));
    testRegistryDir = await mkdtemp(join(tmpdir(), 'nc-dm-reg-'));
    testSocketDir = await mkdtemp(join(tmpdir(), 'nc-dm-sock-'));

    // A headless daemon with no TTY requires an existing profile to select (by name or
    // default) — selectHeadlessProfile refuses to guess interactively when isTTY is false.
    const profileStorage = getProfileStorage(dataDir);
    await profileStorage.createProfile('Test Profile', false);
  });

  afterEach(async () => {
    await rm(dataDir, { recursive: true, force: true });
    await rm(testRegistryDir, { recursive: true, force: true });
    await rm(testSocketDir, { recursive: true, force: true });
  });

  it('starts, registers in the instance registry, and serves cli-server over its Unix socket — without ever constructing a BrowserWindow/menu/renderer IPC setup', async () => {
    const instanceId = 'dm-test-1';

    const handle = await bootstrapHeadlessDaemon({
      dataDir,
      version: '9.9.9-test',
      instanceId,
      profileName: 'Test Profile',
      isTTY: false,
    });

    try {
      expect(handle.socketPath).toBe(join(testSocketDir, `${instanceId}.sock`));
      expect(handle.profileName).toBe('Test Profile');

      // Registered in the instance registry (redirected to the temp dir above).
      await expect(access(join(testRegistryDir, `${instanceId}.json`))).resolves.toBeUndefined();

      // cli-server is actually listening on the Unix socket.
      const health = await new Promise<string>((resolve, reject) => {
        const socket = net.connect(handle.socketPath, () => {
          socket.write('GET /cli/health HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n');
        });
        let data = '';
        socket.on('data', (chunk) => (data += chunk.toString()));
        socket.on('end', () => resolve(data));
        socket.on('error', reject);
      });
      expect(health).toContain('200');
    } finally {
      await handle.shutdown();
    }
  });

  it('exposes a pre-shared CLI auth token file for /cli/auth to trust (no dialog round-trip)', async () => {
    const instanceId = 'dm-test-2';

    const handle = await bootstrapHeadlessDaemon({
      dataDir,
      version: '9.9.9-test',
      instanceId,
      profileName: 'Test Profile',
      isTTY: false,
    });

    try {
      expect(handle.authToken).toMatch(/^[0-9a-f]{64}$/);
      await expect(access(join(dataDir, 'cli-auth-token'))).resolves.toBeUndefined();
    } finally {
      await handle.shutdown();
    }
  });
});
