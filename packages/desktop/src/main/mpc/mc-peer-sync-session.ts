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

export interface DiscoveryCallbacks {
  onPeerFound: (peerId: string) => void;
  onPeerLost: (peerId: string) => void;
  onConnected: (peerId: string) => void;
}

/**
 * Desktop PeerSyncSession backed by the native MultipeerConnectivity addon.
 * Wraps the N-API addon and bridges callbacks to the PeerSyncProtocol interface.
 */
export class MCPeerSyncSession implements PeerSyncSession {
  private sessionId: number | null = null;
  private messageHandler: ((data: Uint8Array) => void) | null = null;
  private closeHandlers: Array<() => void> = [];
  private connectedPeerId: string | null = null;
  private startResolve: (() => void) | null = null;
  private startReject: ((err: Error) => void) | null = null;
  closed = false;

  constructor(private readonly displayName: string) {}

  static isAvailable(): boolean {
    return nativeAddon !== null;
  }

  get connectedPeerName(): string | null {
    return this.connectedPeerId;
  }

  /**
   * Start advertising and browsing, firing discovery callbacks as peers appear/disappear/connect.
   * Does NOT auto-invite peers — caller must call invitePeer() explicitly.
   */
  startDiscovery(callbacks: DiscoveryCallbacks): void {
    if (!nativeAddon) throw new Error('Native MPC addon not available');

    const sid = nativeAddon.create(this.displayName);
    this.sessionId = sid;

    const nativeCallbacks: MPCCallbacks = {
      onPeerFound: (peerId: string) => {
        console.log('[MPC] JS onPeerFound:', peerId);
        callbacks.onPeerFound(peerId);
      },
      onPeerLost: (peerId: string) => {
        console.log('[MPC] JS onPeerLost:', peerId);
        callbacks.onPeerLost(peerId);
      },
      onConnected: (peerId: string) => {
        console.log('[MPC] JS onConnected:', peerId);
        if (this.connectedPeerId !== null) {
          console.log(
            '[MPC] JS onConnected: already connected to',
            this.connectedPeerId,
            '— ignoring duplicate',
            peerId
          );
          return;
        }
        this.connectedPeerId = peerId;
        callbacks.onConnected(peerId);
      },
      onDisconnected: (peerId: string) => {
        console.log('[MPC] JS onDisconnected:', peerId);
        if (!this.closed) this.close();
      },
      onDataReceived: (_peerId: string, data: Buffer) => {
        console.log('[MPC] JS onDataReceived', data.length, 'bytes');
        this.messageHandler?.(new Uint8Array(data));
      },
    };
    nativeAddon.setCallbacks(sid, nativeCallbacks);
    console.log('[MPC] startDiscovery: advertising+browsing, sessionId=', sid);
    nativeAddon.startAdvertising(sid);
    nativeAddon.startBrowsing(sid);
  }

  /**
   * Invite a previously-discovered peer to connect.
   */
  invitePeer(peerId: string): void {
    if (!nativeAddon || this.sessionId === null) throw new Error('Session not started');
    nativeAddon.invitePeer(this.sessionId, peerId);
  }

  /**
   * Legacy auto-sync entry point: starts discovery and auto-invites the first peer found.
   * Resolves once a peer connects. Rejects if close() is called before connection.
   */
  start(): Promise<void> {
    if (!nativeAddon) throw new Error('Native MPC addon not available');

    return new Promise<void>((resolve, reject) => {
      this.startResolve = resolve;
      this.startReject = reject;

      this.startDiscovery({
        onPeerFound: (peerId: string) => {
          try {
            this.invitePeer(peerId);
          } catch {
            // ignore — peer may have already disconnected
          }
        },
        onPeerLost: () => {},
        onConnected: (peerId: string) => {
          this.connectedPeerId = peerId;
          const res = this.startResolve;
          this.startResolve = null;
          this.startReject = null;
          res?.();
        },
      });
    });
  }

  onMessage(handler: (data: Uint8Array) => void): void {
    this.messageHandler = handler;
  }

  onClose(handler: () => void): void {
    this.closeHandlers.push(handler);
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
    if (this.closed) return;
    this.closed = true;
    const rej = this.startReject;
    this.startResolve = null;
    this.startReject = null;
    rej?.(new Error('Session closed'));
    const handlers = this.closeHandlers.splice(0);
    handlers.forEach((h) => h());
    if (nativeAddon && this.sessionId !== null) {
      nativeAddon.destroy(this.sessionId);
      this.sessionId = null;
    }
  }
}
