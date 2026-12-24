/**
 * Reactive stdio<->direct-SD-function bridge for `notecove sync-agent`.
 *
 * By design this has NO internal timer: it only acts in response to an inbound
 * {@link Frame}, replying with zero or more frames to send back. The caller (real stdio
 * for a deployed sync-agent process, or an in-memory pipe in tests) owns framing
 * (`encodeFrame`/`tryDecodeFrame` from `@notecove/shared`) and delivery; this class only
 * decides what each message means and which of C1/C2's direct-SD functions to call.
 *
 * All periodic polling (the ADR's "each side runs a background poller") and SSH
 * reconnect/backoff live in `notecove link` (Phase C6/C7), which drives both ends by
 * sending `sync-request` frames on its own schedule — sync-agent itself never decides
 * when to look for new local work on its own initiative via this class alone. Phase E's
 * fs-watch-triggered proactive push (see `ADR/architecture/headless-disconnected-mode.md`,
 * "Component: File-Watch-Triggered Proactive Push") layers on top of this bridge from the
 * outside — on a detected local change, the caller synthesizes the same `sync-request`
 * frame this class already handles for the periodic poller, immediately instead of
 * waiting for the next tick. This class itself needs no changes for that: it has always
 * reacted the same way to a `sync-request` regardless of what triggered it. (The earlier
 * `--fresh`-flag design, Phase F, that this paragraph used to describe is deferred — see
 * the Plan note's "Phase E/F Correction (2026-10-24)".)
 *
 * Outbound batch assembly (`handleSyncRequest`): scans `activity/` for files whose
 * current physical size exceeds what this side has *confirmed* (via `ack`) the peer
 * already has, and sends only the new tail of each. Progress is tracked purely in
 * physical-byte terms per `(peer, sd, file path)` — never by mapping a logical
 * `activitySeq` to a physical offset, which would require reasoning about NCE1 framing
 * overhead for an encrypted SD — so the same logic works unchanged for encrypted and
 * unencrypted SDs. Progress is committed to `LinkSentOffsetRepository` only when an
 * `ack` for that SD arrives, never optimistically at assembly time: if the connection
 * drops before the ack, the next connection's `sync-request` re-offers the same bytes
 * rather than silently skipping them. `applyFileChunk` tolerates that overlap (a
 * duplicate/overlapping chunk is trimmed to its new tail, or dropped if fully
 * redundant) rather than erroring, since a resend after a dropped ack is expected, not a
 * protocol violation. While one offer for an SD is outstanding (sent but not yet
 * acked), a further `sync-request` for it resends that same offer rather than
 * rescanning, so an overlapping request (e.g. right after a reconnect) can't race a
 * fresh scan against bytes already in flight.
 *
 * Attachment files: a `media-note`/`media-task` activity log entry carries only a
 * pointer (itemId + attachmentId) to its content/metadata files, which live outside
 * `activity/` under `notes|tasks/{sharded}/{itemId}/attachments/` (see
 * `ADR/storage/format-design.md`). `assembleOutboundBatch` resolves those pointers and
 * offers the referenced files too, using the same offset-tracking as activity log files.
 *
 * Outbound assembly scans the entire SD file tree (CRDT logs, snapshots,
 * activity/deletion logs, profiles, attachments, ...) so `notecove link` replicates
 * the whole storage directory, not just activity-log tails. `deletionSeq` bookkeeping
 * remains passed through unchanged: deletion log entries carry no sequence field the
 * way activity log entries do (`ParsedActivityLine.sequence`), so there is no
 * content-derived number to re-derive here.
 *
 * Discovery is a flat, unconditional `collectFiles` walk of every top-level item-type
 * directory (`notes/`, `tasks/`, `folders/`, `projects/`, `references/`,
 * `virtual-folders/`), exactly like the pre-existing wholesale scan of `activity/`,
 * `deleted/`, and `profiles/` — it does NOT infer which item directories exist from
 * activity-log contents. `keys/` (an encrypted SD's `KEYINFO` + `{slotId}.slot` files,
 * see `ADR/security/encryption-at-rest.md`'s Key Model) is scanned the same way, for the
 * same reason: it is plaintext, single-writer, append-only-by-new-file content like
 * everything else here. This is a pure replication-completeness matter, not a
 * decrypt-ordering one — `setupSyncAgent` always resolves this side's own content key
 * out-of-band before a bridge/`sds` entry exists at all, so nothing received over this
 * wire protocol, in any order, ever feeds this peer's own ability to decrypt. Without
 * `keys/` in this scan, a newly added/rotated unlock slot on one peer would never reach
 * another peer that has no other path (e.g. no shared cloud folder) to that SD.
 *
 * `SD_ID`/`SD-TYPE`/`SD_VERSION` live directly at the SD root, not under any of the
 * directories above, so the subdirectory walk never finds them on its own — they are
 * offered as three individual root-relative paths instead. A fresh `--local` sync
 * target with nothing on disk yet needs these to end up with a usable SD root, not just
 * its item content.
 * An earlier version derived per-item "itemRoots" to scan from
 * currently-live activity-log entries, as a scan-cost optimization for large SDs. That
 * was a real correctness bug: `ActivityLogger`'s compaction
 * (`compactActivityLogContent`, see `activity-logger.ts`) evicts an item's activity-log
 * entry once the log exceeds its line threshold and the item hasn't been touched
 * recently enough to survive the most-recent-N-unique-items cap — at which point the
 * item's files become permanently invisible to this scan with no entry left to
 * rediscover them from. The same gap made a cold peer's very first sync unreliable too:
 * anything whose activity-log entry had already rolled off by the time linking started
 * would never be offered. Scanning each base directory wholesale costs an extra
 * `listFiles`/`stat` pass per item directory on every sync-request, but `sentOffsets`
 * still gates the expensive part (reading file content), so only enumeration cost grows
 * — a bounded, correctness-motivated tradeoff.
 */

