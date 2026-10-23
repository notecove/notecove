/**
 * Typed frame header shapes for the `notecove link` <-> `notecove sync-agent` wire
 * protocol (the `ssh-frame`/`local-fs` Transport's `Frame.header`, which is `unknown` at
 * the `frame-protocol.ts` layer).
 *
 * @see ADR/architecture/headless-disconnected-mode.md, "Wire Protocol" message table.
 */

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

export type SyncFrameHeader =
  | HandshakeHeader
  | SyncBatchHeader
  | AckHeader
  | SyncRequestHeader
  | SyncResponseHeader
  | PingHeader
  | PongHeader;

class MalformedFrameError extends Error {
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
  ]);
  if (!known.has(type)) {
    throw new MalformedFrameError(`unknown frame type "${type}"`);
  }
  return header as SyncFrameHeader;
}
