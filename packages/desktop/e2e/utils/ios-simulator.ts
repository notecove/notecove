/**
 * iOS Simulator Utilities for Cross-Platform E2E Tests
 *
 * Provides functions to simulate iOS writing files in the format iOS would use.
 * This allows testing desktop's ability to process iOS-originated sync data
 * without actually running the iOS app.
 */

import { mkdir, writeFile, appendFile, rm, readFile } from 'fs/promises';
import { join } from 'path';
import { existsSync } from 'fs';
import * as Y from 'yjs';

/**
 * iOS-format profile/instance IDs (Base32-style like iOS generates)
 */
export const IOS_PROFILE_ID = 'ios-test-profile-e2e';
export const IOS_INSTANCE_ID = 'ios-test-instance-e2e';

/**
 * Get the sharded path for a task ID (matches iOS sharding logic)
 * Format: tasks/{first}/{second}/{taskId}/
 */
export function getShardedTaskPath(sdPath: string, taskId: string): string {
  const first = taskId.charAt(0).toLowerCase();
  const second = taskId.charAt(1).toLowerCase();
  return join(sdPath, 'tasks', first, second, taskId);
}

/**
 * Get the sharded path for a note ID
 * Format: notes/{first}/{second}/{noteId}/
 */
export function getShardedNotePath(sdPath: string, noteId: string): string {
  const first = noteId.charAt(0).toLowerCase();
  const second = noteId.charAt(1).toLowerCase();
  return join(sdPath, 'notes', first, second, noteId);
}

/**
 * Write an activity log entry in iOS format
 * Format: itemType|itemId|sequenceNumber
 */
export async function writeActivityLogEntry(
  sdPath: string,
  itemType: 'note' | 'task' | 'folder' | 'project',
  itemId: string,
  sequenceNumber: number
): Promise<void> {
  const activityDir = join(sdPath, 'activity');
  await mkdir(activityDir, { recursive: true });

  const timestamp = Date.now();
  const filename = `${IOS_PROFILE_ID}.${IOS_INSTANCE_ID}.${timestamp}.log`;
  const filePath = join(activityDir, filename);

  const line = `${itemType}|${itemId}|${sequenceNumber}\n`;

  // Check if we already have a log file for this profile/instance
  const existingFiles = existsSync(activityDir)
    ? (await import('fs/promises')).readdir(activityDir)
    : Promise.resolve([]);
  const files = await existingFiles;
  const matchingFile = files.find(
    (f) => f.startsWith(`${IOS_PROFILE_ID}.${IOS_INSTANCE_ID}.`) && f.endsWith('.log')
  );

  if (matchingFile) {
    // Append to existing file
    const fullPath = join(activityDir, matchingFile);
    await appendFile(fullPath, line);
    console.log(`[iOS Simulator] Appended to existing activity file: ${fullPath}`);
  } else {
    // Create new file
    await writeFile(filePath, line);
    console.log(`[iOS Simulator] Created new activity file: ${filePath}`);
  }

  // Small delay to ensure file system events propagate to watchers
  await new Promise((resolve) => setTimeout(resolve, 100));

  console.log(`[iOS Simulator] Wrote activity: ${itemType}|${itemId}|${sequenceNumber}`);
}

/**
 * Write a deletion log entry in iOS format
 * Format: itemType|itemId|timestamp|vectorClockJson
 */
export async function writeDeletionLogEntry(
  sdPath: string,
  itemType: 'note' | 'task' | 'folder' | 'project',
  itemId: string,
  vectorClock: Record<string, number>
): Promise<void> {
  const deletedDir = join(sdPath, 'deleted');
  await mkdir(deletedDir, { recursive: true });

  const filename = `${IOS_PROFILE_ID}.${IOS_INSTANCE_ID}.log`;
  const filePath = join(deletedDir, filename);

  const timestamp = Date.now();
  const vcJson = JSON.stringify(vectorClock);
  const line = `${itemType}|${itemId}|${timestamp}|${vcJson}\n`;

  if (existsSync(filePath)) {
    await appendFile(filePath, line);
  } else {
    await writeFile(filePath, line);
  }

  console.log(`[iOS Simulator] Wrote deletion: ${itemType}|${itemId}`);
}

/**
 * Create a CRDT log file in iOS format for a task
 * This creates a .crdtlog file with the proper binary format
 */
