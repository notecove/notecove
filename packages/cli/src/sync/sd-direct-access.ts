/**
 * Direct, file-level SD read/write functions used by `notecove sync-agent` and the
 * `--local` transport. Operates purely on the SD file tree — no app process involved.
 *
 * Two deliberately separate access paths (ADR-mandated — see C2's task body):
 *
 *  - The LOGICAL path (`readLogicalFile`, `scanLogFileTolerant`, `listActivityLogFiles`)
 *    goes through a decrypting `FileSystemAdapter` (plain passthrough for an
 *    unencrypted SD, `EncryptingFileSystemAdapter` for an encrypted one). It exists only
 *    to discover what changed and to classify a torn tail — its output informs what to
 *    send, but it is never itself sent as wire payload.
 *  - The PHYSICAL path (`readPhysicalFile`, `writePhysicalFile`) does plain `fs` calls
 *    at physical byte offsets. It is used for everything that becomes wire payload or a
 *    receiver-side write, preserving an encrypted file's NCE1 header/salt/nonce/tag
 *    byte-for-byte — a decrypt-then-re-encrypt round trip is never acceptable here.
 *
 * `assertPhysical` mechanically enforces that the physical functions are never handed an
 * `EncryptingFileSystemAdapter`, so that mistake fails loudly instead of silently
 * re-encrypting bytes with a fresh nonce/salt.
 */

import type { FileSystemAdapter } from '@notecove/shared';
import {
  LogReader,
  parseActivityFilename,
  parseActivityLine,
  type ParsedActivityFilename,
  type ParsedActivityLine,
} from '@notecove/shared';
import { EncryptingFileSystemAdapter } from '@notecove/shared/crypto/encrypting-fs-adapter';

export class PhysicalAccessViolationError extends Error {
  constructor(path: string) {
    super(`Physical/raw SD access must not go through EncryptingFileSystemAdapter: ${path}`);
  }
}

function assertPhysical(fs: FileSystemAdapter, path: string): void {
  if (fs instanceof EncryptingFileSystemAdapter) {
    throw new PhysicalAccessViolationError(path);
  }
}

/** Raw byte read for a physical/raw `FileSystemAdapter`. Never accepts a decrypting one. */
export async function readPhysicalFile(fs: FileSystemAdapter, path: string): Promise<Uint8Array> {
  assertPhysical(fs, path);
  return fs.readFile(path);
}

/** Raw byte write for a physical/raw `FileSystemAdapter`. Never accepts a decrypting one. */
export async function writePhysicalFile(
  fs: FileSystemAdapter,
  path: string,
  data: Uint8Array
): Promise<void> {
  assertPhysical(fs, path);
  await fs.writeFile(path, data);
}

/**
 * Decrypting read for discovery/classification only. `logicalFs` is a plain passthrough
 * for an unencrypted SD or an `EncryptingFileSystemAdapter` for an encrypted one; its
 * `readFile`/`readFileRange` already tolerate a torn NCE1 tail transparently.
 */
export async function readLogicalFile(
  logicalFs: FileSystemAdapter,
  path: string
): Promise<Uint8Array> {
  return logicalFs.readFile(path);
}

export interface LogFileScanRecord {
  sequence: number;
  timestamp: number;
  data: Uint8Array;
  offset: number;
  bytesRead: number;
}

export interface LogFileScanResult {
  records: LogFileScanRecord[];
  /** True if the file ends with an incomplete/unparseable record that was tolerated. */
  torn: boolean;
  /** Byte offset just past the last complete record read. */
  lastOffset: number;
}

const TOLERATED_TRUNCATION_MESSAGES = ['Truncated record', 'Truncated header'];

function isToleratedTruncation(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return TOLERATED_TRUNCATION_MESSAGES.some((prefix) => message.includes(prefix));
}

/**
 * Scan a plaintext `.crdtlog` file via `LogReader.readRecords`'s async generator,
 * tolerating a torn tail without losing records already read before the truncation —
 * mirrors the pattern in `crdt-storage-engine.ts`'s `for await` + try/catch loop rather
 * than the whole-buffer `parseLogFile()`, which throws and discards everything parsed
 * so far on truncation.
 *
 * `logicalFs` must be the decrypting/logical adapter: for an encrypted SD the on-disk
 * bytes are opaque NCE1 frames, and CRDT record framing can only be read after
 * decryption.
 */
