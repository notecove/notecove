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

// SDWatcherManager itself is covered by its own unit tests; here we only need to verify
// bootstrapHeadlessDaemon wires it up correctly (constructed, eventBus set, setupSDWatchers
// called per loaded SD, runInitialSync awaited) without pulling in real file watchers.
const mockSetEventBus = jest.fn();
const mockRunInitialSync = jest.fn().mockResolvedValue(undefined);
const mockSetupSDWatchers = jest.fn().mockResolvedValue({ runInitialSync: mockRunInitialSync });
const mockSDWatcherManagerCtor = jest.fn();
const mockStartPollingGroup = jest.fn();
const mockRunFullRepoll = jest.fn().mockResolvedValue(undefined);
const mockStartFullRepollTimer = jest.fn();
const mockStopPollingGroup = jest.fn();
const mockWaitForPendingSyncs = jest.fn().mockResolvedValue(undefined);
const mockCleanupAllWatchers = jest.fn().mockResolvedValue(undefined);
jest.mock('../sd-watcher-manager', () => ({
  SDWatcherManager: class {
    constructor(...args: unknown[]) {
      mockSDWatcherManagerCtor(...args);
    }
    setEventBus = mockSetEventBus;
    setupSDWatchers = mockSetupSDWatchers;
    startPollingGroup = mockStartPollingGroup;
    runFullRepoll = mockRunFullRepoll;
    startFullRepollTimer = mockStartFullRepollTimer;
    stopPollingGroup = mockStopPollingGroup;
    waitForPendingSyncs = mockWaitForPendingSyncs;
    cleanupAllWatchers = mockCleanupAllWatchers;
  },
}));

import { mkdtemp, rm, access } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import net from 'net';
import http from 'http';
import { bootstrapHeadlessDaemon } from '../daemon-main';
import { getProfileStorage } from '../profile-picker';
import { BetterSqliteAdapter, SqliteDatabase } from '../database';
import { EventBus } from '../events/event-bus';