export async function writeTaskCRDTLog(
  sdPath: string,
  taskId: string,
  doc: Y.Doc,
  sequenceNumber: number
): Promise<void> {
  const taskPath = getShardedTaskPath(sdPath, taskId);
  const logsDir = join(taskPath, 'logs');
  await mkdir(logsDir, { recursive: true });

  const timestamp = Date.now();
  const filename = `${IOS_PROFILE_ID}.${IOS_INSTANCE_ID}.${timestamp}.crdtlog`;
  const filePath = join(logsDir, filename);

  // Encode the Yjs update
  const update = Y.encodeStateAsUpdate(doc);

  // Create the CRDT log format:
  // Magic: NCLG (4 bytes)
  // Version: 0x01 (1 byte)
  // Records: each record is [varint length][8-byte timestamp BE][varint sequence][update bytes]
  const magic = Buffer.from('NCLG');
  const version = Buffer.from([0x01]);

  // For simplicity, write a single record with the full state
  const timestampBuf = Buffer.alloc(8);
  timestampBuf.writeBigInt64BE(BigInt(timestamp));

  // Varint encoding for sequence number
  const seqVarint = encodeVarint(sequenceNumber);

  // Record payload = timestamp (8 bytes) + seqVarint + update data
  // Note: NO length prefix for update data - its length is implicit from payload length
  const recordPayload = Buffer.concat([timestampBuf, seqVarint, Buffer.from(update)]);
  const recordLenVarint = encodeVarint(recordPayload.length);

  const fileContent = Buffer.concat([magic, version, recordLenVarint, recordPayload]);

  await writeFile(filePath, fileContent);
  console.log(
    `[iOS Simulator] Wrote CRDT log for task ${taskId}: ${filename} (${fileContent.length} bytes)`
  );
}

/**
 * Create a task CRDT document with metadata
 */
export function createTaskDoc(
  taskId: string,
  options: {
    title: string;
    sdId: string;
    projectId: string;
    stateId?: string;
    folderId?: string | null;
    deleted?: boolean;
    priority?: number;
    typeId?: string | null;
  }
): Y.Doc {
  const doc = new Y.Doc();

  // Set metadata in the Yjs doc (matches NoteDoc structure)
  const metadata = doc.getMap('metadata');
  metadata.set('id', taskId);
  metadata.set('sdId', options.sdId);
  metadata.set('title', options.title);
  metadata.set('isTask', true);
  metadata.set('projectId', options.projectId);
  metadata.set('stateId', options.stateId ?? 'todo');
  metadata.set('folderId', options.folderId ?? null);
  metadata.set('deleted', options.deleted ?? false);
  metadata.set('pinned', false);
  metadata.set('created', Date.now());
  metadata.set('modified', Date.now());

  if (options.priority !== undefined) {
    metadata.set('priority', options.priority);
  }
  if (options.typeId !== undefined) {
    metadata.set('typeId', options.typeId);
  }

  // Create content with at least an empty paragraph
  // (ActivitySync requires content.length > 0 to consider the task complete)
  const content = doc.getXmlFragment('content');
  const emptyParagraph = new Y.XmlElement('paragraph');
  content.insert(0, [emptyParagraph]);

  return doc;
}

/**
 * Update the deleted flag in a task's CRDT document
 */
export function markTaskDeleted(doc: Y.Doc, deleted: boolean): void {
  const metadata = doc.getMap('metadata');
  metadata.set('deleted', deleted);
  metadata.set('modified', Date.now());
}

/**
 * Remove a task's files from the SD (simulating iOS permanent delete)
 */
export async function removeTaskFiles(sdPath: string, taskId: string): Promise<void> {
  const taskPath = getShardedTaskPath(sdPath, taskId);
  if (existsSync(taskPath)) {
    await rm(taskPath, { recursive: true, force: true });
    console.log(`[iOS Simulator] Removed task directory: ${taskPath}`);
  }
}

/**
 * Simulate iOS creating a task (writes CRDT files + activity log)
 */
export async function simulateIOSCreateTask(
  sdPath: string,
  taskId: string,
  options: {
    title: string;
    sdId: string;
    projectId: string;
    stateId?: string;
    folderId?: string | null;
  }
): Promise<Y.Doc> {
  const doc = createTaskDoc(taskId, options);

  // Write CRDT log
  await writeTaskCRDTLog(sdPath, taskId, doc, 1);

  // Write activity log
  await writeActivityLogEntry(sdPath, 'task', taskId, 1);

  return doc;
}

/**
 * Simulate iOS soft-deleting a task (updates CRDT + writes activity log)
 */
