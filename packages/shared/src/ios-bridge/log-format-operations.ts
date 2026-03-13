/**
 * iOS Bridge Log Format Operations
 *
 * Functions for creating CRDT log files and records in the binary format
 * specified by ADR/storage/format-design.md. These are called from Swift
 * (CRDTManager+FileIO.swift, CRDTManager+Notes.swift, CRDTManager+Tasks.swift,
 * CRDTManager+Snapshots.swift) to produce binary data for writing to disk.
 */

import { createLogFile, writeLogRecord } from '../storage/binary-format.js';
import { assertNotFullStateSnapshot } from '../storage/snapshot-detection.js';
import { base64ToUint8Array, uint8ArrayToBase64 } from './utils.js';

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
 * @returns Base64-encoded complete log file, or empty string on error
 */
export function createLogFileFromUpdate(
  updateBase64: string,
  timestamp: number,
  sequence: number
): string {
  try {
    const updateData = base64ToUint8Array(updateBase64);
    assertNotFullStateSnapshot(updateData);
    const logFile = createLogFile([{ timestamp, sequence, data: updateData }]);
    return uint8ArrayToBase64(logFile);
  } catch (e) {
    console.error('[ios-bridge] createLogFileFromUpdate error:', e);
    return '';
  }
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
 * @returns Base64-encoded log record, or empty string on error
 */
export function createLogRecordFromUpdate(
  updateBase64: string,
  timestamp: number,
  sequence: number
): string {
  try {
    const updateData = base64ToUint8Array(updateBase64);
    assertNotFullStateSnapshot(updateData);
    const record = writeLogRecord(timestamp, sequence, updateData);
    return uint8ArrayToBase64(record);
  } catch (e) {
    console.error('[ios-bridge] createLogRecordFromUpdate error:', e);
    return '';
  }
}
