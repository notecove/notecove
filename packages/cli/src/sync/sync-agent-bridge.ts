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
 * Outbound assembly now scans the entire SD file tree (CRDT logs, snapshots,
 * activity/deletion logs, profiles, attachments, ...) so `notecove link` replicates
 * the whole storage directory, not just activity-log tails. `deletionSeq` bookkeeping
 * remains passed through unchanged: deletion log entries carry no sequence field the
 * way activity log entries do (`ParsedActivityLine.sequence`), so there is no
 * content-derived number to re-derive here.
 */

import type { Frame, FileSystemAdapter } from '@notecove/shared';
import { parseActivityFilename, getShardedPath } from '@notecove/shared';
import type { LinkWatermarkRepository } from './link-watermark-repository';
import type { LinkSentOffsetRepository } from './link-sent-offset-repository';
import {
  listActivityLogFiles,
  readActivityLogEntries,
  readPhysicalFile,
} from './sd-direct-access.js';
import type { SyncLinkEvent } from './sync-link-event';
import {
  asSyncFrameHeader,
  type AckHeader,
  type HandshakeHeader,
  type SdWatermark,
  type SyncBatchFileRef,
  type SyncBatchHeader,
  type SyncRequestHeader,
  type SyncResponseHeader,
} from './sync-protocol.js';

export class ProtocolError extends Error {}