export async function simulateIOSSoftDeleteTask(
  sdPath: string,
  taskId: string,
  doc: Y.Doc,
  sequenceNumber: number
): Promise<void> {
  // Update the CRDT document
  markTaskDeleted(doc, true);

  // Write updated CRDT log
  await writeTaskCRDTLog(sdPath, taskId, doc, sequenceNumber);

  // Write activity log
  await writeActivityLogEntry(sdPath, 'task', taskId, sequenceNumber);

  console.log(`[iOS Simulator] Soft-deleted task ${taskId} (seq=${sequenceNumber})`);
}

/**
 * Simulate iOS permanently deleting a task (removes files + writes deletion log)
 */
export async function simulateIOSPermanentDeleteTask(
  sdPath: string,
  taskId: string,
  vectorClock: Record<string, number>
): Promise<void> {
  // Write deletion log entry BEFORE removing files (matches iOS behavior)
  await writeDeletionLogEntry(sdPath, 'task', taskId, vectorClock);

  // Remove task files
  await removeTaskFiles(sdPath, taskId);

  console.log(`[iOS Simulator] Permanently deleted task ${taskId}`);
}

/**
 * Get the vector clock from a task's CRDT logs
 * Returns a simplified version (instance -> max sequence)
 */
export async function getTaskVectorClock(
  sdPath: string,
  taskId: string
): Promise<Record<string, number>> {
  const taskPath = getShardedTaskPath(sdPath, taskId);
  const logsDir = join(taskPath, 'logs');

  const vectorClock: Record<string, number> = {};

  try {
    const files = await (await import('fs/promises')).readdir(logsDir);
    for (const file of files) {
      if (file.endsWith('.crdtlog')) {
        // Parse filename: {profileId}.{instanceId}.{timestamp}.crdtlog
        const parts = file.replace('.crdtlog', '').split('.');
        if (parts.length >= 3) {
          const instanceId = parts[1];
          // For simplicity, count each log file as 1 sequence
          vectorClock[instanceId!] = (vectorClock[instanceId!] || 0) + 1;
        }
      }
    }
  } catch {
    // Directory might not exist
  }

  return vectorClock;
}

/**
 * Load existing CRDT logs for a task and return a Yjs doc with merged state
 * This allows iOS simulator to modify an existing task's state
 */
export async function loadExistingTaskDoc(sdPath: string, taskId: string): Promise<Y.Doc> {
  const taskPath = getShardedTaskPath(sdPath, taskId);
  const logsDir = join(taskPath, 'logs');
  const doc = new Y.Doc();

  try {
    const files = await (await import('fs/promises')).readdir(logsDir);
    for (const file of files) {
      if (file.endsWith('.crdtlog')) {
        const filePath = join(logsDir, file);
        const data = await readFile(filePath);

        // Parse CRDT log file format
        // Magic: NCLG (4 bytes)
        // Version: 0x01 (1 byte)
        // Records: [varint length][8-byte timestamp BE][varint sequence][update bytes]
        let offset = 0;

        // Skip magic (4 bytes) and version (1 byte)
        offset += 5;

        // Read records
        while (offset < data.length) {
          // Read record length (varint)
          const { value: recordLength, bytesRead: lenBytes } = decodeVarint(data, offset);
          offset += lenBytes;

          if (offset + recordLength > data.length) break;

          // Skip timestamp (8 bytes)
          offset += 8;

          // Skip sequence (varint)
          const { bytesRead: seqBytes } = decodeVarint(data, offset);
          offset += seqBytes;

          // Read update bytes (rest of record)
          const updateLength = recordLength - 8 - seqBytes;
          const updateData = data.subarray(offset, offset + updateLength);
          offset += updateLength;

          // Apply update to doc
          try {
            Y.applyUpdate(doc, updateData);
          } catch {
            // Skip invalid updates
          }
        }
      }
    }
  } catch {
    // Directory might not exist
  }

  console.log(`[iOS Simulator] Loaded existing CRDT state for task ${taskId}`);
  return doc;
}

// Helper: Decode a varint
function decodeVarint(buffer: Buffer, offset: number): { value: number; bytesRead: number } {
  let value = 0;
  let shift = 0;
  let bytesRead = 0;

  while (offset + bytesRead < buffer.length) {
    const byte = buffer[offset + bytesRead]!;
    bytesRead++;
    value |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) break;
    shift += 7;
  }

  return { value, bytesRead };
}

// Helper: Encode a number as a varint
function encodeVarint(value: number): Buffer {
  const bytes: number[] = [];
  while (value > 0x7f) {
    bytes.push((value & 0x7f) | 0x80);
    value >>>= 7;
  }
  bytes.push(value);
  return Buffer.from(bytes);
}
