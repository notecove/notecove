/**
 * CRDT Storage Engine — shared utility functions for all storage managers
 *
 * Extracts the duplicated logic from note/task/folder/project/projects/smart-folder
 * storage managers into parameterized functions. Each manager delegates to these
 * functions while keeping its own public API and DB-specific concerns.
 *
 * @see ADR/storage/format-design.md for specification
 */

import { isLogFileCoveredByClock } from './log-file-order.js';
import * as Y from 'yjs';
import { LogWriter } from './log-writer.js';
import { LogReader } from './log-reader.js';
import { SnapshotReader } from './snapshot-reader.js';
import type { FileSystemAdapter } from './types.js';
import type { VectorClock, LogCompressionOptions, SaveUpdateResult } from './storage-types.js';
import type { Logger } from '../logging/types.js';

/** Minimal console-based logger fallback when no Logger is provided */
const consoleLogger: Logger = {
  debug: (msg: string) => console.log(msg),
  info: (msg: string) => console.log(msg),
  warn: (msg: string, ctx?: Record<string, unknown>) =>
    ctx ? console.warn(msg, ctx) : console.warn(msg),
  error: (msg: string, err?: Error, ctx?: Record<string, unknown>) =>
    ctx ? console.error(msg, err, ctx) : err ? console.error(msg, err) : console.error(msg),
  setLevel: () => {},
  getLevel: () => 'info' as import('../logging/types.js').LogLevel,
};

/** Parameters for applyLogRecords */
interface ApplyLogRecordsParams {
  doc: Y.Doc;
  vectorClock: VectorClock;
  logsDir: string;
  fs: FileSystemAdapter;
  compressionOptions: LogCompressionOptions | undefined;
  logTag: string;
  logger?: Logger;
}

/**
 * Apply log records not covered by the vector clock to the document.
 * Updates vectorClock in place.
 *
 * This is the canonical implementation — all 6 storage managers delegate here.
 * Uses maxSequence tracking (not lastSequence) to handle out-of-order records
 * from iCloud sync merging files from different instances.
 */
export async function applyLogRecords(params: ApplyLogRecordsParams): Promise<void> {
  const {
    doc,
    vectorClock,
    logsDir,
    fs,
    compressionOptions,
    logTag,
    logger: log = consoleLogger,
  } = params;
  const tStart = performance.now();
  const logFiles = await LogReader.listLogFiles(logsDir, fs);
  let totalRecords = 0;

  for (const logFile of logFiles) {
    const existingEntry = vectorClock[logFile.instanceId];

    let startOffset: number | undefined;
    let startSequence = 0;

    if (existingEntry && existingEntry.file === logFile.filename) {
      startOffset = existingEntry.offset;
      startSequence = existingEntry.sequence;
    } else if (existingEntry) {
      if (isLogFileCoveredByClock(logFile.filename, existingEntry.file)) {
        continue;
      }
      startOffset = undefined;
      startSequence = 0;
    }

    let maxSequence = startSequence;
    let lastOffset = startOffset || 0;

    try {
      const decompressOpt = compressionOptions?.decompress;
      for await (const record of LogReader.readRecords(
        logFile.path,
        fs,
        startOffset,
        decompressOpt ? { decompress: decompressOpt } : undefined
      )) {
        if (record.sequence <= startSequence) {
          continue;
        }

        Y.applyUpdate(doc, record.data);
        totalRecords++;

        if (record.sequence > maxSequence) {
          maxSequence = record.sequence;
        }
        lastOffset = record.offset + record.bytesRead;
      }
    } catch (error) {
      const errorMessage = (error as Error).message || '';
      if (errorMessage.includes('Truncated record') || errorMessage.includes('Truncated header')) {
        // Per Storage Tenets: "files may appear truncated" during iCloud sync.
        // Apply what we got and continue to the next file — don't throw.
        log.warn(
          `[${logTag}] Truncated log file ${logFile.filename} (cloud sync in progress), applied ${maxSequence - startSequence} records before truncation: ${errorMessage}`
        );
      } else {
        // Not a truncation — the record's length framing was intact but its content
        // was undecodable (e.g. gh#95: "encoded data was not valid for encoding
        // utf-8"). Swallowing this would let a caller like reloadNote() treat a
        // partial/regressed reconstruction as the full truth, silently reverting the
        // document and corrupting the vector clock. Hard-fail instead so the caller's
        // existing catch/rethrow path (e.g. ActivitySync's retry-with-backoff) kicks in
        // and the live in-memory state is left untouched.
        log.warn(`[${logTag}] Undecodable log file ${logFile.filename}`, {
          error: String(error),
        });
        throw error;
      }
    }

    if (maxSequence > startSequence) {
      vectorClock[logFile.instanceId] = {
        sequence: maxSequence,
        offset: lastOffset,
        file: logFile.filename,
      };
    }
  }
  log.info(
    `[${logTag}] applyLogRecords: ${logFiles.length} log files, ${totalRecords} records applied in ${(performance.now() - tStart).toFixed(1)}ms`
  );
}

