import type { PeerSyncSession } from './types.js';

/**
 * In-process paired transport for testing.
 * Create a pair with MockPeerSyncSession.createPair(); messages sent on one
 * are delivered to the other's onMessage handler.
 */
export class MockPeerSyncSession implements PeerSyncSession {
  private handler: ((data: Uint8Array) => void) | null = null;
  private closeHandlers: Array<() => void> = [];
  private peer: MockPeerSyncSession | null = null;
  closed = false;

  static createPair(): [MockPeerSyncSession, MockPeerSyncSession] {
    const a = new MockPeerSyncSession();
    const b = new MockPeerSyncSession();
    a.peer = b;
    b.peer = a;
    return [a, b];
  }

  onMessage(handler: (data: Uint8Array) => void): void {
    this.handler = handler;
  }

  onClose(handler: () => void): void {
    this.closeHandlers.push(handler);
  }

  async sendMessage(data: Uint8Array): Promise<void> {
    if (this.closed) throw new Error('Session is closed');
    // Deliver asynchronously so both sides can set up handlers before messages arrive
    await Promise.resolve();
    this.peer?.handler?.(data);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    const handlers = this.closeHandlers.splice(0);
    handlers.forEach((h) => h());
  }
}