export async function scanLogFileTolerant(
  logicalFs: FileSystemAdapter,
  path: string,
  startOffset?: number
): Promise<LogFileScanResult> {
  const records: LogFileScanRecord[] = [];
  let lastOffset = startOffset ?? 0;
  try {
    for await (const record of LogReader.readRecords(path, logicalFs, startOffset)) {
      records.push({
        sequence: record.sequence,
        timestamp: record.timestamp,
        data: record.data,
        offset: record.offset,
        bytesRead: record.bytesRead,
      });
      lastOffset = record.offset + record.bytesRead;
    }
    return { records, torn: false, lastOffset };
  } catch (err) {
    if (isToleratedTruncation(err)) {
      return { records, torn: true, lastOffset };
    }
    throw err;
  }
}

export interface ActivityLogFileRef extends ParsedActivityFilename {
  path: string;
}

/**
 * List activity log files under an SD's `activity/` directory, parsed and sorted
 * oldest-first by their filename timestamp (files without one sort first).
 */
export async function listActivityLogFiles(
  logicalFs: FileSystemAdapter,
  activityDir: string
): Promise<ActivityLogFileRef[]> {
  const names = await logicalFs.listFiles(activityDir);
  const parsed: ActivityLogFileRef[] = [];
  for (const name of names) {
    const info = parseActivityFilename(name);
    if (!info) continue;
    parsed.push({ ...info, path: logicalFs.joinPath(activityDir, name) });
  }
  parsed.sort(
    (a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0) || a.filename.localeCompare(b.filename)
  );
  return parsed;
}

/**
 * Decrypt (if needed) and parse an activity log file's content into its individual
 * entries. Activity logs are NCE1-encrypted on an encrypted SD like everything else, not
 * plaintext-allowlisted, so discovering *what changed* (not just which files exist, as
 * `listActivityLogFiles` does) requires going through the logical/decrypting path.
 *
 * A malformed trailing line — e.g. a partial line left by a torn write — simply fails to
 * parse and is dropped by `parseActivityLine`, the same tolerance its other callers
 * (`ActivitySync`) already rely on; there is no separate torn-tail handling needed here.
 */
export async function readActivityLogEntries(
  logicalFs: FileSystemAdapter,
  path: string
): Promise<ParsedActivityLine[]> {
  const bytes = await readLogicalFile(logicalFs, path);
  const text = new TextDecoder().decode(bytes);
  const entries: ParsedActivityLine[] = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    const parsed = parseActivityLine(line);
    if (parsed) entries.push(parsed);
  }
  return entries;
}

export interface SequenceCheckResult {
  /** Whether a record with `sequence >= expectedSequence` was found. */
  reached: boolean;
  /** Highest sequence number seen across all records read (0 if none). */
  highestSequence: number;
  /** Whether the scan hit a tolerated torn tail (binary-truncation-level signal only). */
  torn: boolean;
}

/**
 * Implements the "sequence-verified-consumption" invariant from
 * ADR/storage/activity-log-consumption.md: a CRDT log file's mere *existence* is not
 * sufficient to consider an activity-log-advertised change "done", because log files are
 * append-only and a stale-but-existing file passes an existence check. The correct check
 * is whether the expected sequence number has actually been scanned out of the file's
 * records — `torn` is a secondary signal (binary truncation), not the primary one:
 * a file can be untorn yet still lag behind `expectedSequence` (sync hasn't caught up
 * yet), and callers must retry in both cases until `reached` is true.
 */
export async function verifySequenceReached(
  logicalFs: FileSystemAdapter,
  path: string,
  expectedSequence: number
): Promise<SequenceCheckResult> {
  const { records, torn } = await scanLogFileTolerant(logicalFs, path);
  let highestSequence = 0;
  for (const record of records) {
    if (record.sequence > highestSequence) highestSequence = record.sequence;
  }
  return { reached: highestSequence >= expectedSequence, highestSequence, torn };
}
