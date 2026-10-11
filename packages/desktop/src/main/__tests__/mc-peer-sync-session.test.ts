/**
 * Tests for MCPeerSyncSession using a mock native addon.
 * These tests verify the TypeScript bridge layer without requiring the .node file.
 */

import type { MPCNativeAddon, MPCCallbacks } from '@notecove/mpc-native/src/index.js';

// Mock @notecove/mpc-native before importing the module under test
const mockCallbacks: Partial<MPCCallbacks> = {};
let nextSessionId = 0;

const mockAddon: MPCNativeAddon = {
  create: jest.fn().mockImplementation(() => nextSessionId++),
  startAdvertising: jest.fn(),
  startBrowsing: jest.fn(),
  stopAll: jest.fn(),
  sendData: jest.fn(),
  invitePeer: jest.fn(),
  setCallbacks: jest.fn().mockImplementation((_sid: number, cbs: MPCCallbacks) => {
    Object.assign(mockCallbacks, cbs);
  }),
  destroy: jest.fn(),
};

jest.mock('@notecove/mpc-native', () => mockAddon, { virtual: true });

// Import after the mock is set up, with the platform pinned to macOS: the module only loads the
// native addon on darwin, and these tests cover that path on any host.
import './helpers/pretend-darwin';
import { MCPeerSyncSession } from '../mpc/mc-peer-sync-session.js';
import './helpers/restore-platform';

describe('MCPeerSyncSession', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.keys(mockCallbacks).forEach((k) => delete (mockCallbacks as Record<string, unknown>)[k]);
    nextSessionId = 0;
  });

  async function startAndConnect(displayName = 'test-device'): Promise<MCPeerSyncSession> {
    const session = new MCPeerSyncSession(displayName);
    const startPromise = session.start();
    mockCallbacks.onConnected?.('peer-abc');
    await startPromise;
    return session;
  }

  it('starts advertising and browsing on start()', async () => {
    await startAndConnect();

    expect(mockAddon.create).toHaveBeenCalledWith('test-device');
    expect(mockAddon.startAdvertising).toHaveBeenCalledWith(0);
    expect(mockAddon.startBrowsing).toHaveBeenCalledWith(0);
    expect(mockAddon.setCallbacks).toHaveBeenCalledWith(0, expect.any(Object));
  });

  it('delivers incoming messages to onMessage handler', async () => {
    const received: Uint8Array[] = [];
    const session = await startAndConnect();
    session.onMessage((data) => received.push(data));

    // Simulate native callback
    const testData = Buffer.from([0x01, 0x02, 0x03]);
    mockCallbacks.onDataReceived?.('peer-id', testData);

    expect(received).toHaveLength(1);
    expect(received[0]).toEqual(new Uint8Array([0x01, 0x02, 0x03]));
  });

  it('sends data to connected peer via native addon', async () => {
    const session = await startAndConnect();

    const data = new Uint8Array([0xde, 0xad]);
    await session.sendMessage(data);

    expect(mockAddon.sendData).toHaveBeenCalledWith(0, 'peer-abc', Buffer.from(data));
  });

  it('throws when sending before a peer connects', async () => {
    const session = new MCPeerSyncSession('test-device');
    session.startDiscovery({
      onPeerFound: jest.fn(),
      onPeerLost: jest.fn(),
      onConnected: jest.fn(),
    });

    await expect(session.sendMessage(new Uint8Array([1]))).rejects.toThrow('No connected peer');
  });

  it('closes and calls destroy on the native addon', async () => {
    const session = await startAndConnect();
    session.close();

    expect(mockAddon.destroy).toHaveBeenCalledWith(0);
    expect(session.closed).toBe(true);
  });

  it('throws when sending after close', async () => {
    const session = await startAndConnect();
    session.close();

    await expect(session.sendMessage(new Uint8Array([1]))).rejects.toThrow('Session is closed');
  });

  it('closes when native onDisconnected fires', async () => {
    const session = await startAndConnect();

    mockCallbacks.onDisconnected?.('peer-abc');

    expect(session.closed).toBe(true);
  });

  it('isAvailable() returns true when native addon is loadable', () => {
    expect(MCPeerSyncSession.isAvailable()).toBe(true);
  });

  describe('startDiscovery', () => {
    it('fires onPeerFound callback when native fires onPeerFound', () => {
      const onPeerFound = jest.fn();
      const session = new MCPeerSyncSession('test-device');
      session.startDiscovery({ onPeerFound, onPeerLost: jest.fn(), onConnected: jest.fn() });
      mockCallbacks.onPeerFound?.('peer-abc');
      expect(onPeerFound).toHaveBeenCalledWith('peer-abc');
    });

    it('fires onPeerLost callback when native fires onPeerLost', () => {
      const onPeerLost = jest.fn();
      const session = new MCPeerSyncSession('test-device');
      session.startDiscovery({ onPeerFound: jest.fn(), onPeerLost, onConnected: jest.fn() });
      mockCallbacks.onPeerLost?.('peer-abc');
      expect(onPeerLost).toHaveBeenCalledWith('peer-abc');
    });

    it('fires onConnected callback when native fires onConnected', () => {
      const onConnected = jest.fn();
      const session = new MCPeerSyncSession('test-device');
      session.startDiscovery({ onPeerFound: jest.fn(), onPeerLost: jest.fn(), onConnected });
      mockCallbacks.onConnected?.('peer-abc');
      expect(onConnected).toHaveBeenCalledWith('peer-abc');
    });

    it('starts advertising and browsing', () => {
      const session = new MCPeerSyncSession('test-device');
      session.startDiscovery({
        onPeerFound: jest.fn(),
        onPeerLost: jest.fn(),
        onConnected: jest.fn(),
      });
      expect(mockAddon.startAdvertising).toHaveBeenCalledWith(0);
      expect(mockAddon.startBrowsing).toHaveBeenCalledWith(0);
    });
  });

  describe('invitePeer', () => {
    it('calls native invitePeer with sessionId and peerId', () => {
      const session = new MCPeerSyncSession('test-device');
      session.startDiscovery({
        onPeerFound: jest.fn(),
        onPeerLost: jest.fn(),
        onConnected: jest.fn(),
      });
      session.invitePeer('peer-abc');
      expect(mockAddon.invitePeer).toHaveBeenCalledWith(0, 'peer-abc');
    });
  });

  describe('start() auto-invite behavior', () => {
    it('auto-invites first discovered peer', async () => {
      const session = new MCPeerSyncSession('test-device');
      const startPromise = session.start();
      mockCallbacks.onPeerFound?.('peer-abc');
      expect(mockAddon.invitePeer).toHaveBeenCalledWith(0, 'peer-abc');
      mockCallbacks.onConnected?.('peer-abc');
      await startPromise;
    });

    it('resolves only after onConnected fires', async () => {
      const session = new MCPeerSyncSession('test-device');
      let resolved = false;
      const startPromise = session.start().then(() => {
        resolved = true;
      });
      await new Promise((r) => setTimeout(r, 0));
      expect(resolved).toBe(false);
      mockCallbacks.onConnected?.('peer-abc');
      await startPromise;
      expect(resolved).toBe(true);
    });

    it('rejects if close() is called before connection', async () => {
      const session = new MCPeerSyncSession('test-device');
      const startPromise = session.start();
      session.close();
      await expect(startPromise).rejects.toThrow();
    });
  });
});