/** POST a JSON body to the daemon's cli-server over its Unix socket, as the real CLI does. */
function postJson(
  socketPath: string,
  path: string,
  body: unknown
): Promise<{ statusCode: number; body: string }> {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const req = http.request(
      {
        socketPath,
        path,
        method: 'POST',
        headers: {
          authorization: 'Bearer test-secret',
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(payload),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () =>
          resolve({ statusCode: res.statusCode ?? 0, body: Buffer.concat(chunks).toString() })
        );
        res.on('error', reject);
      }
    );
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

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
    mockSetEventBus.mockClear();
    mockRunInitialSync.mockClear();
    mockSetupSDWatchers.mockClear();
    mockSDWatcherManagerCtor.mockClear();
    mockStartPollingGroup.mockClear();
    mockRunFullRepoll.mockClear();
    mockStartFullRepollTimer.mockClear();
    mockStopPollingGroup.mockClear();
    mockWaitForPendingSyncs.mockClear();
    mockCleanupAllWatchers.mockClear();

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

  it('wires SDWatcherManager for each loaded SD and awaits its initial sync before returning', async () => {
    const instanceId = 'dm-test-3';

    const profileStorage = getProfileStorage(dataDir);
    const profile = await profileStorage.createProfile('SD Profile', false);
    const dbPath = profileStorage.getProfileDatabasePath(profile.id);
    const setupAdapter = new BetterSqliteAdapter(dbPath);
    const setupDatabase = new SqliteDatabase(setupAdapter);
    await setupDatabase.initialize();
    const sdPath = await mkdtemp(join(tmpdir(), 'nc-dm-sd-'));
    await setupDatabase.createStorageDir('test-sd-1', 'Test SD', sdPath);
    await setupDatabase.close();

    const handle = await bootstrapHeadlessDaemon({
      dataDir,
      version: '9.9.9-test',
      instanceId,
      profileName: 'SD Profile',
      isTTY: false,
    });

    try {
      expect(mockSDWatcherManagerCtor).toHaveBeenCalledTimes(1);
      expect(mockSetEventBus).toHaveBeenCalledWith(expect.any(EventBus));
      expect(mockSetupSDWatchers).toHaveBeenCalledWith(
        'test-sd-1',
        sdPath,
        expect.anything(),
        profile.id,
        instanceId,
        expect.anything(),
        expect.anything(),
        expect.anything()
      );
      expect(mockRunInitialSync).toHaveBeenCalledTimes(1);
    } finally {
      await handle.shutdown();
      await rm(sdPath, { recursive: true, force: true });
    }
  });

  it('starts the polling group and full repoll lifecycle once boot-time initial syncs resolve', async () => {
    const instanceId = 'dm-test-5';

    const profileStorage = getProfileStorage(dataDir);
    const profile = await profileStorage.createProfile('Polling Profile', false);
    const dbPath = profileStorage.getProfileDatabasePath(profile.id);
    const setupAdapter = new BetterSqliteAdapter(dbPath);
    const setupDatabase = new SqliteDatabase(setupAdapter);
    await setupDatabase.initialize();
    const sdPath = await mkdtemp(join(tmpdir(), 'nc-dm-sd-'));
    await setupDatabase.createStorageDir('test-sd-2', 'Test SD', sdPath);
    await setupDatabase.close();

    const handle = await bootstrapHeadlessDaemon({
      dataDir,
      version: '9.9.9-test',
      instanceId,
      profileName: 'Polling Profile',
      isTTY: false,
    });

    try {
      // Must not start until every boot-time SD's initial sync has resolved.
      expect(mockRunInitialSync).toHaveBeenCalledTimes(1);
      expect(mockStartPollingGroup).toHaveBeenCalledTimes(1);
      expect(mockRunFullRepoll).toHaveBeenCalledTimes(1);
      expect(mockStartFullRepollTimer).toHaveBeenCalledTimes(1);
    } finally {
      await handle.shutdown();
      await rm(sdPath, { recursive: true, force: true });
    }
  });

  it('tears down SDWatcherManager watchers and timers during shutdown', async () => {
    const instanceId = 'dm-test-6';

    const handle = await bootstrapHeadlessDaemon({
      dataDir,
      version: '9.9.9-test',
      instanceId,
      profileName: 'Test Profile',
      isTTY: false,
    });

    expect(mockStopPollingGroup).not.toHaveBeenCalled();
    expect(mockWaitForPendingSyncs).not.toHaveBeenCalled();
    expect(mockCleanupAllWatchers).not.toHaveBeenCalled();

    await handle.shutdown();

    expect(mockStopPollingGroup).toHaveBeenCalledTimes(1);
    expect(mockWaitForPendingSyncs).toHaveBeenCalledTimes(1);
    expect(mockCleanupAllWatchers).toHaveBeenCalledTimes(1);
  });

  it('wires SDWatcherManager for an SD created at runtime via registerNewSdForDaemon', async () => {
    const instanceId = 'dm-test-4';

    const handle = await bootstrapHeadlessDaemon({
      dataDir,
      version: '9.9.9-test',
      instanceId,
      profileName: 'Test Profile',
      isTTY: false,
    });

    const newSdPath = await mkdtemp(join(tmpdir(), 'nc-dm-newsd-'));
    try {
      // Boot had no SDs loaded, so the setup calls below are entirely attributable to the
      // runtime POST /cli/storage-dirs path (registerNewSdForDaemon), not the boot loop.
      mockSetupSDWatchers.mockClear();
      mockRunInitialSync.mockClear();

      const { statusCode } = await postJson(handle.socketPath, '/cli/storage-dirs', {
        name: 'Runtime SD',
        path: newSdPath,
        sdId: 'runtime-sd-1',
      });
      expect(statusCode).toBe(201);

      expect(mockSetupSDWatchers).toHaveBeenCalledWith(
        'runtime-sd-1',
        newSdPath,
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.anything()
      );
      expect(mockRunInitialSync).toHaveBeenCalledTimes(1);
    } finally {
      await handle.shutdown();
      await rm(newSdPath, { recursive: true, force: true });
    }
  });
});
