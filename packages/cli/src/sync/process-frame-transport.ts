/**
 * `Transport` implementation that speaks the length-prefixed frame protocol (see
 * `@notecove/shared`'s frame-protocol) over an arbitrary child process's stdio —
 * exactly how `ssh <host> notecove sync-agent ...` carries frames once the remote
 * command is running (see `ssh-frame-transport.ts`, which spawns that process and
 * wraps it in one of these).
 *
 * Deliberately decoupled from `child_process.spawn` itself: this class only needs the
 * minimal stdin/stdout/error/exit surface described by {@link ChildProcessLike}, so it
 * can be exercised against real Node streams in tests (see
 * `process-frame-transport.test.ts`, which cross-wires two instances with plain
 * `PassThrough` streams to validate the real encode/decode/buffering/close logic)
 * without ever spawning a real `ssh` process.
 *
 * Per the `Transport` failure-signaling contract: an unexpected process exit (one this
 * transport did not itself cause via `close()`), a stdio stream error (e.g. a broken
 * pipe), or a malformed frame from the peer are all routed through `onError` rather
 * than left to escape as an uncaught exception/unhandled rejection.
 */

import { encodeFrame, tryDecodeFrame } from '@notecove/shared';
import type { Transport, TransportMessage } from './transport';

export interface ChildProcessLike {
  readonly stdin: NodeJS.WritableStream;
  readonly stdout: NodeJS.ReadableStream;
  readonly stderr?: NodeJS.ReadableStream;
  on(event: 'error', listener: (err: Error) => void): unknown;
  on(
    event: 'exit',
    listener: (code: number | null, signal: NodeJS.Signals | null) => void
  ): unknown;
  kill(signal?: NodeJS.Signals | number): boolean;
}

export class ProcessFrameTransport implements Transport {
  private readonly messageHandlers: Array<(message: TransportMessage) => void> = [];
  private readonly errorHandlers: Array<(error: Error) => void> = [];
  private buffer = Buffer.alloc(0);
  private closed = false;
  private failed = false;
  private stderrTail = '';

  /** Bounds the captured stderr tail so a chatty/misbehaving remote command can't grow
   *  an unbounded string in memory; only the most recent output is kept. */
  private static readonly STDERR_TAIL_MAX = 4096;

  constructor(private readonly proc: ChildProcessLike) {
    this.proc.stdout.on('data', (chunk: Buffer) => this.onData(chunk));
    this.proc.stdout.on('error', (err: Error) => this.fail(err));
    this.proc.stdin.on('error', (err: Error) => this.fail(err));
    this.proc.on('error', (err) => this.fail(err));
    this.proc.on('exit', (code, signal) => {
      if (this.closed) return;
      const stderr = this.stderrTail.trim();
      const stderrSuffix = stderr ? `: ${stderr}` : '';
      this.fail(
        new Error(
          `process exited unexpectedly (code=${String(code)}, signal=${String(signal)})${stderrSuffix}`
        )
      );
    });
    // Captured (bounded) rather than silently drained: a remote command that dies fast
    // (e.g. a stale CLI build missing a subcommand) previously left no trace beyond a
    // generic "exited unexpectedly", indistinguishable from a resource/timing failure.
    this.proc.stderr?.on('data', (chunk: Buffer) => {
      this.stderrTail = (this.stderrTail + chunk.toString('utf-8')).slice(
        -ProcessFrameTransport.STDERR_TAIL_MAX
      );
    });
  }

  private onData(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    for (;;) {
      let decoded;
      try {
        decoded = tryDecodeFrame(this.buffer, 0);
      } catch (err) {
        this.fail(err instanceof Error ? err : new Error(String(err)));
        return;
      }
      if (!decoded) return;
      this.buffer = this.buffer.subarray(decoded.bytesRead);
      for (const handler of this.messageHandlers) handler(decoded.frame);
    }
  }

  send(message: TransportMessage): Promise<void> {
    if (this.closed || this.failed) {
      return Promise.reject(new Error('Cannot send on a closed ProcessFrameTransport'));
    }
    return new Promise((resolve, reject) => {
      this.proc.stdin.write(encodeFrame(message.header, message.payload), (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  onMessage(handler: (message: TransportMessage) => void): void {
    this.messageHandlers.push(handler);
  }

  onError(handler: (error: Error) => void): void {
    this.errorHandlers.push(handler);
  }

  private fail(error: Error): void {
    // `closed`/`failed` are deliberately separate: a failure (e.g. a stream error on a
    // still-alive process) must block further `send()`s and never notify twice, but must
    // NOT short-circuit a later `close()`'s `kill()` the way reusing `closed` here would.
    if (this.closed || this.failed) return;
    this.failed = true;
    for (const handler of this.errorHandlers) handler(error);
  }

  close(): Promise<void> {
    if (this.closed) return Promise.resolve();
    this.closed = true;
    try {
      this.proc.kill();
    } catch {
      // Already dead.
    }
    return Promise.resolve();
  }
}
