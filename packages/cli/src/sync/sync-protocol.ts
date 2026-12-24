/**
 * Typed frame header shapes for the `notecove link` <-> `notecove sync-agent` wire
 * protocol (the `ssh-frame`/`local-fs` Transport's `Frame.header`, which is `unknown` at
 * the `frame-protocol.ts` layer).
 *
 * @see ADR/architecture/headless-disconnected-mode.md, "Wire Protocol" message table.
 */

import type { SdStatusReport } from './link-status.js';

export interface SdWatermark {
  activitySeq: number;
  deletionSeq: number;
}

type WatermarksBySd = Record<string, SdWatermark>;

export interface HandshakeHeader {
  type: 'handshake';
  instanceId: string;
  sdIds: string[];
  watermarks: WatermarksBySd;
  /**
   * Frame types this side can handle beyond the original Phase 1 set (gh#111 code
   * review, API Design High finding: sending a `verify-request`/`diagnostic-request` to
   * an older peer that predates this field can crash that peer's whole process, since
   * its own `asSyncFrameHeader` rejects an unrecognized `type` outright). Optional so an
   * older peer's handshake (which omits it) is still valid — its ABSENCE is itself the
   * signal that the peer predates `'verify'`/`'diagnostic'` support.
   */
  capabilities?: string[];
}

/** This build's own frame-type capabilities, advertised in every handshake (gh#111). */
export const SUPPORTED_CAPABILITIES: readonly string[] = ['verify', 'diagnostic'];

export interface SyncBatchFileRef {
  /** Path within the SD, as produced by the sending side's `FileSystemAdapter.joinPath`. */
  path: string;
  /** Physical byte offset this chunk starts at; must equal the receiver's current file size. */
  offset: number;
  /** Length in bytes of this file's chunk within the frame's payload. */
  len: number;
}

export interface SyncBatchHeader {
  type: 'sync-batch';
  sdId: string;
  files: SyncBatchFileRef[];
  /**
   * SD-relative paths of empty leaf directories (e.g. a note's eagerly-created, still-
   * empty `snapshots/`/`attachments/` dir) to create on the receiver. Unlike `files`,
   * there is no byte offset to track here — the sender re-offers every empty leaf
   * directory it currently finds on every assembled batch, and the receiver's `mkdir`
   * is idempotent, so a repeat offer of an already-created directory is a harmless
   * no-op rather than something that needs its own ack-gated bookkeeping (see
   * `SyncBatchFileRef`'s offset/ack tracking, which exists only because file content
   * has bytes that must not be silently skipped on a resend).
   *
   * Optional, NOT required: a sender predating this field (gh#111) omits it entirely,
   * and a receiver must treat that the same as an empty array rather than throwing (see
   * `SyncAgentBridge.handleSyncBatch`'s `?? []`) — gh#111 code review caught this as a
   * backward-compatibility break when it was first added as required.
   */
  dirs?: string[];
}

/**
 * Deviates slightly from the ADR's message table (which lists `ack`'s fields as just
 * `type`, `watermarks`, with no `sdId`): a `sync-batch` is always for a single SD, so its
 * `ack` is scoped to that one SD's watermark rather than a map of all SDs, letting a
 * receiver report progress per-batch instead of only at handshake time.
 */
export interface AckHeader {
  type: 'ack';
  sdId: string;
  watermark: SdWatermark;
}

export interface SyncRequestHeader {
  type: 'sync-request';
  sdId: string;
}

export interface SyncResponseHeader {
  type: 'sync-response';
  sdId: string;
}

interface PingHeader {
  type: 'ping';
}

interface PongHeader {
  type: 'pong';
}

/** One file's identity within an SD manifest (gh#111 Phase 3). `hash` is present only when the requester opted in via `VerifyRequestHeader.includeHashes` -- it's a sha256 over the file's raw physical bytes, expensive enough on a large SD that it must stay opt-in. */
export interface ManifestEntry {
  /** SD-relative path, as produced by `sd-scan.ts`'s walk (matches `SyncBatchFileRef.path`'s convention). */
  path: string;
  size: number;
  hash?: string;
}

export interface VerifyRequestHeader {
  type: 'verify-request';
  sdId: string;
  /** Opt into a per-file sha256 content hash; omitted/false compares by path+size only. */
  includeHashes?: boolean;
}

export interface VerifyResponseHeader {
  type: 'verify-response';
  sdId: string;
  files: ManifestEntry[];
  /** SD-relative paths of empty leaf directories, same convention as `SyncBatchHeader.dirs`. */
  dirs: string[];
}

/** One file's physical byte length within a `diagnostic-response`'s payload, in `files` order (same convention as `SyncBatchFileRef`, minus `offset` -- a diagnostic response is a one-shot full read, never an incremental tail). */
export interface DiagnosticFileRef {
  /** SD-relative path, matching `DiagnosticRequestHeader.paths`' convention. */
  path: string;
  len: number;
}