export class UnknownSdError extends Error {
  constructor(sdId: string) {
    super(`Unknown SD: ${sdId}`);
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
}

function parentDir(path: string): string {
  const idx = path.lastIndexOf('/');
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
    }
  }

  private handleHandshake(header: HandshakeHeader): Frame[] {
    this.peerInstanceId = header.instanceId;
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
      // this side's own root, which generally differs from the sender's.
      const localPath = entry.physicalFs.joinPath(entry.root, file.path);
      await this.applyFileChunk(entry.physicalFs, localPath, file.offset, chunk);

      if (parseActivityFilename(entry.physicalFs.basename(localPath))) {
        const entries = await readActivityLogEntries(entry.logicalFs, localPath);
        for (const parsed of entries) {
          if (parsed.sequence > activitySeq) activitySeq = parsed.sequence;
        }
      }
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

  /**
   * Recursively collects the relative paths of every file under `dir` (which maps to
   * `relativeDir` relative to the SD root) into `acc`. Directories are descended into;
   * anything that cannot be stat'd is treated as a leaf so that in-memory test adapters
   * that do not model directories still contribute their files.
   */
  private async collectFiles(
    fs: FileSystemAdapter,
    dir: string,
    relativeDir: string,
    acc: Set<string>,
    seenDirs: Set<string>
  ): Promise<void> {
    let names: string[];
    try {
      names = await fs.listFiles(dir);
    } catch {
      return;
    }
    for (const name of [...names].sort()) {
      // Skip transient compaction/atomic-write temp files; they are not part of the SD.
      if (name.endsWith('.tmp')) continue;
      const full = fs.joinPath(dir, name);
      const rel = relativeDir ? `${relativeDir}/${name}` : name;
      let stat;
      try {
        stat = await fs.stat(full);
      } catch {
        stat = undefined;
      }
      if (stat && stat.isDirectory) {
        if (seenDirs.has(full)) continue;
        seenDirs.add(full);
        await this.collectFiles(fs, full, rel, acc, seenDirs);
      } else {
        // Skip entries that are clearly directories we couldn't stat but that listFiles
        // reported as having children? We can't know; treat as file (offerFile will
        // stat and skip if missing).
        acc.add(rel);
      }
    }
  }

  private baseDirForItemType(itemType: string): string | null {
    switch (itemType) {
      case 'note':
      case 'media-note':
        return 'notes';
      case 'task':
      case 'media-task':
        return 'tasks';
      case 'reference':
        return 'references';
      case 'folder':
        return 'folders';
      case 'project':
        return 'projects';
      case 'virtual-folder':
        return 'virtual-folders';
      default:
        return null;
    }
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

    // Targeted discovery: only the small top-level log/profile directories are
    // scanned wholesale; everything under notes/tasks/references/... is pulled in
    // per-item based on what the activity logs advertise, so a large SD does not
    // require stating every file on every sync pass.
    const candidatePaths = new Set<string>();

    for (const sub of ['activity', 'deleted', 'profiles']) {
      await this.collectFiles(
        entry.physicalFs,
        entry.physicalFs.joinPath(entry.root, sub),
        sub,
        candidatePaths,
        new Set()
      );
    }

    const activityDir = entry.logicalFs.joinPath(entry.root, 'activity');
    const activityFiles = await listActivityLogFiles(entry.logicalFs, activityDir);

    // Item directories implied by activity-log entries. A singleton (folder/
    // project/virtual-folder) maps to its whole directory; a note/task/reference
    // maps to its sharded item directory.
    const itemRoots = new Set<string>();
    for (const file of activityFiles) {
      candidatePaths.add(entry.physicalFs.joinPath('activity', file.filename));
      let parsedEntries: ReturnType<typeof readActivityLogEntries> extends Promise<infer T>
        ? T
        : never;
      try {
        parsedEntries = await readActivityLogEntries(entry.logicalFs, file.path);
      } catch {
        parsedEntries = [];
      }
      for (const parsed of parsedEntries) {
        const baseDir = this.baseDirForItemType(parsed.itemType);
        if (!baseDir) continue;
        let itemRoot: string;
        if (
          parsed.itemType === 'folder' ||
          parsed.itemType === 'project' ||
          parsed.itemType === 'virtual-folder' ||
          parsed.itemId === '0'
        ) {
          itemRoot = baseDir;
        } else {
          if (!parsed.itemId || parsed.itemId.length < 2) continue;
          itemRoot = getShardedPath(baseDir, parsed.itemId).replace(/\/+$/, '');
        }
        itemRoots.add(itemRoot);
      }
    }

    for (const itemRoot of itemRoots) {
      await this.collectFiles(
        entry.physicalFs,
        entry.physicalFs.joinPath(entry.root, itemRoot),
        itemRoot,
        candidatePaths,
        new Set()
      );
    }

    // Fallback for adapters that cannot enumerate nested directories: resolve
    // attachments referenced by media-* activity entries directly.
    for (const file of activityFiles) {
      let parsedEntries: ReturnType<typeof readActivityLogEntries> extends Promise<infer T>
        ? T
        : never;
      try {
        parsedEntries = await readActivityLogEntries(entry.logicalFs, file.path);
      } catch {
        parsedEntries = [];
      }
      for (const parsed of parsedEntries) {
        if (parsed.itemType !== 'media-note' && parsed.itemType !== 'media-task') continue;
        if (!parsed.itemId || !parsed.attachmentId) continue;
        const baseDir = parsed.itemType === 'media-note' ? 'notes' : 'tasks';
        const shardedDir = getShardedPath(baseDir, parsed.itemId);
        const attachmentsDir = entry.physicalFs.joinPath(shardedDir, 'attachments');
        const fullAttachmentsDir = entry.physicalFs.joinPath(entry.root, attachmentsDir);
        let names: string[] = [];
        try {
          names = (await entry.physicalFs.listFiles(fullAttachmentsDir))
            .filter((name) => name.startsWith(`${parsed.attachmentId}.`))
            .sort();
        } catch {
          // keep names as []
        }
        for (const name of names) {
          candidatePaths.add(entry.physicalFs.joinPath(attachmentsDir, name));
        }
      }
    }

    const sortedPaths = [...candidatePaths].sort();
    for (const relativePath of sortedPaths) {
      const fullPath = entry.physicalFs.joinPath(entry.root, relativePath);
      await offerFile(relativePath, fullPath);
    }

    if (fileRefs.length === 0) return null;

    const batchHeader: SyncBatchHeader = { type: 'sync-batch', sdId, files: fileRefs };
    return { frame: { header: batchHeader, payload: concatBytes(chunks) }, newOffsets };
  }
}