/** Parameters for createLogWriter */
interface CreateLogWriterParams {
  logsDir: string;
  profileId: string;
  instanceId: string;
  fs: FileSystemAdapter;
  compressionOptions: LogCompressionOptions | undefined;
  logTag: string;
  logger?: Logger;
}

/**
 * Create a new LogWriter with optional compression rotation callback.
 */
export function createLogWriter(params: CreateLogWriterParams): LogWriter {
  const {
    logsDir,
    profileId,
    instanceId,
    fs,
    compressionOptions,
    logTag,
    logger: log = consoleLogger,
  } = params;
  const compress = compressionOptions?.compress;

  return new LogWriter(
    logsDir,
    profileId,
    instanceId,
    fs,
    compress
      ? {
          onRotate: async (oldFilePath) => {
            if (oldFilePath) {
              try {
                const data = await fs.readFile(oldFilePath);
                const compressed = await compress(data);
                const compressedPath = oldFilePath + '.zst';
                await fs.writeFile(compressedPath, compressed);
                await fs.deleteFile(oldFilePath);
                log.info(`[${logTag}] Compressed ${oldFilePath} -> ${compressedPath}`);
              } catch (error) {
                log.warn(`[${logTag}] Failed to compress ${oldFilePath}`, {
                  error: String(error),
                });
              }
            }
          },
        }
      : undefined
  );
}

/**
 * Initialize the sequence counter from a vector clock entry.
 * Updates the sequences map if the vector clock has a higher sequence for our instance.
 */
export function initializeSequence(
  instanceId: string,
  seqKey: string,
  vectorClock: VectorClock,
  sequences: Map<string, number>
): void {
  const ourEntry = vectorClock[instanceId];
  if (ourEntry) {
    const currentSeq = sequences.get(seqKey) || 0;
    if (ourEntry.sequence > currentSeq) {
      sequences.set(seqKey, ourEntry.sequence);
    }
  }
}

/**
 * Load a Y.Doc from disk (full load path: snapshot + logs).
 * Returns the doc and updated vector clock.
 */
export async function loadFromDisk(params: {
  snapshotsDir: string;
  logsDir: string;
  fs: FileSystemAdapter;
  compressionOptions: LogCompressionOptions | undefined;
  logTag: string;
  logger?: Logger;
}): Promise<{ doc: Y.Doc; vectorClock: VectorClock }> {
  const { snapshotsDir, logsDir, fs, compressionOptions, logTag, logger } = params;
  const log = logger ?? consoleLogger;
  const tStart = performance.now();
  const doc = new Y.Doc();
  const vectorClock: VectorClock = {};

  const decompressOpt = compressionOptions?.decompress;
  const snapshotReadOpts = decompressOpt ? { decompress: decompressOpt } : undefined;
  const tSnapshotFind = performance.now();
  const bestSnapshot = await SnapshotReader.findBestSnapshot(snapshotsDir, fs, snapshotReadOpts);
  log.info(
    `[${logTag}] loadFromDisk: findBestSnapshot took ${(performance.now() - tSnapshotFind).toFixed(1)}ms, found: ${bestSnapshot ? bestSnapshot.path : 'none'}`
  );

  if (bestSnapshot) {
    const tSnapshotRead = performance.now();
    const snapshot = await SnapshotReader.readSnapshot(bestSnapshot.path, fs, snapshotReadOpts);
    log.info(
      `[${logTag}] loadFromDisk: readSnapshot took ${(performance.now() - tSnapshotRead).toFixed(1)}ms, size: ${snapshot.documentState.length} bytes`
    );

    Y.applyUpdate(doc, snapshot.documentState);

    for (const entry of snapshot.vectorClock) {
      vectorClock[entry.instanceId] = {
        sequence: entry.sequence,
        offset: entry.offset,
        file: entry.filename,
      };
    }
  }

  await applyLogRecords({
    doc,
    vectorClock,
    logsDir,
    fs,
    compressionOptions,
    logTag,
    ...(logger ? { logger } : {}),
  });

  log.info(`[${logTag}] loadFromDisk total: ${(performance.now() - tStart).toFixed(1)}ms`);
  return { doc, vectorClock };
}

/**
 * Cheap (stat-only) check that a cached vector clock is consistent with the log files.
 * Returns a description of the first disagreement, or null if the clock looks sane.
 *
 * An offset beyond the end of an uncompressed file means the cache was built from a file that
 * has since been replaced or truncated, so it can't be trusted to tell us which records still
 * need applying.
 */
async function findCachedClockProblem(
  vectorClock: VectorClock,
  logsDir: string,
  fs: FileSystemAdapter
): Promise<string | null> {
  const entries = Object.entries(vectorClock);
  if (entries.length === 0) return null;

  const logFiles = await LogReader.listLogFiles(logsDir, fs);
  const sizes = new Map(logFiles.map((f) => [f.filename, f.size]));

  for (const [instanceId, entry] of entries) {
    const size = sizes.get(entry.file);
    // A missing file is legitimate (an older file that was since removed or rewritten
    // under another name); newer files are still picked up by timestamp order.
    if (size === undefined) continue;
    // Offsets into compressed files are positions in the decompressed stream.
    if (!entry.file.endsWith('.zst') && entry.offset > size) {
      return `instance ${instanceId}: offset ${entry.offset} beyond end of ${entry.file} (${size} bytes)`;
    }
  }
  return null;
}