import type { Frame, FileSystemAdapter } from '@notecove/shared';
import { parseActivityFilename } from '@notecove/shared';
import type { LinkWatermarkRepository } from './link-watermark-repository';
import type { LinkSentOffsetRepository } from './link-sent-offset-repository';
import { readActivityLogEntries, readPhysicalFile } from './sd-direct-access.js';
import { collectAllSdPaths } from './sd-scan.js';
import { buildSdManifest } from './sd-manifest.js';
import { assertSafeSdRelativePath, UnsafePathError } from './path-safety.js';
import type { SdDiagnosticSnapshot } from './diagnostic-responder.js';
import type { SyncLinkEvent } from './sync-link-event';
import {
  asSyncFrameHeader,
  SUPPORTED_CAPABILITIES,
  type AckHeader,
  type DiagnosticFileRef,
  type DiagnosticRequestHeader,
  type DiagnosticResponseHeader,
  type HandshakeHeader,
  type SdWatermark,
  type SyncBatchFileRef,
  type SyncBatchHeader,
  type SyncRequestHeader,
  type SyncResponseHeader,
  type VerifyRequestHeader,
  type VerifyResponseHeader,
} from './sync-protocol.js';

export class ProtocolError extends Error {}

export class UnknownSdError extends Error {
  constructor(sdId: string) {
    super(`Unknown SD: ${sdId}`);
  }
}

export class DiagnosticUnsupportedError extends Error {
  constructor(sdId: string) {
    super(
      `diagnostic-request for ${sdId} has no onDiagnosticRequest callback configured on this bridge`
    );
  }
}

export class SyncBatchOffsetMismatchError extends Error {
  constructor(path: string, expectedOffset: number, actualSize: number) {
    super(
      `Offset mismatch applying sync-batch to ${path}: frame declares offset ${expectedOffset}, ` +
        `local file is currently ${actualSize} bytes`
    );
  }
}

