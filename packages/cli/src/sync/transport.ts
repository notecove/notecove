/**
 * Transport abstraction for `notecove link` / `notecove sync-agent`.
 *
 * A `Transport` carries {@link Frame}s (handshake, sync-batch, ack, sync-request,
 * sync-response, ping/pong — see `@notecove/shared`'s frame-protocol module) between
 * one side of a link and the other, over whatever medium a concrete implementation
 * uses (an SSH child process's framed stdio for `ssh-frame`, or a direct in-process
 * hand-off for `local-fs`).
 *
 * Failure-signaling contract (foundational for per-remote and per-SD/per-destination
 * isolation — see ADR/architecture/headless-disconnected-mode.md, "Failure
 * Isolation"): every error a Transport implementation encounters — a dropped
 * connection, a broken pipe, a malformed frame from the peer — must surface through
 * this instance's own API surface (a rejected `send()` promise, or a call to an
 * `onError` handler) and must NEVER escape as a process-wide uncaught exception or
 * unhandled rejection. An implementation that lets an internal stream/child-process
 * `error` event go unhandled violates this contract, because an unhandled `error`
 * event on a Node EventEmitter crashes the whole process — taking down every other
 * remote/SD/destination this process is managing, not just the one that failed.
 *
 * @see ADR/architecture/headless-disconnected-mode.md, "Component: `notecove link`"
 */

import type { Frame } from '@notecove/shared';

export type TransportMessage = Frame;

export interface TransportPair {
  a: Transport;
  b: Transport;
}

export interface Transport {
  /**
   * Sends a frame to the peer.
   *
   * @returns a promise that rejects (never throws synchronously, never leaves the
   *   failure unobserved) if the frame could not be sent — e.g. the transport is
   *   closed or the underlying connection has failed.
   */
  send(message: TransportMessage): Promise<void>;

  /** Registers a handler invoked for each frame received from the peer, in order. */
  onMessage(handler: (message: TransportMessage) => void): void;

  /**
   * Registers a handler invoked for any transport-level failure (e.g. the
   * underlying connection dropping) that isn't already surfaced as a `send()`
   * rejection. Implementations must route every such failure through here rather
   * than letting it escape as a process-wide uncaught exception.
   */
  onError(handler: (error: Error) => void): void;

  /** Closes the transport. Idempotent; resolves even if already closed. */
  close(): Promise<void>;
}
