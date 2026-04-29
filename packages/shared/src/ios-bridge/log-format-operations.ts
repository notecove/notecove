/**
 * iOS Bridge Log Format Operations
 *
 * Functions for creating CRDT log files and records in the binary format
 * specified by ADR/storage/format-design.md. These are called from Swift
 * (CRDTManager+FileIO.swift, CRDTManager+Notes.swift, CRDTManager+Tasks.swift,
 * CRDTManager+Snapshots.swift) to produce binary data for writing to disk.
 */

import { createLogFile, writeLogRecord } from '../storage/binary-format.js';
import { base64ToUint8Array, uint8ArrayToBase64 } from './utils.js';

// NOTE: previously these functions called assertNotFullStateSnapshot to reject
// updates with state from multiple Yjs clients. That guard fired on legitimate
// multi-client incremental updates (e.g., when an iOS edit is encoded against
// an originalStateVector that does not cover every client currently in the
// in-memory ydoc — common when sync brings in updates from multiple peers
// between load and the next auto-save). The original concern (full-state
// snapshots produced when originalStateVector was null) is enforced at the
// performAutoSave call site, which now early-returns when originalStateVector
// is unset. Yjs handles multi-client incremental updates correctly.

/**
 * Create a complete log file containing a single record.
 *
 * Returns base64-encoded binary data with:
 * - NCLG header (5 bytes: magic + version)
 * - Single record: [varint-length][8-byte-BE-timestamp][varint-seq][update-data]
 *
 * @param updateBase64 - Yjs update data as base64 string
 * @param timestamp - Unix milliseconds when change was made
 * @param sequence - Per-instance sequence number
 * @returns Base64-encoded complete log file
 */
export function createLogFileFromUpdate(
  updateBase64: string,
  timestamp: number,
  sequence: number
): string {
  const updateData = base64ToUint8Array(updateBase64);
  const logFile = createLogFile([{ timestamp, sequence, data: updateData }]);
  return uint8ArrayToBase64(logFile);
}

/**
 * Create a single log record (without header) for appending to an existing log file.
 *
 * Returns base64-encoded binary data with:
 * - Single record: [varint-length][8-byte-BE-timestamp][varint-seq][update-data]
 *
 * @param updateBase64 - Yjs update data as base64 string
 * @param timestamp - Unix milliseconds when change was made
 * @param sequence - Per-instance sequence number
 * @returns Base64-encoded log record
 */
export function createLogRecordFromUpdate(
  updateBase64: string,
  timestamp: number,
  sequence: number
): string {
  const updateData = base64ToUint8Array(updateBase64);
  const record = writeLogRecord(timestamp, sequence, updateData);
  return uint8ArrayToBase64(record);
}