/**
 * Load a Y.Doc from DB cache, then apply any new log records.
 * Returns null if no cached state is provided.
 */
export async function loadFromCache(params: {
  cachedDocumentState: Uint8Array;
  cachedVectorClockJson: string;
  logsDir: string;
  /**
   * When provided, the cached vector clock is validated against the log files and a
   * disagreement falls back to a full disk load (`loadFromDisk`) instead of trusting the cache.
   */
  snapshotsDir?: string;
  fs: FileSystemAdapter;
  compressionOptions: LogCompressionOptions | undefined;
  logTag: string;
  logger?: Logger;
}): Promise<{ doc: Y.Doc; vectorClock: VectorClock }> {
  const {
    cachedDocumentState,
    cachedVectorClockJson,
    logsDir,
    snapshotsDir,
    fs,
    compressionOptions,
    logTag,
    logger: log = consoleLogger,
  } = params;
  const tStart = performance.now();
  const doc = new Y.Doc();
  let vectorClock: VectorClock;
  try {
    vectorClock = JSON.parse(cachedVectorClockJson) as VectorClock;
  } catch {
    log.warn(`[${logTag}] Failed to parse cached vector clock, starting fresh`);
    vectorClock = {};
  }

  if (snapshotsDir !== undefined) {
    const problem = await findCachedClockProblem(vectorClock, logsDir, fs);
    if (problem) {
      log.warn(
        `[${logTag}] Cached vector clock disagrees with log files (${problem}), doing a full disk load`
      );
      return loadFromDisk({
        snapshotsDir,
        logsDir,
        fs,
        compressionOptions,
        logTag,
        logger: log,
      });
    }
  }

  const tApplyCache = performance.now();
  Y.applyUpdate(doc, cachedDocumentState);
  log.info(
    `[${logTag}] loadFromCache: Y.applyUpdate(cached) took ${(performance.now() - tApplyCache).toFixed(1)}ms, size: ${cachedDocumentState.length} bytes`
  );

  await applyLogRecords({
    doc,
    vectorClock,
    logsDir,
    fs,
    compressionOptions,
    logTag,
    logger: log,
  });

  log.info(`[${logTag}] loadFromCache total: ${(performance.now() - tStart).toFixed(1)}ms`);
  return { doc, vectorClock };
}

/**
 * Save an update to a log file, with write queue serialization.
 * The queue ensures records are written in sequence order for concurrent writes.
 */
export async function saveUpdateQueued(params: {
  queueKey: string;
  seqKey: string;
  writer: LogWriter;
  update: Uint8Array;
  sequences: Map<string, number>;
  writeQueues: Map<string, Promise<SaveUpdateResult>>;
}): Promise<SaveUpdateResult> {
  const { queueKey, seqKey, writer, update, sequences, writeQueues } = params;

  // Note: previously called assertNotFullStateSnapshot here to reject
  // updates with state from multiple Yjs clients. That guard fired on
  // legitimate multi-client incremental updates produced when the
  // baseline state vector did not cover every client currently in the
  // doc. Yjs handles multi-client incremental updates correctly; the
  // original concern is enforced at call sites that own the baseline
  // (e.g., the editor's performAutoSave guards on a non-null baseline).

  const previousWrite = writeQueues.get(queueKey) ?? Promise.resolve({} as SaveUpdateResult);

  const writePromise = previousWrite.then(async () => {
    const sequence = (sequences.get(seqKey) || 0) + 1;
    sequences.set(seqKey, sequence);

    const timestamp = Date.now();
    const result = await writer.appendRecord(timestamp, sequence, update);

    return {
      sequence,
      offset: result.offset,
      file: result.file,
    };
  });

  writeQueues.set(queueKey, writePromise);

  void writePromise.finally(() => {
    if (writeQueues.get(queueKey) === writePromise) {
      writeQueues.delete(queueKey);
    }
  });

  return writePromise;
}

/**
 * Save an update to a log file, without write queue (direct write).
 */
export async function saveUpdateDirect(params: {
  seqKey: string;
  writer: LogWriter;
  update: Uint8Array;
  sequences: Map<string, number>;
}): Promise<SaveUpdateResult> {
  const { seqKey, writer, update, sequences } = params;

  // See note above on saveUpdateQueued — the assertion was removed because
  // it rejected legitimate multi-client incremental updates.

  const sequence = (sequences.get(seqKey) || 0) + 1;
  sequences.set(seqKey, sequence);

  const timestamp = Date.now();
  const result = await writer.appendRecord(timestamp, sequence, update);

  return {
    sequence,
    offset: result.offset,
    file: result.file,
  };
}

/**
 * Finalize all log writers (write termination sentinels).
 */
export async function finalizeWriters(logWriters: Map<string, LogWriter>): Promise<void> {
  const writers = Array.from(logWriters.values());
  await Promise.all(writers.map((w) => w.finalize()));
  logWriters.clear();
}
