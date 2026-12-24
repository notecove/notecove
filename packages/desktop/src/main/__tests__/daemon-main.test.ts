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
import { getHeadlessCliAuthTokenPath, getSocketPath } from '@notecove/shared/constants/paths';
import { bootstrapHeadlessDaemon } from '../daemon-main';
import { getProfileStorage } from '../profile-picker';
import { BetterSqliteAdapter, SqliteDatabase } from '../database';
import { EventBus } from '../events/event-bus';
import { CRDTManagerImpl } from '../crdt';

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

/**
 * Poll a jest mock until it has been called at least `times` times, instead of a fixed
 * `setTimeout` guess — under heavy parallel-test CPU contention a fixed delay can elapse
 * before the awaited async work actually reaches the mock, making the test flaky.
 */
async function waitForCalls(mockFn: jest.Mock, times: number, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (mockFn.mock.calls.length < times) {
    if (Date.now() > deadline) {
      throw new Error(
        `waitForCalls: expected ${times} call(s), got ${mockFn.mock.calls.length} after ${timeoutMs}ms`
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

// Redirect the instance-registry/socket paths (normally under the real home directory) into
// a per-test temp dir, the same way instance-registry.test.ts does.
let testRegistryDir: string;
let testSocketDir: string;
jest.mock('@notecove/shared/constants/paths', () => {
  const { join: joinPath } = jest.requireActual<typeof import('path')>('path');
  const actual = jest.requireActual<typeof import('@notecove/shared/constants/paths')>(
    '@notecove/shared/constants/paths'
  );
  return {
    getHeadlessCliAuthTokenPath: actual.getHeadlessCliAuthTokenPath,
    formatHeadlessCliAuthInstructions: actual.formatHeadlessCliAuthInstructions,
    getInstanceRegistryDir: () => testRegistryDir,
    getInstanceFilePath: (instanceId: string) => joinPath(testRegistryDir, `${instanceId}.json`),
    getSocketDir: () => testSocketDir,
    // Windows can't listen on a file path, so (like the real getSocketPath) use a named pipe,
    // made unique per test via the temp dir's name.
    getSocketPath: (instanceId: string) =>
      process.platform === 'win32'
        ? `\\\\.\\pipe\\${joinPath(testSocketDir).split(/[\\/]/).pop()}-${instanceId}`
        : joinPath(testSocketDir, `${instanceId}.sock`),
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
      expect(handle.socketPath).toBe(getSocketPath(instanceId));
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
      expect(handle.authTokenPath).toBe(getHeadlessCliAuthTokenPath(dataDir));
      await expect(access(handle.authTokenPath)).resolves.toBeUndefined();
    } finally {
      await handle.shutdown();
    }
  });

  it('honors an authTokenPath override, reflecting it on the returned handle instead of the default location', async () => {
    const instanceId = 'dm-test-auth-override';
    const overrideDir = await mkdtemp(join(tmpdir(), 'nc-dm-auth-override-'));
    const overrideTokenPath = join(overrideDir, 'custom-token-name');

    const handle = await bootstrapHeadlessDaemon({
      dataDir,
      version: '9.9.9-test',
      instanceId,
      profileName: 'Test Profile',
      isTTY: false,
      authTokenPath: overrideTokenPath,
    });

    try {
      expect(handle.authTokenPath).toBe(overrideTokenPath);
      await expect(access(overrideTokenPath)).resolves.toBeUndefined();
      await expect(access(join(dataDir, 'cli-auth-token'))).rejects.toThrow();
    } finally {
      await handle.shutdown();
      await rm(overrideDir, { recursive: true, force: true });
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
      // toHaveBeenCalledTimes(1) above guarantees every invocationCallOrder array is non-empty.
      expect(mockRunInitialSync.mock.invocationCallOrder[0]!).toBeLessThan(
        mockStartPollingGroup.mock.invocationCallOrder[0]!
      );
      expect(mockStartPollingGroup.mock.invocationCallOrder[0]!).toBeLessThan(
        mockRunFullRepoll.mock.invocationCallOrder[0]!
      );
      expect(mockRunFullRepoll.mock.invocationCallOrder[0]!).toBeLessThan(
        mockStartFullRepollTimer.mock.invocationCallOrder[0]!
      );
    } finally {
      await handle.shutdown();
      await rm(sdPath, { recursive: true, force: true });
    }
  });

  it('logs instead of crashing when the boot-time full repoll rejects', async () => {
    const instanceId = 'dm-test-11';
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockRunFullRepoll.mockRejectedValueOnce(new Error('repoll boom'));

    const handle = await bootstrapHeadlessDaemon({
      dataDir,
      version: '9.9.9-test',
      instanceId,
      profileName: 'Test Profile',
      isTTY: false,
    });

    try {
      // Let the fire-and-forget rejection settle before asserting on it.
      await new Promise((resolve) => setImmediate(resolve));
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('full repoll'),
        expect.anything()
      );
    } finally {
      consoleErrorSpy.mockRestore();
      await handle.shutdown();
    }
  });

  it('tears down watchers if a boot-time initial sync rejects, instead of leaking them', async () => {
    const instanceId = 'dm-test-12';

    const profileStorage = getProfileStorage(dataDir);
    const profile = await profileStorage.createProfile('Reject Profile', false);
    const dbPath = profileStorage.getProfileDatabasePath(profile.id);
    const setupAdapter = new BetterSqliteAdapter(dbPath);
    const setupDatabase = new SqliteDatabase(setupAdapter);
    await setupDatabase.initialize();
    const sdPath = await mkdtemp(join(tmpdir(), 'nc-dm-sd-'));
    await setupDatabase.createStorageDir('test-sd-3', 'Test SD', sdPath);
    await setupDatabase.close();

    mockRunInitialSync.mockRejectedValueOnce(new Error('initial sync boom'));

    // bootstrapHeadlessDaemon never returns a handle on this path, so there's no
    // handle.shutdown() to destroy the CRDTManagerImpl it already constructed (and with it,
    // SnapshotManager's periodic-checker setInterval) — regression coverage for a leaked
    // 10-minute interval that kept the daemon process alive forever after any boot-time sync
    // failure, discovered via a Jest process that never exited on its own after this test ran.
    const destroySpy = jest.spyOn(CRDTManagerImpl.prototype, 'destroy');

    try {
      await expect(
        bootstrapHeadlessDaemon({
          dataDir,
          version: '9.9.9-test',
          instanceId,
          profileName: 'Reject Profile',
          isTTY: false,
        })
      ).rejects.toThrow('initial sync boom');

      expect(mockCleanupAllWatchers).toHaveBeenCalledTimes(1);
      expect(destroySpy).toHaveBeenCalledTimes(1);
    } finally {
      destroySpy.mockRestore();
      await rm(sdPath, { recursive: true, force: true });
    }
  });

  it('isolates shutdown step failures so the rest of teardown still runs', async () => {
    const instanceId = 'dm-test-13';

    const handle = await bootstrapHeadlessDaemon({
      dataDir,
      version: '9.9.9-test',
      instanceId,
      profileName: 'Test Profile',
      isTTY: false,
    });

    mockWaitForPendingSyncs.mockRejectedValueOnce(new Error('pending sync boom'));
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    try {
      await expect(handle.shutdown()).resolves.toBeUndefined();

      expect(mockWaitForPendingSyncs).toHaveBeenCalledTimes(1);
      expect(mockCleanupAllWatchers).toHaveBeenCalledTimes(1);
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('waitForPendingSyncs'),
        expect.anything()
      );
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  it('waits for an in-flight SD registration to finish before tearing down watchers on shutdown', async () => {
    const instanceId = 'dm-test-14';

    const handle = await bootstrapHeadlessDaemon({
      dataDir,
      version: '9.9.9-test',
      instanceId,
      profileName: 'Test Profile',
      isTTY: false,
    });

    const newSdPath = await mkdtemp(join(tmpdir(), 'nc-dm-newsd2-'));
    try {
      let releaseInitialSync: () => void = () => {};
      mockRunInitialSync.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            releaseInitialSync = resolve;
          })
      );

      const registerPromise = postJson(handle.socketPath, '/cli/storage-dirs', {
        name: 'Runtime SD 2',
        path: newSdPath,
        sdId: 'runtime-sd-2',
      });

      // Wait until the registration has actually reached the blocked runInitialSync call
      // (rather than a fixed delay, which can elapse before the real HTTP request is even
      // processed under heavy parallel-test CPU contention, making this assertion flaky).
      await waitForCalls(mockRunInitialSync, 1);

      const shutdownPromise = handle.shutdown();

      // Shutdown must not tear down watchers while the registration is still in flight.
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(mockCleanupAllWatchers).not.toHaveBeenCalled();

      releaseInitialSync();

      await registerPromise;
      await shutdownPromise;

      expect(mockCleanupAllWatchers).toHaveBeenCalledTimes(1);
    } finally {
      await rm(newSdPath, { recursive: true, force: true });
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
    // Default 30s can be tight under heavy parallel-test CPU contention (real socket I/O,
    // real SyncDirectoryStructure.initialize()); give it more headroom.
  }, 60000);
});
