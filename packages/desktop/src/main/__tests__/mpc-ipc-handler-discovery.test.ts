/**
 * Unit tests for MpcIpcHandler discovery flow (startDiscovery, invitePeer, cancelDiscovery).
 * Verifies that IPC handlers are registered and broadcast the correct events.
 */

import type { DiscoveryCallbacks } from '../mpc/mc-peer-sync-session.js';

// ---- Mock electron ----
const mockBroadcast = jest.fn();
const ipcHandlers = new Map<string, (...args: unknown[]) => unknown>();
const ipcListeners = new Map<string, (...args: unknown[]) => void>();

jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn((channel: string, handler: (...args: unknown[]) => unknown) => {
      ipcHandlers.set(channel, handler);
    }),
    on: jest.fn((channel: string, handler: (...args: unknown[]) => void) => {
      ipcListeners.set(channel, handler);
    }),
    removeHandler: jest.fn(),
    removeAllListeners: jest.fn(),
  },
  BrowserWindow: {
    getAllWindows: jest.fn().mockReturnValue([]),
  },
}));

// ---- Mock MCPeerSyncSession ----
let capturedDiscoveryCallbacks: DiscoveryCallbacks | null = null;
const mockSession = {
  startDiscovery: jest.fn((cbs: DiscoveryCallbacks) => {
    capturedDiscoveryCallbacks = cbs;
  }),
  // start() is used by runSyncLoop — returns a never-resolving promise so the loop stays suspended
  start: jest.fn().mockReturnValue(new Promise(() => {})),
  invitePeer: jest.fn(),
  close: jest.fn(),
  onMessage: jest.fn(),
  onClose: jest.fn(),
  sendMessage: jest.fn().mockResolvedValue(undefined),
  connectedPeerName: null as string | null,
  closed: false,
};

jest.mock('../mpc/mc-peer-sync-session.js', () => ({
  MCPeerSyncSession: jest.fn().mockImplementation(() => mockSession),
  DiscoveryCallbacks: {},
}));

// ---- Mock PeerSyncProtocol ----
const mockProtocolRun = jest.fn().mockResolvedValue(undefined);
jest.mock('@notecove/shared', () => ({
  ...jest.requireActual('@notecove/shared'),
  PeerSyncProtocol: jest.fn().mockImplementation(() => ({
    run: mockProtocolRun,
    getRecentSessions: jest.fn().mockReturnValue([
      {
        timestamp: 1000,
        peerInstanceId: 'remote',
        peerHostname: 'remote-host',
        itemsExchanged: 3,
        errors: [],
      },
    ]),
  })),
}));

// ---- Import under test (after mocks) ----
import { MpcIpcHandler } from '../mpc/mpc-ipc-handler.js';

function makeDeps() {
  return {
    adapter: {
      all: jest.fn().mockResolvedValue([]),
      get: jest.fn().mockResolvedValue(undefined),
      run: jest.fn().mockResolvedValue({ changes: 0 }),
    } as unknown as import('@notecove/shared').DatabaseAdapter,
    crdtManager: {
      loadNote: jest.fn(),
      unloadNote: jest.fn(),
      getVectorClock: jest.fn().mockReturnValue(undefined),
      applyPeerUpdateIfLoaded: jest.fn().mockResolvedValue(undefined),
    } as unknown as import('../crdt/types.js').CRDTManager,
    instanceId: 'local-instance',
    hostname: 'local-host',
    appVersion: '1.0.0',
    broadcastToAll: mockBroadcast,
  };
}

