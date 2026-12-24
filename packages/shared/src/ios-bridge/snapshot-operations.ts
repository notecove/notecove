/**
 * iOS Bridge Snapshot Operations
 *
 * Filesystem snapshot operations for cross-device sync via iCloud/Google Drive.
 */

import * as Y from 'yjs';
import {
  createSnapshotFile,
  parseSnapshotFile,
  type BinaryVectorClockEntry,
} from '../storage/binary-format.js';
import {
  selectSnapshotsForRetention as sharedSelectSnapshotsForRetention,
  type SnapshotFileInfo,
  type SnapshotRetentionPolicy,
} from '../storage/snapshot-cleanup.js';
import type { VectorClock } from './types.js';
import { base64ToUint8Array, uint8ArrayToBase64 } from './utils.js';
import { parseLogFilenameHelper } from './file-utils.js';
import { openNotes, noteVectorClocks } from './state.js';

/**
 * Create a snapshot binary for writing to the filesystem.
 * The note must be open. Returns filename and base64-encoded binary data.
 *
 * @param noteId - The note ID (must be open)
 * @param profileId - The profile ID for the filename
 * @param instanceId - The instance ID for the filename
 * @returns { filename, data } or null if note is not open
 */
export function createSnapshotForFilesystem(
  noteId: string,
  profileId: string,
  instanceId: string
): { filename: string; data: string } | null {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    console.log(`[ios-bridge] createSnapshotForFilesystem: note ${noteId} not open`);
    return null;
  }

  // Get the document state as Uint8Array
  const documentState = Y.encodeStateAsUpdate(noteDoc.doc);

  // Get the vector clock for this note
  const vectorClock = noteVectorClocks.get(noteId) || {};

  // Convert our VectorClock format to BinaryVectorClockEntry[]
  const vectorClockEntries: BinaryVectorClockEntry[] = Object.entries(vectorClock).map(
    ([instId, entry]) => ({
      instanceId: instId,
      sequence: entry.sequence,
      offset: entry.offset,
      filename: entry.file,
    })
  );

  // Create the snapshot binary (marked as complete)
  const snapshotBinary = createSnapshotFile(vectorClockEntries, documentState, true);

  // Generate filename: {profileId}.{instanceId}.{timestamp}.snapshot.zst
  // Swift SnapshotManager compresses this data with zstd before writing to disk
  const timestamp = Date.now();
  const filename = `${profileId}.${instanceId}.${timestamp}.snapshot.zst`;

  // Convert to base64
  const data = uint8ArrayToBase64(snapshotBinary);

  console.log(
    `[ios-bridge] createSnapshotForFilesystem: created snapshot for ${noteId}, ` +
      `size=${snapshotBinary.length} bytes, vectorClock entries=${vectorClockEntries.length}`
  );

  return { filename, data };
}

/**
 * Parse a snapshot binary from the filesystem.
 * Returns the vector clock as JSON and document state as base64.
 *
 * @param base64Data - Base64-encoded snapshot binary
 * @returns { vectorClock, documentState, complete } or null if invalid
 */
export function parseSnapshotFromFilesystem(
  base64Data: string
): { vectorClock: string; documentState: string; complete: boolean } | null {
  try {
    const data = base64ToUint8Array(base64Data);
    const parsed = parseSnapshotFile(data);

    // Convert BinaryVectorClockEntry[] to our VectorClock format
    const vectorClock: VectorClock = {};
    for (const entry of parsed.vectorClock) {
      vectorClock[entry.instanceId] = {
        sequence: entry.sequence,
        offset: entry.offset,
        file: entry.filename,
      };
    }

    return {
      vectorClock: JSON.stringify(vectorClock),
      documentState: uint8ArrayToBase64(parsed.documentState),
      complete: parsed.complete,
    };
  } catch (error) {
    console.log(`[ios-bridge] parseSnapshotFromFilesystem: failed to parse: ${String(error)}`);
    return null;
  }
}

/**
 * Parse snapshot filenames and return metadata.
 * Filters out non-snapshot files and parses valid ones.
 *
 * @param files - Array of filenames to parse
 * @returns Array of parsed snapshot metadata
 */
