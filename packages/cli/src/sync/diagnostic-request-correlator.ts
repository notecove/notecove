/**
 * `RemoteLinkSession` has no request/response correlation primitive of its own — every
 * frame type is fire-and-forget, with responses routed through `onMessage` to whatever
 * external state wants them (see `createRemoteLinkSession`'s existing `verify-response`
 * interception). This gives the gh#111 Phase 5 `diagnostic-request`/`diagnostic-response`
 * round trip its own one-shot correlation: `request()` sends the frame and returns a
 * promise that `handleResponse()` resolves when the matching reply arrives, with a
 * timeout so a peer that never answers (down, or an older build lacking
 * `onDiagnosticRequest`) doesn't hang the confirmed-mismatch handler forever.
 */

import type { Frame } from '@notecove/shared';
import type { DiagnosticResponseHeader } from './sync-protocol.js';

export const DEFAULT_DIAGNOSTIC_TIMEOUT_MS = 30_000;

export class DiagnosticRequestCorrelator {
  private pending: {
    requestId: string;
    resolve: (result: { header: DiagnosticResponseHeader; payload: Uint8Array }) => void;
    reject: (err: Error) => void;
    timer: NodeJS.Timeout;
  } | null = null;
  // Bumped per `request()` call to mint `requestId` (gh#111 code review, Concurrency
  // finding #10) -- see `handleResponse`'s doc comment for why a response needs one to
  // check against at all.
  private nextRequestId = 0;

  constructor(
    private readonly send: (frame: Frame) => void,
    private readonly sdId: string,
    private readonly timeoutMs: number = DEFAULT_DIAGNOSTIC_TIMEOUT_MS
  ) {}

  /** Sends a `diagnostic-request` for `paths` and resolves once `handleResponse` is given the matching reply. Rejects if one is already in flight, or on timeout. */
  request(paths: string[]): Promise<{ header: DiagnosticResponseHeader; payload: Uint8Array }> {
    if (this.pending) {
      return Promise.reject(
        new Error(`a diagnostic-request for ${this.sdId} is already in flight`)
      );
    }
    const requestId = `${this.sdId}-${++this.nextRequestId}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending = null;
        reject(
          new Error(`diagnostic-request for ${this.sdId} timed out after ${this.timeoutMs}ms`)
        );
      }, this.timeoutMs);
      this.pending = { requestId, resolve, reject, timer };
      this.send({
        header: { type: 'diagnostic-request', sdId: this.sdId, paths, requestId },
        payload: new Uint8Array(0),
      });
    });
  }

  /**
   * Feeds an inbound `diagnostic-response` frame to this correlator. Returns whether it
   * matched a request in flight (`false` for an unsolicited/stale response, e.g. one
   * that arrives after its own timeout already fired, OR one that arrives after
   * `cancel()` -- see below).
   *
   * gh#111 code review, Concurrency finding #10: `cancel()` (e.g. on disconnect)
   * followed immediately by a fresh `request()` is a normal part of the reconnect flow.
   * A late response for the just-cancelled request can still arrive after that fresh
   * `request()` has started -- with a single unkeyed `pending` slot and no distinguishing
   * data on the wire (`sdId` is constant for the whole session), that response is
   * otherwise indistinguishable from one answering the new request, and would
   * incorrectly resolve it with stale data. Checking the echoed `requestId` closes that:
   * a response naming a different request than the one actually pending is dropped
   * rather than resolved. A response with no `requestId` at all (a peer predating this
   * field) is trusted as-is, matching this method's behavior before this fix existed.
   */
  handleResponse(header: DiagnosticResponseHeader, payload: Uint8Array): boolean {
    if (!this.pending) return false;
    if (header.requestId !== undefined && header.requestId !== this.pending.requestId) {
      return false;
    }
    const { resolve, timer } = this.pending;
    this.pending = null;
    clearTimeout(timer);
    resolve({ header, payload });
    return true;
  }

  /**
   * Rejects any in-flight request and clears its timeout (gh#111 code review: this
   * correlator previously had no teardown at all, so a `createRemoteLinkSession`
   * disconnect left a pending `request()` promise hanging until its own 30s timeout --
   * call this on disconnect so callers find out immediately instead).
   */
  cancel(reason = 'connection closed'): void {
    if (!this.pending) return;
    const { reject, timer } = this.pending;
    this.pending = null;
    clearTimeout(timer);
    reject(new Error(`diagnostic-request for ${this.sdId} cancelled: ${reason}`));
  }
}