/** One SD as seen by the bridge: both access paths, per `sd-direct-access.ts`'s split. */
export interface SyncAgentSdEntry {
  /**
   * This SD's root directory. `file.path` values on the wire are SD-relative (per
   * `SyncBatchFileRef`'s doc comment); both ends must join them against their own
   * (generally different) local root before touching `physicalFs`/`logicalFs`.
   */
  root: string;
  /** Raw disk adapter — never an `EncryptingFileSystemAdapter`. Used for all wire I/O. */
  physicalFs: FileSystemAdapter;
  /** Decrypting (or passthrough) adapter. Used only to parse activity log content. */
  logicalFs: FileSystemAdapter;
}

export interface SyncAgentBridgeOptions {
  instanceId: string;
  sds: Map<string, SyncAgentSdEntry>;
  watermarks: LinkWatermarkRepository;
  sentOffsets: LinkSentOffsetRepository;
  /** Structured-logging hook for C9 observability — see `sync-link-event.ts`. */
  onEvent?: (event: SyncLinkEvent) => void;
  /**
   * Answers a `diagnostic-request` frame (gh#111 Phase 5 bundle export) for one of
   * `sds`: returns this side's own `buildLinkStatusReport()` output and its
   * `notecove-admin crdt-health --json` stdout. Supplied by the CLI layer
   * (`sync-agent.ts`'s `runSyncAgent`), which already holds the `db`/secret-resolution
   * context this class deliberately never touches itself. Omitted means a
   * `diagnostic-request` throws {@link DiagnosticUnsupportedError} rather than silently
   * answering with stale or fabricated data.
   */
  onDiagnosticRequest?: (sdId: string) => Promise<SdDiagnosticSnapshot>;
}