/**
 * Out-of-band bundle-export request (gh#111 Phase 5): fetches the peer's own
 * `buildLinkStatusReport()`/`notecove-admin crdt-health` output plus the PHYSICAL bytes
 * of specific mismatched paths, so `writeVerifyBundle` can assemble a diagnostic bundle
 * for a CONFIRMED verify mismatch without needing filesystem access to the remote SD.
 */
export interface DiagnosticRequestHeader {
  type: 'diagnostic-request';
  sdId: string;
  /** SD-relative paths whose PHYSICAL bytes are wanted. A path this side doesn't have is silently omitted from the response rather than erroring -- the requester's own manifest already told it which side(s) have each path. */
  paths: string[];
  /**
   * Opaque id the requester generated for this specific round trip (gh#111 code review,
   * Concurrency finding #10), echoed back verbatim on `DiagnosticResponseHeader` so
   * `DiagnosticRequestCorrelator.handleResponse` can tell a late response for an
   * already-cancelled request apart from one answering a freshly-issued request -- both
   * otherwise look identical, since `sdId` is constant for the whole session. Optional so
   * a peer predating this field (an older build) is still a valid sender/responder; see
   * `DiagnosticResponseHeader.requestId`'s doc comment for what an absent echo means.
   */
  requestId?: string;
}

export interface DiagnosticResponseHeader {
  type: 'diagnostic-response';
  sdId: string;
  /** The responding side's own `buildLinkStatusReport()` output. */
  watermarks: SdStatusReport;
  /** The responding side's own `notecove-admin crdt-health --json` stdout, verbatim. */
  crdtHealth: string;
  /** Describes the payload's byte ranges, in order; only paths this side actually has. */
  files: DiagnosticFileRef[];
  /** Echoes `DiagnosticRequestHeader.requestId` back verbatim. Absent only when answering a pre-gh#111-finding-#10 peer's request (which never sent one) -- the correlator trusts such a response as-is rather than dropping it, since there's nothing to validate against. */
  requestId?: string;
}

export type SyncFrameHeader =
  | HandshakeHeader
  | SyncBatchHeader
  | AckHeader
  | SyncRequestHeader
  | SyncResponseHeader
  | PingHeader
  | PongHeader
  | VerifyRequestHeader
  | VerifyResponseHeader
  | DiagnosticRequestHeader
  | DiagnosticResponseHeader;

export class MalformedFrameError extends Error {
  constructor(reason: string) {
    super(`Malformed sync frame header: ${reason}`);
  }
}

/** Runtime guard turning a decoded frame's `unknown` header into a {@link SyncFrameHeader}. */
export function asSyncFrameHeader(header: unknown): SyncFrameHeader {
  if (typeof header !== 'object' || header === null || !('type' in header)) {
    throw new MalformedFrameError('header is not an object with a "type" field');
  }
  const type = header.type;
  if (typeof type !== 'string') {
    throw new MalformedFrameError('"type" field is not a string');
  }
  const known: ReadonlySet<string> = new Set([
    'handshake',
    'sync-batch',
    'ack',
    'sync-request',
    'sync-response',
    'ping',
    'pong',
    'verify-request',
    'verify-response',
    'diagnostic-request',
    'diagnostic-response',
  ]);
  if (!known.has(type)) {
    throw new MalformedFrameError(`unknown frame type "${type}"`);
  }
  assertArrayFieldsIfPresent(header, type);
  return header as SyncFrameHeader;
}

/**
 * Per-type array-shape check for the fields every handler iterates with a bare
 * `for...of` (`sync-batch.files`/`.dirs`, `verify-response.files`/`.dirs`,
 * `diagnostic-request.paths`, `diagnostic-response.files`) — a malformed peer sending,
 * say, a string where `files` should be an array previously surfaced as a raw
 * `TypeError` deep inside a handler instead of a clean, caught protocol error (gh#111
 * code review, Error Handling finding). Only checks fields that are present: the
 * optional ones (`sync-batch.dirs`) are allowed to be entirely absent — see
 * {@link SyncBatchHeader.dirs}'s doc comment.
 */
function assertArrayFieldsIfPresent(header: Record<string, unknown>, type: string): void {
  const arrayFieldsByType: Record<string, string[]> = {
    'sync-batch': ['files', 'dirs'],
    'verify-response': ['files', 'dirs'],
    'diagnostic-request': ['paths'],
    'diagnostic-response': ['files'],
  };
  for (const field of arrayFieldsByType[type] ?? []) {
    if (field in header && !Array.isArray(header[field])) {
      throw new MalformedFrameError(`"${type}" header's "${field}" field is not an array`);
    }
  }
}
