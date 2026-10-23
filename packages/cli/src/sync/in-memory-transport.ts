/**
 * In-process stub `Transport` implementation: two instances hand frames directly to
 * each other with no serialization or network/subprocess hop.
 *
 * Used today as the first implementation to validate the `Transport` contract
 * ({@link runTransportContractTests}) before either real implementation exists, and
 * later as a mocked `Transport` for orchestration-layer tests (multi-remote/multi-SD
 * isolation, per ADR/architecture/headless-disconnected-mode.md's testing matrix) —
 * it is not itself the `local-fs` Transport (which replicates between two distinct SD
 * paths on disk; this has no SD or disk involved at all).
 */

import type { Transport, TransportMessage, TransportPair } from './transport';

export class InMemoryTransport implements Transport {
  private peer: InMemoryTransport | null = null;
  private readonly messageHandlers: Array<(message: TransportMessage) => void> = [];
  private readonly errorHandlers: Array<(error: Error) => void> = [];
  private closed = false;

  static createPair(): { a: InMemoryTransport; b: InMemoryTransport } {
    const a = new InMemoryTransport();
    const b = new InMemoryTransport();
    a.peer = b;
    b.peer = a;
    return { a, b };
  }

  send(message: TransportMessage): Promise<void> {
    if (this.closed) {
      return Promise.reject(new Error('Cannot send on a closed InMemoryTransport'));
    }
    if (!this.peer || this.peer.closed) {
      return Promise.reject(new Error('Peer InMemoryTransport is closed'));
    }

    const peer = this.peer;
    queueMicrotask(() => {
      for (const handler of peer.messageHandlers) {
        handler(message);
      }
    });
    return Promise.resolve();
  }

  onMessage(handler: (message: TransportMessage) => void): void {
    this.messageHandlers.push(handler);
  }

  onError(handler: (error: Error) => void): void {
    this.errorHandlers.push(handler);
  }

  close(): Promise<void> {
    this.closed = true;
    return Promise.resolve();
  }

  /**
   * Test-only hook simulating an underlying transport failure (e.g. the dropped
   * connection a real `ssh-frame`/`local-fs` implementation would report via its own
   * `error` event). Exists to exercise the failure-signaling contract documented on
   * {@link Transport}: this delivers asynchronously, like a real failure arriving
   * from outside the call stack, so tests can confirm it is routed through
   * `onError` rather than escaping as an unhandled exception/rejection.
   */
  simulateFailure(error: Error): void {
    queueMicrotask(() => {
      for (const handler of this.errorHandlers) {
        handler(error);
      }
    });
  }
}

export function createInMemoryTransportPair(): TransportPair {
  return InMemoryTransport.createPair();
}