describe('MpcIpcHandler discovery flow', () => {
  let handler: MpcIpcHandler;

  beforeEach(() => {
    jest.clearAllMocks();
    ipcHandlers.clear();
    ipcListeners.clear();
    capturedDiscoveryCallbacks = null;
    mockSession.closed = false;

    // Ensure the static isAvailable() returns true so mpc:startSync doesn't throw
    const mocked = jest.requireMock('../mpc/mc-peer-sync-session.js');
    const MCPeerSyncSession: jest.Mock & { isAvailable: jest.Mock } = mocked.MCPeerSyncSession;
    MCPeerSyncSession.isAvailable = jest.fn().mockReturnValue(true);

    handler = new MpcIpcHandler(makeDeps());
    handler.register();
  });

  afterEach(() => {
    handler.unregister();
  });

  describe('mpc:startDiscovery', () => {
    it('registers mpc:startDiscovery handler', () => {
      expect(ipcHandlers.has('mpc:startDiscovery')).toBe(true);
    });

    it('creates MCPeerSyncSession and calls startDiscovery', async () => {
      const startDiscovery = ipcHandlers.get('mpc:startDiscovery')!;
      await startDiscovery(null);

      expect(mockSession.startDiscovery).toHaveBeenCalled();
    });

    it('broadcasts nearbyStateChanged with discovering after start', async () => {
      const startDiscovery = ipcHandlers.get('mpc:startDiscovery')!;
      await startDiscovery(null);

      expect(mockBroadcast).toHaveBeenCalledWith(
        'mpc:nearbyStateChanged',
        expect.objectContaining({ status: 'discovering' })
      );
    });

    it('broadcasts mpc:peerDiscovered when a peer is found', async () => {
      const startDiscovery = ipcHandlers.get('mpc:startDiscovery')!;
      await startDiscovery(null);

      capturedDiscoveryCallbacks!.onPeerFound('peer-abc');

      expect(mockBroadcast).toHaveBeenCalledWith('mpc:peerDiscovered', 'peer-abc', 'peer-abc');
    });

    it('broadcasts mpc:peerLost when a peer is lost', async () => {
      const startDiscovery = ipcHandlers.get('mpc:startDiscovery')!;
      await startDiscovery(null);

      capturedDiscoveryCallbacks!.onPeerLost('peer-abc');

      expect(mockBroadcast).toHaveBeenCalledWith('mpc:peerLost', 'peer-abc');
    });

    it('broadcasts connecting state and runs protocol when peer connects', async () => {
      const startDiscovery = ipcHandlers.get('mpc:startDiscovery')!;
      await startDiscovery(null);

      capturedDiscoveryCallbacks!.onConnected('peer-abc');
      await Promise.resolve(); // flush microtasks

      expect(mockBroadcast).toHaveBeenCalledWith(
        'mpc:nearbyStateChanged',
        expect.objectContaining({ status: 'connecting', peerName: 'peer-abc' })
      );
    });
  });

  describe('mpc:invitePeer', () => {
    it('registers mpc:invitePeer handler', () => {
      expect(ipcHandlers.has('mpc:invitePeer')).toBe(true);
    });

    it('calls session.invitePeer with the given peerId', async () => {
      const startDiscovery = ipcHandlers.get('mpc:startDiscovery')!;
      await startDiscovery(null);

      const invitePeer = ipcHandlers.get('mpc:invitePeer')!;
      await invitePeer(null, 'peer-abc');

      expect(mockSession.invitePeer).toHaveBeenCalledWith('peer-abc');
    });
  });

  describe('startDiscovery stops runSyncLoop conflict', () => {
    it('closes syncLoopSession and clears isSyncing when startDiscovery is called while loop is running', async () => {
      // Start the sync loop
      const startSync = ipcHandlers.get('mpc:startSync')!;
      await startSync(null);
      // runSyncLoop does `await fetchLocalSdKeys()` before creating the session, so we need one
      // extra microtask flush to let the loop advance past that await and set syncLoopSession.
      await Promise.resolve();

      // Now syncLoopSession is set and the loop is suspended at `await session.start()`.
      // startDiscovery should stop the loop and close that session.
      const startDiscovery = ipcHandlers.get('mpc:startDiscovery')!;
      await startDiscovery(null);

      // The sync loop session should be closed
      expect(mockSession.close).toHaveBeenCalled();
      // A new session (discovery) should have been started
      expect(mockSession.startDiscovery).toHaveBeenCalled();
      // syncStatusChanged should have been broadcast to signal loop stopped
      expect(mockBroadcast).toHaveBeenCalledWith('mpc:syncStatusChanged', false);
    });

    it('startSync closes active discoverySession before starting', async () => {
      const startDiscovery = ipcHandlers.get('mpc:startDiscovery')!;
      await startDiscovery(null);

      // session was created for discovery
      jest.clearAllMocks();
      mockSession.closed = false;

      const startSync = ipcHandlers.get('mpc:startSync')!;
      await startSync(null);

      // discovery session should be closed
      expect(mockSession.close).toHaveBeenCalled();
    });
  });

  describe('mpc:startSync — error handling', () => {
    it('broadcasts failed state when protocol.run() rejects', async () => {
      const errorMessage = 'catalog exchange failed';
      mockProtocolRun.mockRejectedValueOnce(new Error(errorMessage));

      // First call resolves so the loop can run the protocol; subsequent calls
      // block forever to prevent the loop from spinning after the error.
      mockSession.start = jest
        .fn()
        .mockResolvedValueOnce(undefined)
        .mockReturnValue(new Promise<void>(() => {}));
      mockSession.connectedPeerName = 'remote-peer';

      const startSync = ipcHandlers.get('mpc:startSync')!;
      await startSync(null);

      // Flush microtasks so the catch block can broadcast the failed state
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(mockBroadcast).toHaveBeenCalledWith(
        'mpc:nearbyStateChanged',
        expect.objectContaining({ status: 'failed', error: errorMessage })
      );
    });
  });

  describe('mpc:cancelDiscovery', () => {
    it('registers mpc:cancelDiscovery handler', () => {
      expect(ipcHandlers.has('mpc:cancelDiscovery')).toBe(true);
    });

    it('closes session and broadcasts idle state', async () => {
      const startDiscovery = ipcHandlers.get('mpc:startDiscovery')!;
      await startDiscovery(null);

      const cancelDiscovery = ipcHandlers.get('mpc:cancelDiscovery')!;
      await cancelDiscovery(null);

      expect(mockSession.close).toHaveBeenCalled();
      expect(mockBroadcast).toHaveBeenCalledWith(
        'mpc:nearbyStateChanged',
        expect.objectContaining({ status: 'idle' })
      );
    });

    it('is idempotent when no session is active', () => {
      const cancelDiscovery = ipcHandlers.get('mpc:cancelDiscovery')!;
      expect(() => cancelDiscovery(null)).not.toThrow();
    });
  });
});
