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
}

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
   */
  dirs: string[];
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
  return header as SyncFrameHeader;
}
