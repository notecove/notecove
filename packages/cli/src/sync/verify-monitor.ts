/**
 * Drives one `RemoteLinkSession`'s `--verify-interval` quiescence classification
 * (gh#111 Phase 4): a verify-request/verify-response round trip (Phase 3's protocol)
 * compared against this side's own SD manifest. On a clean diff, nothing happens. On a
 * mismatch, rather than alarming immediately, exactly one recheck is scheduled after a
 * short delay -- if the recheck's diff is empty, the mismatch was data-in-motion
 * (classified transient, logged only); if it persists, it's a confirmed anomaly (Phase
 * 5's diagnostic-bundle hook, not yet implemented, attaches at `onConfirmed`).
 *
 * This class never sends anything itself for the *initial* check of a cycle --
 * `RemoteLinkSession`'s own verify timer tick (or a manual SIGUSR1 trigger calling
 * `session.triggerVerify`) does that, and tells this monitor via `noteSent()`
 * afterward, mirroring the existing `onPoll` separation (the session owns sending; the
 * caller owns reacting). Only the post-mismatch *recheck* is self-driven: this monitor
 * schedules it and sends it itself via the injected `sendVerifyRequest` (typically
 * `session.triggerVerify` again), since `RemoteLinkSession` has no notion of a recheck.
 */

import { diffSdManifests, type SdManifest, type ManifestDiff } from './sd-manifest.js';

export const DEFAULT_RECHECK_DELAY_MS = 5_000;

function isEmptyDiff(diff: ManifestDiff): boolean {
  return diff.added.length === 0 && diff.removed.length === 0 && diff.changed.length === 0;
}

export interface VerifyMonitorOptions {
  sdId: string;
  /** Resends a verify-request to the peer for `sdId`, for the post-mismatch recheck only -- typically `session.triggerVerify`. */
  sendVerifyRequest: (sdId: string) => void;
  /** Builds this side's own manifest fresh, each time it's needed (never cached). */
  buildLocalManifest: () => Promise<SdManifest>;
  /** A mismatch that resolved itself on recheck: data-in-motion, not a real problem. */
  onTransient?: (diff: ManifestDiff) => void;
  /**
   * A mismatch that persisted through the recheck: a confirmed anomaly. `local`/`remote`
   * are the two manifests the recheck's diff was computed from (gh#111 Phase 5: the
   * diagnostic-bundle hook needs both, not just the diff, to fetch/report mismatched
   * paths' content and each side's full listing).
   */
  onConfirmed?: (diff: ManifestDiff, local: SdManifest, remote: SdManifest) => void;
  recheckDelayMs?: number;
}

type PassKind = 'initial' | 'recheck';

export class VerifyMonitor {
  private readonly opts: VerifyMonitorOptions;
  private inFlight: PassKind | null = null;
  private recheckTimer: NodeJS.Timeout | null = null;
  private firstMismatch: ManifestDiff | null = null;
  // True only while this monitor's own recheck send (below) is synchronously on the
  // stack. `sendVerifyRequest` is typically `session.triggerVerify`, and
  // `RemoteLinkSession.triggerVerify` unconditionally fires `onVerifyTick` -- wired in
  // `createRemoteLinkSession` straight to `noteSent()` -- for every send it makes,
  // including this self-driven recheck, not just externally-sourced ticks. Without this
  // guard that reentrant `noteSent()` call stomps the `'recheck'` kind this method just
  // set back to `'initial'`, so the recheck's own response is misclassified as a fresh
  // initial check and `onConfirmed` can never fire.
  private sendingRecheck = false;
  // Serializes `handleResponse` calls (gh#111 code review, Concurrency finding):
  // without this, two overlapping calls -- e.g. a recheck's response still awaiting
  // `buildLocalManifest()` when a fresh `noteSent()`+`handleResponse()` cycle starts --
  // both run their bodies concurrently and clobber the shared `firstMismatch`/
  // `recheckTimer` fields in whichever order their promises happen to settle. Chaining
  // every call onto this queue forces each one to fully finish before the next starts,
  // so processing order always matches call order regardless of `buildLocalManifest`'s
  // own timing.
  private responseQueue: Promise<void> = Promise.resolve();
  // Bumped by `stop()` (gh#111 code review, Concurrency finding #2: disconnect-cleanup
  // race). `stop()` can only clear state that's idle at the moment it runs -- it cannot
  // interrupt a `handleResponseLocked` call already suspended mid-`await` on
  // `buildLocalManifest()` (a real disk walk). Capturing this counter just before that
  // await and comparing it just after lets the resumed continuation detect that a
  // disconnect happened while it was waiting and bail out before touching
  // `firstMismatch`/`recheckTimer` or firing `onTransient`/`onConfirmed` for a cycle
  // that belongs to a connection already gone.
  private generation = 0;

  constructor(options: VerifyMonitorOptions) {
    this.opts = options;
  }

  /**
   * Records that a verify-request was just sent for this SD -- call this from the
   * verify timer tick or a manual (SIGUSR1) trigger, both of which already sent the
   * frame themselves (via `RemoteLinkSession.triggerVerify`); this only updates the
   * bookkeeping needed to classify the eventual response. Supersedes any recheck
   * already scheduled: a fresh external check starts a new cycle rather than racing
   * with one in progress.
   */
  noteSent(): void {
    if (this.sendingRecheck) return;
    if (this.recheckTimer) {
      clearTimeout(this.recheckTimer);
      this.recheckTimer = null;
    }
    this.inFlight = 'initial';
    this.firstMismatch = null;
  }

  /**
   * Feeds this monitor the peer's manifest from an inbound verify-response frame.
   * Ignored if no pass is currently in flight (an unsolicited/stale response, e.g. one
   * that arrives after `stop()`).
   */
  async handleResponse(remote: SdManifest): Promise<void> {
    const result = this.responseQueue.then(() => this.handleResponseLocked(remote));
    this.responseQueue = result.catch(() => undefined);
    return result;
  }

  private async handleResponseLocked(remote: SdManifest): Promise<void> {
    if (!this.inFlight) return;
    const kind = this.inFlight;
    this.inFlight = null;

    const generation = this.generation;
    const local = await this.opts.buildLocalManifest();
    if (generation !== this.generation) return;
    const diff = diffSdManifests(local, remote);

    if (isEmptyDiff(diff)) {
      if (kind === 'recheck' && this.firstMismatch) {
        this.opts.onTransient?.(this.firstMismatch);
      }
      this.firstMismatch = null;
      return;
    }

    if (kind === 'recheck') {
      this.opts.onConfirmed?.(diff, local, remote);
      this.firstMismatch = null;
      return;
    }

    this.firstMismatch = diff;
    const delay = this.opts.recheckDelayMs ?? DEFAULT_RECHECK_DELAY_MS;
    this.recheckTimer = setTimeout(() => {
      this.recheckTimer = null;
      this.inFlight = 'recheck';
      this.sendingRecheck = true;
      try {
        this.opts.sendVerifyRequest(this.opts.sdId);
      } finally {
        this.sendingRecheck = false;
      }
    }, delay);
  }

  /**
   * Clears any pending recheck/in-flight state -- call on disconnect so a stale recheck
   * never fires, and a verify-response from before the disconnect is never mistaken for
   * answering a pass started since.
   */
  stop(): void {
    this.generation++;
    if (this.recheckTimer) clearTimeout(this.recheckTimer);
    this.recheckTimer = null;
    this.inFlight = null;
    this.firstMismatch = null;
  }
}