function parentDir(path: string): string {
  // Paths here come from the local fs adapter, so they carry native separators (\ on Windows)
  const idx = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return idx === -1 ? '.' : path.slice(0, idx);
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

interface PendingOffer {
  peerInstanceId: string;
  frame: Frame;
  newOffsets: Map<string, number>;
}

export class SyncAgentBridge {
  private peerInstanceId: string | null = null;
  /** `null` until a handshake is received; `null` also when that handshake carried no
   *  `capabilities` field at all, which itself means the peer predates gh#111's
   *  verify/diagnostic frame types (see `HandshakeHeader.capabilities`'s doc comment). */
  private peerCapabilities: Set<string> | null = null;
  private readonly lastAcks = new Map<string, SdWatermark>();
  private readonly pendingOffers = new Map<string, PendingOffer>();
  private readonly inFlightAssembly = new Map<
    string,
    Promise<{ frame: Frame; newOffsets: Map<string, number> } | null>
  >();

  constructor(private readonly opts: SyncAgentBridgeOptions) {}

  /** Last `ack` watermark received for `sdId` this connection, if any. Test/diagnostic use. */
  getLastAck(sdId: string): SdWatermark | undefined {
    return this.lastAcks.get(sdId);
  }

  /**
   * The peer's advertised frame-type capabilities, from its most recent handshake.
   * `null` before any handshake, or if the peer's handshake omitted `capabilities`
   * entirely — both cases a caller should treat as "assume no gh#111 support."
   */
  getPeerCapabilities(): ReadonlySet<string> | null {
    return this.peerCapabilities;
  }

  async handleFrame(frame: Frame): Promise<Frame[]> {
    const header = asSyncFrameHeader(frame.header);
    switch (header.type) {
      case 'ping':
        return [{ header: { type: 'pong' }, payload: new Uint8Array(0) }];
      case 'pong':
        return [];
      case 'handshake':
        return this.handleHandshake(header);
      case 'sync-batch':
        return this.handleSyncBatch(header, frame.payload);
      case 'ack':
        return this.handleAck(header);
      case 'sync-request':
        return this.handleSyncRequest(header);
      case 'sync-response':
        return [];
      case 'verify-request':
        return this.handleVerifyRequest(header);
      case 'verify-response':
        return [];
      case 'diagnostic-request':
        return this.handleDiagnosticRequest(header);
      case 'diagnostic-response':
        return [];
    }
  }

  private handleHandshake(header: HandshakeHeader): Frame[] {
    this.peerInstanceId = header.instanceId;
    this.peerCapabilities = header.capabilities ? new Set(header.capabilities) : null;
    this.opts.onEvent?.({
      type: 'handshake',
      direction: 'received',
      sdIds: header.sdIds,
      peerInstanceId: header.instanceId,
    });

    const watermarks: Record<string, SdWatermark> = {};
    for (const sdId of header.sdIds) {
      if (!this.opts.sds.has(sdId)) continue;
      const stored = this.opts.watermarks.getWatermark(header.instanceId, sdId);
      watermarks[sdId] = stored
        ? { activitySeq: stored.activitySeq, deletionSeq: stored.deletionSeq }
        : { activitySeq: 0, deletionSeq: 0 };
    }

    const reply: HandshakeHeader = {
      type: 'handshake',
      instanceId: this.opts.instanceId,
      sdIds: [...this.opts.sds.keys()],
      watermarks,
      capabilities: [...SUPPORTED_CAPABILITIES],
    };
    this.opts.onEvent?.({ type: 'handshake', direction: 'sent', sdIds: reply.sdIds });
    return [{ header: reply, payload: new Uint8Array(0) }];
  }

  private requirePeer(): string {
    if (!this.peerInstanceId) {
      throw new ProtocolError('Received frame before handshake');
    }
    return this.peerInstanceId;
  }

  private async handleSyncBatch(header: SyncBatchHeader, payload: Uint8Array): Promise<Frame[]> {
    const peerInstanceId = this.requirePeer();
    const entry = this.opts.sds.get(header.sdId);
    if (!entry) throw new UnknownSdError(header.sdId);

    const declaredTotal = header.files.reduce((sum, f) => sum + f.len, 0);
    if (payload.length !== declaredTotal) {
      throw new ProtocolError(
        `sync-batch payload length ${payload.length} does not match declared files total ${declaredTotal}`
      );
    }
    this.opts.onEvent?.({
      type: 'sync-batch',
      direction: 'received',
      sdId: header.sdId,
      fileCount: header.files.length,
      totalBytes: declaredTotal,
    });

    const existing = this.opts.watermarks.getWatermark(peerInstanceId, header.sdId);
    let activitySeq = existing?.activitySeq ?? 0;
    const deletionSeq = existing?.deletionSeq ?? 0;

    let cursor = 0;
    for (const file of header.files) {
      const chunk = payload.slice(cursor, cursor + file.len);
      cursor += file.len;

      // `file.path` is SD-relative (see `SyncBatchFileRef`'s doc comment) — join against
      // this side's own root, which generally differs from the sender's. Validated first
      // since a peer-controlled `..`-laden path would otherwise let `joinPath` escape
      // `entry.root` entirely (gh#111 code review, Security Critical finding). Checked in
      // its own try/catch, separate from any I/O error below, so a genuine traversal
      // attempt (an arbitrary-file-WRITE primitive here, worse than diagnostic-request's
      // read-only paths) is traced distinctly via `onEvent` instead of silently falling
      // into the generic frame-error catch in `link.ts` that aborts the whole batch with
      // no distinct signal and no ack (gh#111 code review finding #5). Skipping just this
      // one file and continuing is safe: `cursor` already advanced by `file.len` above, so
      // the remaining files' byte ranges in `payload` are unaffected.
      try {
        assertSafeSdRelativePath(file.path);
      } catch (err) {
        if (err instanceof UnsafePathError) {
          this.opts.onEvent?.({
            type: 'unsafe-path-rejected',
            direction: 'received',
            sdId: header.sdId,
            path: file.path,
          });
          continue;
        }
        throw err;
      }
      const localPath = entry.physicalFs.joinPath(entry.root, file.path);
      await this.applyFileChunk(entry.physicalFs, localPath, file.offset, chunk);

      if (parseActivityFilename(entry.physicalFs.basename(localPath))) {
        const entries = await readActivityLogEntries(entry.logicalFs, localPath);
        for (const parsed of entries) {
          if (parsed.sequence > activitySeq) activitySeq = parsed.sequence;
        }
      }
    }

    // Empty leaf directories (gh#111) have no bytes, so unlike `files` above they need
    // no offset/overlap handling -- `mkdir` is idempotent whether or not this directory
    // (or its parent chain) already exists here. `dirs` is optional on the wire (an
    // older sender predating this field omits it entirely) -- defaulting to `[]` keeps
    // an ordinary sync-batch from an unpatched peer from throwing here (gh#111 code
    // review, API Design Critical finding: a required field broke backward compat).
    for (const dirPath of header.dirs ?? []) {
      try {
        assertSafeSdRelativePath(dirPath);
      } catch (err) {
        if (err instanceof UnsafePathError) {
          this.opts.onEvent?.({
            type: 'unsafe-path-rejected',
            direction: 'received',
            sdId: header.sdId,
            path: dirPath,
          });
          continue;
        }
        throw err;
      }
      await entry.physicalFs.mkdir(entry.physicalFs.joinPath(entry.root, dirPath));
    }

    this.opts.watermarks.upsertWatermark(peerInstanceId, header.sdId, { activitySeq, deletionSeq });

    const ack: AckHeader = {
      type: 'ack',
      sdId: header.sdId,
      watermark: { activitySeq, deletionSeq },
    };
    this.opts.onEvent?.({
      type: 'ack',
      direction: 'sent',
      sdId: header.sdId,
      activitySeq,
      deletionSeq,
    });
    return [{ header: ack, payload: new Uint8Array(0) }];
  }

  /**
   * A chunk whose declared `offset` lands strictly beyond the receiver's current file
   * size is a real gap (missing bytes) and still throws. One at or before the current
   * size is an overlapping/duplicate resend — expected after a dropped connection whose
   * `ack` never arrived (see the class doc comment) — and is trimmed to just its new
   * tail (or dropped entirely if fully redundant) rather than rejected.
   */
  private async applyFileChunk(
    fs: FileSystemAdapter,
    path: string,
    offset: number,
    data: Uint8Array
  ): Promise<void> {
    const exists = await fs.exists(path);
    const currentSize = exists ? (await fs.stat(path)).size : 0;
    if (offset > currentSize) {
      throw new SyncBatchOffsetMismatchError(path, offset, currentSize);
    }
    if (offset < currentSize) {
      const alreadyApplied = currentSize - offset;
      if (alreadyApplied >= data.length) return;
      data = data.slice(alreadyApplied);
    }
    if (!exists) {
      await fs.mkdir(parentDir(path));
      await fs.writeFile(path, data);
    } else {
      await fs.appendFile(path, data);
    }
  }

  private handleAck(header: AckHeader): Frame[] {
    this.requirePeer();
    this.opts.onEvent?.({
      type: 'ack',
      direction: 'received',
      sdId: header.sdId,
      activitySeq: header.watermark.activitySeq,
      deletionSeq: header.watermark.deletionSeq,
    });
    this.lastAcks.set(header.sdId, header.watermark);

    const pending = this.pendingOffers.get(header.sdId);
    if (pending) {
      this.opts.sentOffsets.upsertSentOffsets(
        pending.peerInstanceId,
        header.sdId,
        pending.newOffsets
      );
      this.pendingOffers.delete(header.sdId);
    }

    return [];
  }

  private async handleSyncRequest(header: SyncRequestHeader): Promise<Frame[]> {
    const peerInstanceId = this.requirePeer();
    const entry = this.opts.sds.get(header.sdId);
    if (!entry) throw new UnknownSdError(header.sdId);

    const response: Frame = {
      header: { type: 'sync-response', sdId: header.sdId } satisfies SyncResponseHeader,
      payload: new Uint8Array(0),
    };

    const pending = this.pendingOffers.get(header.sdId);
    if (pending) {
      this.emitSyncBatchSent(header.sdId, pending.frame);
      return [pending.frame, response];
    }

    // `assembleOutboundBatch` is real async disk I/O; a second `sync-request` for the
    // same sdId can arrive (another poll tick, or a resend) before this one resolves and
    // sets `pendingOffers` below — a classic check-then-act race. Share one in-flight
    // assembly per sdId so overlapping callers all await the SAME result instead of each
    // independently re-reading the same files and separately resending identical bytes.
    let assembly = this.inFlightAssembly.get(header.sdId);
    if (!assembly) {
      assembly = this.assembleOutboundBatch(peerInstanceId, header.sdId, entry);
      this.inFlightAssembly.set(header.sdId, assembly);
      // `.finally()` returns its OWN promise that re-rejects when `assembly` does; that
      // derived promise has no consumer of its own, so without this `.catch()` a reject
      // here surfaces as an unhandled rejection (and fails the test) even though
      // `assembly` itself is properly handled below via the `await`/caller `.catch()` chain.
      void assembly.finally(() => this.inFlightAssembly.delete(header.sdId)).catch(() => undefined);
    }
    const batch = await assembly;
    if (!batch) return [response];

    this.pendingOffers.set(header.sdId, {
      peerInstanceId,
      frame: batch.frame,
      newOffsets: batch.newOffsets,
    });
    this.emitSyncBatchSent(header.sdId, batch.frame);
    return [batch.frame, response];
  }

  /**
   * Out-of-band manifest exchange (gh#111 Phase 3), layered on top of the offset-based
   * sync-batch/ack protocol for diagnosing "why didn't X sync?" independent of whatever
   * `sentOffsets`/watermark state this connection has accumulated: builds a full manifest
   * of this side's SD (every file's path+size, plus empty leaf dirs) and returns it
   * directly, rather than comparing against the peer's own state here — the caller
   * (`notecove link`, or a diagnostic tool) is responsible for diffing two manifests via
   * `diffSdManifests`.
   */
  private async handleVerifyRequest(header: VerifyRequestHeader): Promise<Frame[]> {
    this.requirePeer();
    const entry = this.opts.sds.get(header.sdId);
    if (!entry) throw new UnknownSdError(header.sdId);

    const manifest = await buildSdManifest(entry.physicalFs, entry.root, {
      hash: header.includeHashes,
    });

    const response: VerifyResponseHeader = {
      type: 'verify-response',
      sdId: header.sdId,
      files: manifest.files,
      dirs: manifest.dirs,
    };
    return [{ header: response, payload: new Uint8Array(0) }];
  }

  /**
   * Answers a gh#111 Phase 5 bundle-export `diagnostic-request`: this side's own
   * watermark/crdt-health state (via `onDiagnosticRequest`, since this class has no
   * `db`/secret-resolution context of its own) plus the PHYSICAL bytes of whichever
   * requested paths this side actually has — a path it lacks is silently skipped, since
   * the requester's own manifest already told it which side(s) have each mismatched
   * path.
   */
  private async handleDiagnosticRequest(header: DiagnosticRequestHeader): Promise<Frame[]> {
    this.requirePeer();
    const entry = this.opts.sds.get(header.sdId);
    if (!entry) throw new UnknownSdError(header.sdId);
    if (!this.opts.onDiagnosticRequest) {
      throw new DiagnosticUnsupportedError(header.sdId);
    }

    const { watermarks, crdtHealth } = await this.opts.onDiagnosticRequest(header.sdId);

    const files: DiagnosticFileRef[] = [];
    const chunks: Uint8Array[] = [];
    for (const path of header.paths) {
      // Peer-controlled (gh#111 code review, Security High finding: an unvalidated path
      // here is an arbitrary-file-read primitive). Checked in its own try/catch, separate
      // from the "do we have this file" read below, so a traversal attempt is traced via
      // `onEvent` (gh#111 code review, Error Handling High finding) instead of vanishing
      // into the same catch as an ordinary missing path.
      try {
        assertSafeSdRelativePath(path);
      } catch (err) {
        if (err instanceof UnsafePathError) {
          this.opts.onEvent?.({
            type: 'unsafe-path-rejected',
            direction: 'received',
            sdId: header.sdId,
            path,
          });
        }
        continue;
      }

      let bytes: Uint8Array;
      try {
        bytes = await readPhysicalFile(
          entry.physicalFs,
          entry.physicalFs.joinPath(entry.root, path)
        );
      } catch {
        continue;
      }
      files.push({ path, len: bytes.length });
      chunks.push(bytes);
    }

    const response: DiagnosticResponseHeader = {
      type: 'diagnostic-response',
      sdId: header.sdId,
      watermarks,
      crdtHealth,
      files,
      // gh#111 code review, Concurrency finding #10: echoed verbatim so the requester's
      // `DiagnosticRequestCorrelator.handleResponse` can tell this apart from a response
      // to a different, later request for the same SD.
      requestId: header.requestId,
    };
    return [{ header: response, payload: concatBytes(chunks) }];
  }

  private emitSyncBatchSent(sdId: string, frame: Frame): void {
    const header = frame.header as SyncBatchHeader;
    this.opts.onEvent?.({
      type: 'sync-batch',
      direction: 'sent',
      sdId,
      fileCount: header.files.length,
      totalBytes: frame.payload.length,
    });
  }

  private async assembleOutboundBatch(
    peerInstanceId: string,
    sdId: string,
    entry: SyncAgentSdEntry
  ): Promise<{ frame: Frame; newOffsets: Map<string, number> } | null> {
    const sentOffsets = this.opts.sentOffsets.getAllSentOffsets(peerInstanceId, sdId);

    const fileRefs: SyncBatchFileRef[] = [];
    const chunks: Uint8Array[] = [];
    const newOffsets = new Map<string, number>();

    const offerFile = async (relativePath: string, fullPath: string): Promise<void> => {
      let stat;
      try {
        stat = await entry.physicalFs.stat(fullPath);
      } catch {
        return;
      }
      if (!stat || stat.isDirectory) return;
      const alreadySent = sentOffsets.get(relativePath) ?? 0;
      if (stat.size <= alreadySent) return;

      const data = await readPhysicalFile(entry.physicalFs, fullPath);
      const chunk = data.slice(alreadySent);
      fileRefs.push({ path: relativePath, offset: alreadySent, len: chunk.length });
      chunks.push(chunk);
      newOffsets.set(relativePath, stat.size);
    };

    // Unconditional wholesale scan of every top-level directory in the SD -- see the
    // class doc comment for why this replaced activity-log-derived targeted discovery.
    const { files: candidatePaths, emptyDirs } = await collectAllSdPaths(
      entry.physicalFs,
      entry.root
    );

    const sortedPaths = [...candidatePaths].sort();
    for (const relativePath of sortedPaths) {
      const fullPath = entry.physicalFs.joinPath(entry.root, relativePath);
      await offerFile(relativePath, fullPath);
    }

    if (fileRefs.length === 0 && emptyDirs.size === 0) return null;

    const batchHeader: SyncBatchHeader = {
      type: 'sync-batch',
      sdId,
      files: fileRefs,
      dirs: [...emptyDirs].sort(),
    };
    return { frame: { header: batchHeader, payload: concatBytes(chunks) }, newOffsets };
  }
}
