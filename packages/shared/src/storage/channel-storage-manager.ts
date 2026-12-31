/**
 * ChannelStorageManager - Manages chat channel CRDT storage using append-only logs
 *
 * Handles loading channels from logs and saving updates. Follows the same
 * pattern as ReferenceStorageManager, including the DB-cache fast path: the
 * `chat_channel_sync_state` SQLite table (migration v58) caches the decoded
 * doc state + vector clock so a cold load doesn't need to replay every log
 * file from scratch.
 *
 * Per-item sharded storage: {SD}/channels/{a}/{b}/{id}/logs/
 */

import type { LogWriter } from './log-writer.js';
import type { FileSystemAdapter } from './types.js';
import type { ChatChannelSyncState } from '../database/schema.js';
import type { LogCompressionOptions, VectorClock, SaveUpdateResult } from './storage-types.js';
import {
  loadFromDisk,
  loadFromCache,
  createLogWriter,
  initializeSequence,
  saveUpdateQueued,
  finalizeWriters,
} from './crdt-storage-engine.js';
import { SnapshotWriter, type SnapshotWriteOptions } from './snapshot-writer.js';
import { cleanupSnapshotsWithDecay } from './snapshot-cleanup.js';

/** Paths needed for channel storage operations */
interface ChannelLogPaths {
  logs: string;
  snapshots: string;
}

/** Result of loading a channel */
interface LoadChannelResult {
  doc: import('yjs').Doc;
  vectorClock: VectorClock;
}

/** Database operations needed by ChannelStorageManager */
export interface ChatChannelSyncStateDb {
  getChatChannelSyncState(channelId: string, sdId: string): Promise<ChatChannelSyncState | null>;
  upsertChatChannelSyncState(state: ChatChannelSyncState): Promise<void>;
}

export class ChannelStorageManager {
  private readonly fs: FileSystemAdapter;
  private readonly db: ChatChannelSyncStateDb;
  private readonly profileId: string;
  private readonly instanceId: string;
  private readonly compressionOptions: LogCompressionOptions | undefined;
  private readonly logWriters: Map<string, LogWriter> = new Map();
  private readonly sequences: Map<string, number> = new Map();
  private readonly writeQueues: Map<string, Promise<SaveUpdateResult>> = new Map();

  constructor(
    fs: FileSystemAdapter,
    db: ChatChannelSyncStateDb,
    profileId: string,
    instanceId: string,
    compressionOptions?: LogCompressionOptions
  ) {
    this.fs = fs;
    this.db = db;
    this.profileId = profileId;
    this.instanceId = instanceId;
    this.compressionOptions = compressionOptions;
  }

  /**
   * Load a channel from storage (snapshots + logs).
   * Full load path — reads all files, bypassing the DB cache.
   */
  async loadChannel(
    sdId: string,
    channelId: string,
    paths: ChannelLogPaths
  ): Promise<LoadChannelResult> {
    const result = await loadFromDisk({
      snapshotsDir: paths.snapshots,
      logsDir: paths.logs,
      fs: this.fs,
      compressionOptions: this.compressionOptions,
      logTag: 'ChannelStorageManager',
    });

    initializeSequence(this.instanceId, `${sdId}:${channelId}`, result.vectorClock, this.sequences);

    return result;
  }

  /**
   * Load a channel from DB cache (fast path).
   * If cache exists, loads cached state and applies any new log records.
   *
   * @returns LoadChannelResult if cache exists, null otherwise
   */
  async loadChannelFromCache(
    sdId: string,
    channelId: string,
    paths: ChannelLogPaths
  ): Promise<LoadChannelResult | null> {
    const cached = await this.db.getChatChannelSyncState(channelId, sdId);

    if (!cached) {
      return null;
    }

    const result = await loadFromCache({
      cachedDocumentState: cached.documentState,
      cachedVectorClockJson: cached.vectorClock,
      logsDir: paths.logs,
      fs: this.fs,
      compressionOptions: this.compressionOptions,
      logTag: 'ChannelStorageManager',
    });

    initializeSequence(this.instanceId, `${sdId}:${channelId}`, result.vectorClock, this.sequences);

    return result;
  }

  /**
   * Save document state to database (for fast loading).
   */
  async saveDbSnapshot(
    sdId: string,
    channelId: string,
    encodedState: Uint8Array,
    vectorClock: VectorClock
  ): Promise<void> {
    await this.db.upsertChatChannelSyncState({
      channelId,
      sdId,
      vectorClock: JSON.stringify(vectorClock),
      documentState: encodedState,
      updatedAt: Date.now(),
    });
  }

  /**
   * Save an update to the log file.
   * Creates/appends to the current log file for this channel.
   *
   * Uses a queue to serialize writes per channel, ensuring records are written
   * in sequence order even when multiple updates arrive concurrently.
   */
  async saveUpdate(
    sdId: string,
    channelId: string,
    paths: ChannelLogPaths,
    update: Uint8Array
  ): Promise<SaveUpdateResult> {
    const key = `${sdId}:${channelId}`;
    const writer = this.getLogWriter(channelId, paths);

    return saveUpdateQueued({
      queueKey: key,
      seqKey: key,
      writer,
      update,
      sequences: this.sequences,
      writeQueues: this.writeQueues,
    });
  }

  /**
   * Get or create a LogWriter for a channel.
   */
  getLogWriter(channelId: string, paths: ChannelLogPaths): LogWriter {
    const existing = this.logWriters.get(channelId);
    if (existing) {
      return existing;
    }

    const writer = createLogWriter({
      logsDir: paths.logs,
      profileId: this.profileId,
      instanceId: this.instanceId,
      fs: this.fs,
      compressionOptions: this.compressionOptions,
      logTag: 'ChannelStorageManager',
    });
    this.logWriters.set(channelId, writer);
    return writer;
  }

  /**
   * Write a periodic disk snapshot for a channel and clean up old ones per the
   * exponential-decay retention policy (ADR/storage/Storage_Implementation_Tenets.md
   * L109-144). This is the cross-device (filesystem) snapshot tier, distinct
   * from saveDbSnapshot's local-only SQLite cache tier - unlike notes/tasks
   * (which write their filesystem snapshot once, at import time), channels
   * refresh this one periodically since this is the only tier that syncs
   * across devices.
   */
  async saveSnapshot(
    paths: ChannelLogPaths,
    encodedState: Uint8Array,
    vectorClock: VectorClock
  ): Promise<void> {
    const entries = Object.entries(vectorClock).map(([entryInstanceId, entry]) => ({
      instanceId: entryInstanceId,
      sequence: entry.sequence,
      offset: entry.offset,
      filename: entry.file,
    }));

    const writeOptions: SnapshotWriteOptions = { profileId: this.profileId };
    if (this.compressionOptions?.compress) {
      writeOptions.compress = this.compressionOptions.compress;
    }

    await SnapshotWriter.write(
      paths.snapshots,
      this.instanceId,
      entries,
      encodedState,
      this.fs,
      writeOptions
    );

    await cleanupSnapshotsWithDecay(paths.snapshots, this.fs);
  }

  async drainWriteQueues(): Promise<void> {
    await Promise.allSettled(this.writeQueues.values());
  }

  async finalize(): Promise<void> {
    await this.drainWriteQueues();
    this.writeQueues.clear();
    await finalizeWriters(this.logWriters);
  }
}
