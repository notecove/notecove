import type { PeerSyncSession } from '@notecove/shared';
import type { MPCNativeAddon, MPCCallbacks } from '@notecove/mpc-native/src/index.js';

/**
 * Loads the native mpc_addon.node lazily. Returns null when not on macOS
 * or when the native module failed to build (degrades gracefully).
 */
function loadNativeAddon(): MPCNativeAddon | null {
  if (process.platform !== 'darwin') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const addon = require('@notecove/mpc-native') as MPCNativeAddon;
    return addon;
  } catch {
    console.warn('[MCPeerSyncSession] Native MPC addon not available. Nearby sync disabled.');
    return null;
  }
}

const nativeAddon = loadNativeAddon();

/**
 * Desktop PeerSyncSession backed by the native MultipeerConnectivity addon.
 * Wraps the N-API addon and bridges callbacks to the PeerSyncProtocol interface.
 */
export class MCPeerSyncSession implements PeerSyncSession {
  private sessionId: number | null = null;
  private messageHandler: ((data: Uint8Array) => void) | null = null;
  private connectedPeerId: string | null = null;
  closed = false;

  constructor(private readonly displayName: string) {}

  static isAvailable(): boolean {
    return nativeAddon !== null;
  }

  /**
   * Start advertising and browsing. Resolves once a peer connects.
   */
  start(): Promise<void> {
    if (!nativeAddon) throw new Error('Native MPC addon not available');

    const sid = nativeAddon.create(this.displayName);
    this.sessionId = sid;

    const callbacks: MPCCallbacks = {
      onConnected: (peerId: string) => {
        this.connectedPeerId = peerId;
      },
      onDisconnected: () => {
        if (!this.closed) this.close();
      },
      onDataReceived: (_peerId: string, data: Buffer) => {
        this.messageHandler?.(new Uint8Array(data));
      },
    };
    nativeAddon.setCallbacks(sid, callbacks);
    nativeAddon.startAdvertising(sid);
    nativeAddon.startBrowsing(sid);
    return Promise.resolve();
  }

  onMessage(handler: (data: Uint8Array) => void): void {
    this.messageHandler = handler;
  }

  sendMessage(data: Uint8Array): Promise<void> {
    if (this.closed) return Promise.reject(new Error('Session is closed'));
    if (!nativeAddon || this.sessionId === null)
      return Promise.reject(new Error('Session not started'));
    if (!this.connectedPeerId) return Promise.reject(new Error('No connected peer'));
    nativeAddon.sendData(this.sessionId, this.connectedPeerId, Buffer.from(data));
    return Promise.resolve();
  }

  close(): void {
    this.closed = true;
    if (nativeAddon && this.sessionId !== null) {
      nativeAddon.destroy(this.sessionId);
      this.sessionId = null;
    }
  }
}
