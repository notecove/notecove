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
  setCallbacks: jest.fn().mockImplementation((_sid: number, cbs: MPCCallbacks) => {
    Object.assign(mockCallbacks, cbs);
  }),
  destroy: jest.fn(),
};

jest.mock('@notecove/mpc-native', () => mockAddon, { virtual: true });

// Import after mock is set up
import { MCPeerSyncSession } from '../mpc/mc-peer-sync-session.js';

describe('MCPeerSyncSession', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.keys(mockCallbacks).forEach((k) => delete (mockCallbacks as Record<string, unknown>)[k]);
    nextSessionId = 0;
  });

  it('starts advertising and browsing on start()', async () => {
    const session = new MCPeerSyncSession('test-device');
    await session.start();

    expect(mockAddon.create).toHaveBeenCalledWith('test-device');
    expect(mockAddon.startAdvertising).toHaveBeenCalledWith(0);
    expect(mockAddon.startBrowsing).toHaveBeenCalledWith(0);
    expect(mockAddon.setCallbacks).toHaveBeenCalledWith(0, expect.any(Object));
  });

  it('delivers incoming messages to onMessage handler', async () => {
    const received: Uint8Array[] = [];
    const session = new MCPeerSyncSession('test-device');
    await session.start();
    session.onMessage((data) => received.push(data));

    // Simulate native callback
    const testData = Buffer.from([0x01, 0x02, 0x03]);
    mockCallbacks.onDataReceived?.('peer-id', testData);

    expect(received).toHaveLength(1);
    expect(received[0]).toEqual(new Uint8Array([0x01, 0x02, 0x03]));
  });

  it('sends data to connected peer via native addon', async () => {
    const session = new MCPeerSyncSession('test-device');
    await session.start();

    // Simulate peer connection
    mockCallbacks.onConnected?.('peer-abc');

    const data = new Uint8Array([0xde, 0xad]);
    await session.sendMessage(data);

    expect(mockAddon.sendData).toHaveBeenCalledWith(0, 'peer-abc', Buffer.from(data));
  });

  it('throws when sending before a peer connects', async () => {
    const session = new MCPeerSyncSession('test-device');
    await session.start();

    await expect(session.sendMessage(new Uint8Array([1]))).rejects.toThrow('No connected peer');
  });

  it('closes and calls destroy on the native addon', async () => {
    const session = new MCPeerSyncSession('test-device');
    await session.start();
    session.close();

    expect(mockAddon.destroy).toHaveBeenCalledWith(0);
    expect(session.closed).toBe(true);
  });

  it('throws when sending after close', async () => {
    const session = new MCPeerSyncSession('test-device');
    await session.start();
    mockCallbacks.onConnected?.('peer-abc');
    session.close();

    await expect(session.sendMessage(new Uint8Array([1]))).rejects.toThrow('Session is closed');
  });

  it('closes when native onDisconnected fires', async () => {
    const session = new MCPeerSyncSession('test-device');
    await session.start();
    mockCallbacks.onConnected?.('peer-abc');

    mockCallbacks.onDisconnected?.('peer-abc');

    expect(session.closed).toBe(true);
  });

  it('isAvailable() returns true when native addon is loadable', () => {
    expect(MCPeerSyncSession.isAvailable()).toBe(true);
  });
});