export function listSnapshotFiles(files: string[]): Array<{
  filename: string;
  profileId: string | null;
  instanceId: string;
  timestamp: number;
}> {
  const results: Array<{
    filename: string;
    profileId: string | null;
    instanceId: string;
    timestamp: number;
  }> = [];

  for (const filename of files) {
    // Try new format: {profileId}.{instanceId}.{timestamp}.snapshot.zst
    if (filename.endsWith('.snapshot.zst')) {
      const match = filename.match(/^(.+)\.(.+)\.(\d+)\.snapshot\.zst$/);
      if (match && match[1] && match[2] && match[3]) {
        results.push({
          filename,
          profileId: match[1],
          instanceId: match[2],
          timestamp: parseInt(match[3], 10),
        });
        continue;
      }
    }

    // Try old format: {instanceId}_{timestamp}.snapshot
    if (filename.endsWith('.snapshot')) {
      const match = filename.match(/^(.+)_(\d+)\.snapshot$/);
      if (match && match[1] && match[2]) {
        results.push({
          filename,
          profileId: null,
          instanceId: match[1],
          timestamp: parseInt(match[2], 10),
        });
      }
    }
  }

  // Sort by timestamp descending (newest first)
  results.sort((a, b) => b.timestamp - a.timestamp);
  return results;
}

/**
 * Generate a snapshot filename with the correct format.
 *
 * @param profileId - The profile ID
 * @param instanceId - The instance ID
 * @param timestamp - The timestamp in milliseconds
 * @returns Formatted filename
 */
export function generateSnapshotFilename(
  profileId: string,
  instanceId: string,
  timestamp: number
): string {
  return `${profileId}.${instanceId}.${timestamp}.snapshot.zst`;
}

/**
 * Select which snapshots to retain based on deterministic exponential decay algorithm.
 * Returns filenames to KEEP (iOS handles deletion of non-retained files).
 *
 * Retention policy:
 * - Most recent snapshot from each (profileId, instanceId) pair
 * - One snapshot per week for past N weeks (default 4)
 * - One snapshot per month for past N months (default 12)
 * - One snapshot per year for older snapshots
 *
 * @param files - Array of snapshot filenames
 * @param nowMs - Current timestamp in milliseconds
 * @param policy - Optional custom retention policy
 * @returns Array of filenames to KEEP
 */
export function selectSnapshotsForRetention(
  files: string[],
  nowMs: number,
  policy?: { weeklyForWeeks: number; monthlyForMonths: number }
): string[] {
  // Parse filenames into SnapshotFileInfo objects
  const snapshots: SnapshotFileInfo[] = [];

  for (const filename of files) {
    // Try new format: {profileId}.{instanceId}.{timestamp}.snapshot.zst
    if (filename.endsWith('.snapshot.zst')) {
      const match = filename.match(/^(.+)\.(.+)\.(\d+)\.snapshot\.zst$/);
      if (match && match[1] && match[2] && match[3]) {
        snapshots.push({
          filename,
          path: filename, // Not used for selection, just required by interface
          profileId: match[1],
          instanceId: match[2],
          timestamp: parseInt(match[3], 10),
          size: 0, // Not used for selection
        });
        continue;
      }
    }

    // Try old format: {instanceId}_{timestamp}.snapshot
    if (filename.endsWith('.snapshot')) {
      const match = filename.match(/^(.+)_(\d+)\.snapshot$/);
      if (match && match[1] && match[2]) {
        snapshots.push({
          filename,
          path: filename,
          profileId: null,
          instanceId: match[1],
          timestamp: parseInt(match[2], 10),
          size: 0,
        });
      }
    }
  }

  // Use shared algorithm to determine retention
  const retentionPolicy: SnapshotRetentionPolicy | undefined = policy
    ? { weeklyForWeeks: policy.weeklyForWeeks, monthlyForMonths: policy.monthlyForMonths }
    : undefined;

  const retainedSet = sharedSelectSnapshotsForRetention(snapshots, nowMs, retentionPolicy);

  // Return array of filenames to keep
  return Array.from(retainedSet);
}

/**
 * Parse a log filename to extract components.
 * Supports both formats:
 * - New dot format: {profileId}.{instanceId}.{timestamp}.crdtlog
 * - Old underscore format: {profileId}_{instanceId}_{timestamp}.crdtlog
 *
 * @param filename - The log filename
 * @returns Parsed components or null if invalid
 */
export function parseLogFilename(
  filename: string
): { profileId: string | null; instanceId: string; timestamp: number } | null {
  return parseLogFilenameHelper(filename);
}
