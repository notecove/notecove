/**
 * iOS Simulator Utilities for Cross-Platform E2E Tests
 *
 * Provides functions to simulate iOS writing files in the format iOS would use.
 * This allows testing desktop's ability to process iOS-originated sync data
 * without actually running the iOS app.
 */

import { mkdir, writeFile, appendFile, rm, readFile, readdir } from 'fs/promises';
import { join } from 'path';
import { existsSync } from 'fs';
import * as Y from 'yjs';
import { applyLogFileToDoc, buildCRDTLogFile, encodeVarint } from './crdt-log-parser';

/**
 * iOS-format profile/instance IDs (Base32-style like iOS generates)
 */
const IOS_PROFILE_ID = 'ios-test-profile-e2e';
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
  itemType: 'note' | 'task' | 'folder' | 'project' | 'virtual-folder' | 'reference',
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
  const files = existsSync(activityDir) ? await readdir(activityDir) : [];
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
async function writeDeletionLogEntry(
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

  const update = Y.encodeStateAsUpdate(doc);
  const fileContent = buildCRDTLogFile(update, timestamp, sequenceNumber);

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
    /** Optional plain text body content (e.g. 'Fix #ios bug') */
    contentText?: string;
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
  const paragraph = new Y.XmlElement('paragraph');

  if (options.contentText) {
    // Add plain text inside the paragraph so extractTextFromFragment returns it
    const textNode = new Y.XmlText();
    textNode.insert(0, options.contentText);
    paragraph.insert(0, [textNode]);
  }

  content.insert(0, [paragraph]);

  return doc;
}

/**
 * Update the deleted flag in a task's CRDT document
 */
function markTaskDeleted(doc: Y.Doc, deleted: boolean): void {
  const metadata = doc.getMap('metadata');
  metadata.set('deleted', deleted);
  metadata.set('modified', Date.now());
}

/**
 * Remove a task's files from the SD (simulating iOS permanent delete)
 */
async function removeTaskFiles(sdPath: string, taskId: string): Promise<void> {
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
 * Add a comment thread to an existing task's Yjs doc.
 * Uses the same Y.Map('comments') structure as NoteDoc.addCommentThread().
 */
export function addCommentToTaskDoc(
  doc: Y.Doc,
  options: {
    content: string;
    authorId?: string;
    authorName?: string;
    authorHandle?: string;
  }
): string {
  const threadId = `comment-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const comments = doc.getMap('comments') as Y.Map<Y.Map<unknown>>;

  const threadMap = new Y.Map<unknown>();
  threadMap.set('noteId', doc.getMap('metadata').get('id') ?? '');
  threadMap.set('content', options.content);
  threadMap.set('authorId', options.authorId ?? IOS_PROFILE_ID);
  threadMap.set('authorName', options.authorName ?? 'iOS User');
  threadMap.set('authorHandle', options.authorHandle ?? '@ios-user');
  threadMap.set('originalText', '');
  threadMap.set('anchorBlockId', null);
  threadMap.set('anchorOffset', null);
  threadMap.set('anchorLength', null);
  threadMap.set('resolved', false);
  threadMap.set('resolvedBy', null);
  threadMap.set('resolvedAt', null);
  threadMap.set('created', Date.now());
  // Empty replies map
  threadMap.set('replies', new Y.Map());

  comments.set(threadId, threadMap);
  return threadId;
}

/**
 * Simulate iOS creating a task with a comment (writes CRDT + activity log)
 */
export async function simulateIOSCreateTaskWithComment(
  sdPath: string,
  taskId: string,
  options: {
    title: string;
    sdId: string;
    projectId: string;
    stateId?: string;
    commentContent: string;
  }
): Promise<{ doc: Y.Doc; threadId: string }> {
  const doc = createTaskDoc(taskId, options);
  const threadId = addCommentToTaskDoc(doc, { content: options.commentContent });

  await writeTaskCRDTLog(sdPath, taskId, doc, 1);
  await writeActivityLogEntry(sdPath, 'task', taskId, 1);

  console.log(`[iOS Simulator] Created task ${taskId} with comment ${threadId}`);
  return { doc, threadId };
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
    const files = await readdir(logsDir);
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
    const files = await readdir(logsDir);
    for (const file of files) {
      if (file.endsWith('.crdtlog')) {
        const filePath = join(logsDir, file);
        const data = await readFile(filePath);
        applyLogFileToDoc(doc, data);
      }
    }
  } catch {
    // Directory might not exist
  }

  console.log(`[iOS Simulator] Loaded existing CRDT state for task ${taskId}`);
  return doc;
}

// ==================== Notes ====================

/**
 * Create a note CRDT document with metadata
 */
export function createNoteDoc(
  noteId: string,
  options: {
    title: string;
    sdId: string;
    folderId?: string | null;
    deleted?: boolean;
    pinned?: boolean;
  }
): Y.Doc {
  const doc = new Y.Doc();

  const metadata = doc.getMap('metadata');
  metadata.set('id', noteId);
  metadata.set('sdId', options.sdId);
  metadata.set('title', options.title);
  metadata.set('isTask', false);
  metadata.set('folderId', options.folderId ?? null);
  metadata.set('deleted', options.deleted ?? false);
  metadata.set('pinned', options.pinned ?? false);
  metadata.set('created', Date.now());
  metadata.set('modified', Date.now());

  // Create content with title as first paragraph
  const content = doc.getXmlFragment('content');
  const titleParagraph = new Y.XmlElement('paragraph');
  titleParagraph.insert(0, [new Y.XmlText(options.title)]);
  content.insert(0, [titleParagraph]);

  return doc;
}

/**
 * Write a CRDT log file for a note (sharded like tasks)
 */
export async function writeNoteCRDTLog(
  sdPath: string,
  noteId: string,
  doc: Y.Doc,
  sequenceNumber: number
): Promise<void> {
  const notePath = getShardedNotePath(sdPath, noteId);
  const logsDir = join(notePath, 'logs');
  await mkdir(logsDir, { recursive: true });

  const timestamp = Date.now();
  const filename = `${IOS_PROFILE_ID}.${IOS_INSTANCE_ID}.${timestamp}.crdtlog`;
  const filePath = join(logsDir, filename);

  const update = Y.encodeStateAsUpdate(doc);
  const fileContent = buildCRDTLogFile(update, timestamp, sequenceNumber);

  await writeFile(filePath, fileContent);
  console.log(
    `[iOS Simulator] Wrote CRDT log for note ${noteId}: ${filename} (${fileContent.length} bytes)`
  );
}

/**
 * Simulate iOS creating a note (writes CRDT files + activity log)
 */
export async function simulateIOSCreateNote(
  sdPath: string,
  noteId: string,
  options: {
    title: string;
    sdId: string;
    folderId?: string | null;
  }
): Promise<Y.Doc> {
  const doc = createNoteDoc(noteId, options);

  await writeNoteCRDTLog(sdPath, noteId, doc, 1);
  await writeActivityLogEntry(sdPath, 'note', noteId, 1);

  return doc;
}

/**
 * Simulate iOS editing a note's content
 */
export async function simulateIOSEditNote(
  sdPath: string,
  noteId: string,
  doc: Y.Doc,
  newTitle: string,
  sequenceNumber: number
): Promise<void> {
  const metadata = doc.getMap('metadata');
  metadata.set('title', newTitle);
  metadata.set('modified', Date.now());

  // Also update the content fragment (desktop extracts title from the first paragraph)
  const content = doc.getXmlFragment('content');
  if (content.length > 0) {
    const firstChild = content.get(0);
    if (firstChild instanceof Y.XmlElement) {
      // Clear existing text and insert new title
      firstChild.delete(0, firstChild.length);
      firstChild.insert(0, [new Y.XmlText(newTitle)]);
    }
  }

  await writeNoteCRDTLog(sdPath, noteId, doc, sequenceNumber);
  await writeActivityLogEntry(sdPath, 'note', noteId, sequenceNumber);

  console.log(`[iOS Simulator] Edited note ${noteId} (seq=${sequenceNumber})`);
}

/**
 * Simulate iOS soft-deleting a note (sets deleted=true in CRDT metadata)
 */
export async function simulateIOSSoftDeleteNote(
  sdPath: string,
  noteId: string,
  doc: Y.Doc,
  sequenceNumber: number
): Promise<void> {
  const metadata = doc.getMap('metadata');
  metadata.set('deleted', true);
  metadata.set('modified', Date.now());

  await writeNoteCRDTLog(sdPath, noteId, doc, sequenceNumber);
  await writeActivityLogEntry(sdPath, 'note', noteId, sequenceNumber);

  console.log(`[iOS Simulator] Soft-deleted note ${noteId} (seq=${sequenceNumber})`);
}

/**
 * Simulate iOS moving a note to a different folder
 */
async function simulateIOSMoveNote(
  sdPath: string,
  noteId: string,
  doc: Y.Doc,
  newFolderId: string | null,
  sequenceNumber: number
): Promise<void> {
  const metadata = doc.getMap('metadata');
  metadata.set('folderId', newFolderId);
  metadata.set('modified', Date.now());

  await writeNoteCRDTLog(sdPath, noteId, doc, sequenceNumber);
  await writeActivityLogEntry(sdPath, 'note', noteId, sequenceNumber);

  console.log(
    `[iOS Simulator] Moved note ${noteId} to folder ${newFolderId} (seq=${sequenceNumber})`
  );
}

/**
 * Load an existing note CRDT document from disk (for inspection)
 */
export async function loadExistingNoteDoc(sdPath: string, noteId: string): Promise<Y.Doc> {
  const notePath = getShardedNotePath(sdPath, noteId);
  const logsDir = join(notePath, 'logs');
  const doc = new Y.Doc();

  try {
    const files = await readdir(logsDir);
    for (const file of files) {
      if (file.endsWith('.crdtlog')) {
        const filePath = join(logsDir, file);
        const data = await readFile(filePath);
        applyLogFileToDoc(doc, data);
      }
    }
  } catch {
    // Directory might not exist
  }

  console.log(`[iOS Simulator] Loaded existing CRDT state for note ${noteId}`);
  return doc;
}

/**
 * Remove a note's files from the SD
 */
async function removeNoteFiles(sdPath: string, noteId: string): Promise<void> {
  const notePath = getShardedNotePath(sdPath, noteId);
  if (existsSync(notePath)) {
    await rm(notePath, { recursive: true, force: true });
    console.log(`[iOS Simulator] Removed note directory: ${notePath}`);
  }
}

// ==================== Folders ====================

/**
 * Get the folder logs path (non-sharded, SD-level)
 * Format: {sdPath}/folders/logs/
 */
export function getFolderLogsPath(sdPath: string): string {
  return join(sdPath, 'folders', 'logs');
}

/**
 * Create a folder tree CRDT document with folders
 */
export function createFolderTreeDoc(
  sdId: string,
  folders: Array<{
    id: string;
    name: string;
    parentId: string | null;
    order: number;
    deleted?: boolean;
  }>
): Y.Doc {
  const doc = new Y.Doc({ guid: `folder-tree:${sdId}` });
  const foldersMap = doc.getMap('folders');

  doc.transact(() => {
    for (const folder of folders) {
      const folderMap = new Y.Map<unknown>();
      folderMap.set('id', folder.id);
      folderMap.set('name', folder.name);
      folderMap.set('parentId', folder.parentId);
      folderMap.set('sdId', sdId);
      folderMap.set('order', folder.order);
      folderMap.set('deleted', folder.deleted ?? false);
      foldersMap.set(folder.id, folderMap);
    }
  });

  return doc;
}

/**
 * Write a CRDT log file for folders (SD-level, non-sharded)
 */
export async function writeFolderCRDTLog(
  sdPath: string,
  doc: Y.Doc,
  sequenceNumber: number
): Promise<void> {
  const logsDir = getFolderLogsPath(sdPath);
  await mkdir(logsDir, { recursive: true });

  const timestamp = Date.now();
  const filename = `${IOS_PROFILE_ID}.${IOS_INSTANCE_ID}.${timestamp}.crdtlog`;
  const filePath = join(logsDir, filename);

  const update = Y.encodeStateAsUpdate(doc);
  const fileContent = buildCRDTLogFile(update, timestamp, sequenceNumber);

  await writeFile(filePath, fileContent);
  console.log(`[iOS Simulator] Wrote folder CRDT log: ${filename} (${fileContent.length} bytes)`);
}

/**
 * Simulate iOS creating a folder (writes folder tree CRDT + activity log)
 */
export async function simulateIOSCreateFolder(
  sdPath: string,
  sdId: string,
  folder: {
    id: string;
    name: string;
    parentId: string | null;
    order: number;
  }
): Promise<Y.Doc> {
  const doc = createFolderTreeDoc(sdId, [folder]);

  await writeFolderCRDTLog(sdPath, doc, 1);
  await writeActivityLogEntry(sdPath, 'folder', folder.id, 1);

  return doc;
}

/**
 * Simulate iOS renaming a folder
 */
export async function simulateIOSRenameFolder(
  sdPath: string,
  doc: Y.Doc,
  folderId: string,
  newName: string,
  sequenceNumber: number
): Promise<void> {
  const foldersMap = doc.getMap('folders');
  const folderMap = foldersMap.get(folderId) as Y.Map<unknown> | undefined;
  if (!folderMap) {
    throw new Error(`Folder ${folderId} not found in doc`);
  }

  doc.transact(() => {
    folderMap.set('name', newName);
  });

  await writeFolderCRDTLog(sdPath, doc, sequenceNumber);
  await writeActivityLogEntry(sdPath, 'folder', folderId, sequenceNumber);

  console.log(`[iOS Simulator] Renamed folder ${folderId} to "${newName}" (seq=${sequenceNumber})`);
}

/**
 * Simulate iOS soft-deleting a folder
 */
export async function simulateIOSSoftDeleteFolder(
  sdPath: string,
  doc: Y.Doc,
  folderId: string,
  sequenceNumber: number
): Promise<void> {
  const foldersMap = doc.getMap('folders');
  const folderMap = foldersMap.get(folderId) as Y.Map<unknown> | undefined;
  if (!folderMap) {
    throw new Error(`Folder ${folderId} not found in doc`);
  }

  doc.transact(() => {
    folderMap.set('deleted', true);
  });

  await writeFolderCRDTLog(sdPath, doc, sequenceNumber);
  await writeActivityLogEntry(sdPath, 'folder', folderId, sequenceNumber);

  console.log(`[iOS Simulator] Soft-deleted folder ${folderId} (seq=${sequenceNumber})`);
}

/**
 * Load existing folder tree CRDT logs from disk
 */
export async function loadExistingFolderDoc(sdPath: string, sdId: string): Promise<Y.Doc> {
  const logsDir = getFolderLogsPath(sdPath);
  const doc = new Y.Doc({ guid: `folder-tree:${sdId}` });
  doc.getMap('folders'); // Ensure shared type exists

  try {
    const files = await readdir(logsDir);
    for (const file of files) {
      if (file.endsWith('.crdtlog')) {
        const filePath = join(logsDir, file);
        const data = await readFile(filePath);
        applyLogFileToDoc(doc, data);
      }
    }
  } catch {
    // Directory might not exist
  }

  console.log(`[iOS Simulator] Loaded existing CRDT state for folder tree`);
  return doc;
}

// ==================== Projects ====================

/**
 * Get the projects logs path (non-sharded, SD-level)
 * Format: {sdPath}/projects/logs/
 */
export function getProjectLogsPath(sdPath: string): string {
  return join(sdPath, 'projects', 'logs');
}

/**
 * Create a projects CRDT document with projects
 */
function createProjectsDoc(
  sdId: string,
  projects: Array<{
    id: string;
    name: string;
    slugPrefix: string;
    defaultFolderId?: string | null;
    states?: Array<{ id: string; name: string; color: string; isTerminal: boolean; order: number }>;
    types?: Array<{ id: string; name: string; icon?: string; order: number }>;
  }>
): Y.Doc {
  const doc = new Y.Doc({ guid: `projects:${sdId}` });
  const projectsMap = doc.getMap('projects');

  const now = Date.now();

  doc.transact(() => {
    for (const project of projects) {
      const projectMap = new Y.Map<unknown>();

      const metadataMap = new Y.Map<unknown>();
      metadataMap.set('id', project.id);
      metadataMap.set('name', project.name);
      metadataMap.set('slugPrefix', project.slugPrefix);
      metadataMap.set('sdId', sdId);
      metadataMap.set('defaultFolderId', project.defaultFolderId ?? null);
      metadataMap.set('deleted', false);
      metadataMap.set('created', now);
      metadataMap.set('modified', now);
      projectMap.set('metadata', metadataMap);

      // States
      const statesArray = new Y.Array<Y.Map<unknown>>();
      const states = project.states ?? [
        { id: 'todo', name: 'To Do', color: '#6B7280', isTerminal: false, order: 0 },
        { id: 'in-progress', name: 'In Progress', color: '#3B82F6', isTerminal: false, order: 1 },
        { id: 'done', name: 'Done', color: '#22C55E', isTerminal: true, order: 2 },
      ];
      for (const state of states) {
        const stateMap = new Y.Map<unknown>();
        stateMap.set('id', state.id);
        stateMap.set('name', state.name);
        stateMap.set('color', state.color);
        stateMap.set('isTerminal', state.isTerminal);
        stateMap.set('order', state.order);
        statesArray.push([stateMap]);
      }
      projectMap.set('states', statesArray);

      // Types
      const typesArray = new Y.Array<Y.Map<unknown>>();
      const types = project.types ?? [
        { id: 'task', name: 'Task', order: 0 },
        { id: 'bug', name: 'Bug', icon: '🐛', order: 1 },
      ];
      for (const type of types) {
        const typeMap = new Y.Map<unknown>();
        typeMap.set('id', type.id);
        typeMap.set('name', type.name);
        if (type.icon) typeMap.set('icon', type.icon);
        typeMap.set('order', type.order);
        typesArray.push([typeMap]);
      }
      projectMap.set('types', typesArray);

      // Empty boards
      const boardsArray = new Y.Array<Y.Map<unknown>>();
      projectMap.set('boards', boardsArray);

      projectsMap.set(project.id, projectMap);
    }
  });

  return doc;
}

/**
 * Write a CRDT log file for projects (SD-level, non-sharded)
 */
export async function writeProjectsCRDTLog(
  sdPath: string,
  doc: Y.Doc,
  sequenceNumber: number
): Promise<void> {
  const logsDir = getProjectLogsPath(sdPath);
  await mkdir(logsDir, { recursive: true });

  const timestamp = Date.now();
  const filename = `${IOS_PROFILE_ID}.${IOS_INSTANCE_ID}.${timestamp}.crdtlog`;
  const filePath = join(logsDir, filename);

  const update = Y.encodeStateAsUpdate(doc);
  const fileContent = buildCRDTLogFile(update, timestamp, sequenceNumber);

  await writeFile(filePath, fileContent);
  console.log(`[iOS Simulator] Wrote projects CRDT log: ${filename} (${fileContent.length} bytes)`);
}

/**
 * Simulate iOS creating a project (writes projects CRDT + activity log)
 */
export async function simulateIOSCreateProject(
  sdPath: string,
  sdId: string,
  project: {
    id: string;
    name: string;
    slugPrefix: string;
    defaultFolderId?: string | null;
    states?: Array<{ id: string; name: string; color: string; isTerminal: boolean; order: number }>;
    types?: Array<{ id: string; name: string; icon?: string; order: number }>;
  }
): Promise<Y.Doc> {
  const doc = createProjectsDoc(sdId, [project]);

  await writeProjectsCRDTLog(sdPath, doc, 1);
  await writeActivityLogEntry(sdPath, 'project', project.id, 1);

  return doc;
}

/**
 * Load existing projects CRDT logs from disk
 */
export async function loadExistingProjectsDoc(sdPath: string, sdId: string): Promise<Y.Doc> {
  const logsDir = getProjectLogsPath(sdPath);
  const doc = new Y.Doc({ guid: `projects:${sdId}` });
  doc.getMap('projects'); // Ensure shared type exists

  try {
    const files = await readdir(logsDir);
    for (const file of files) {
      if (file.endsWith('.crdtlog')) {
        const filePath = join(logsDir, file);
        const data = await readFile(filePath);
        applyLogFileToDoc(doc, data);
      }
    }
  } catch {
    // Directory might not exist
  }

  console.log(`[iOS Simulator] Loaded existing CRDT state for projects`);
  return doc;
}

// ==================== Smart Folders ====================

/**
 * Get the smart folder logs path (non-sharded, SD-level)
 * Format: {sdPath}/virtual-folders/logs/
 */
export function getSmartFolderLogsPath(sdPath: string): string {
  return join(sdPath, 'virtual-folders', 'logs');
}

/**
 * Create a smart folder CRDT document with folders
 * Matches the SmartFolderDoc structure from @notecove/shared
 */
function createSmartFolderDoc(
  sdId: string,
  folders: Array<{
    id: string;
    name: string;
    icon: string;
    filter: Record<string, unknown>;
    sort: Record<string, unknown>;
    deleted?: boolean;
  }>
): Y.Doc {
  const doc = new Y.Doc();
  const smartFoldersMap = doc.getMap('smartFolders');
  const now = Date.now();

  doc.transact(() => {
    for (const folder of folders) {
      const folderMap = new Y.Map<unknown>();
      folderMap.set('id', folder.id);
      folderMap.set('name', folder.name);
      folderMap.set('icon', folder.icon);
      folderMap.set('filter', JSON.stringify(folder.filter));
      folderMap.set('sort', JSON.stringify(folder.sort));
      folderMap.set('sdId', sdId);
      folderMap.set('created', now);
      folderMap.set('modified', now);
      folderMap.set('deleted', folder.deleted ?? false);
      folderMap.set('itemPositions', new Y.Map<string>());
      smartFoldersMap.set(folder.id, folderMap);
    }
  });

  return doc;
}

/**
 * Write a CRDT log file for smart folders (SD-level, non-sharded)
 */
async function writeSmartFolderCRDTLog(
  sdPath: string,
  doc: Y.Doc,
  sequenceNumber: number
): Promise<void> {
  const logsDir = getSmartFolderLogsPath(sdPath);
  await mkdir(logsDir, { recursive: true });

  const timestamp = Date.now();
  const filename = `${IOS_PROFILE_ID}.${IOS_INSTANCE_ID}.${timestamp}.crdtlog`;
  const filePath = join(logsDir, filename);

  const update = Y.encodeStateAsUpdate(doc);
  const fileContent = buildCRDTLogFile(update, timestamp, sequenceNumber);

  await writeFile(filePath, fileContent);
  console.log(
    `[iOS Simulator] Wrote smart folder CRDT log: ${filename} (${fileContent.length} bytes)`
  );
}

/**
 * Simulate iOS creating a smart folder (writes CRDT log + activity entry)
 */
export async function simulateIOSCreateSmartFolder(
  sdPath: string,
  sdId: string,
  folder: {
    id: string;
    name: string;
    icon: string;
    filter: Record<string, unknown>;
    sort: Record<string, unknown>;
  }
): Promise<Y.Doc> {
  const doc = createSmartFolderDoc(sdId, [folder]);

  await writeSmartFolderCRDTLog(sdPath, doc, 1);
  await writeActivityLogEntry(sdPath, 'virtual-folder', '0', 1);

  return doc;
}

/**
 * Simulate iOS updating a smart folder (name, icon, filter, or sort)
 */
export async function simulateIOSUpdateSmartFolder(
  sdPath: string,
  doc: Y.Doc,
  folderId: string,
  updates: {
    name?: string;
    icon?: string;
    filter?: Record<string, unknown>;
    sort?: Record<string, unknown>;
  },
  sequenceNumber: number
): Promise<void> {
  const smartFoldersMap = doc.getMap('smartFolders');
  const folderMap = smartFoldersMap.get(folderId) as Y.Map<unknown> | undefined;
  if (!folderMap) {
    throw new Error(`Smart folder ${folderId} not found in doc`);
  }

  doc.transact(() => {
    if (updates.name !== undefined) folderMap.set('name', updates.name);
    if (updates.icon !== undefined) folderMap.set('icon', updates.icon);
    if (updates.filter !== undefined) folderMap.set('filter', JSON.stringify(updates.filter));
    if (updates.sort !== undefined) folderMap.set('sort', JSON.stringify(updates.sort));
    folderMap.set('modified', Date.now());
  });

  await writeSmartFolderCRDTLog(sdPath, doc, sequenceNumber);
  await writeActivityLogEntry(sdPath, 'virtual-folder', '0', sequenceNumber);

  console.log(`[iOS Simulator] Updated smart folder ${folderId} (seq=${sequenceNumber})`);
}

/**
 * Simulate iOS deleting a smart folder
 */
export async function simulateIOSDeleteSmartFolder(
  sdPath: string,
  doc: Y.Doc,
  folderId: string,
  sequenceNumber: number
): Promise<void> {
  const smartFoldersMap = doc.getMap('smartFolders');
  const folderMap = smartFoldersMap.get(folderId) as Y.Map<unknown> | undefined;
  if (!folderMap) {
    throw new Error(`Smart folder ${folderId} not found in doc`);
  }

  doc.transact(() => {
    folderMap.set('deleted', true);
    folderMap.set('modified', Date.now());
  });

  await writeSmartFolderCRDTLog(sdPath, doc, sequenceNumber);
  await writeActivityLogEntry(sdPath, 'virtual-folder', '0', sequenceNumber);

  console.log(`[iOS Simulator] Deleted smart folder ${folderId} (seq=${sequenceNumber})`);
}

/**
 * Load existing smart folder CRDT logs from disk
 */
export async function loadExistingSmartFolderDoc(sdPath: string): Promise<Y.Doc> {
  const logsDir = getSmartFolderLogsPath(sdPath);
  const doc = new Y.Doc();
  doc.getMap('smartFolders'); // Ensure shared type exists

  try {
    const files = await readdir(logsDir);
    for (const file of files) {
      if (file.endsWith('.crdtlog')) {
        const filePath = join(logsDir, file);
        const data = await readFile(filePath);
        applyLogFileToDoc(doc, data);
      }
    }
  } catch {
    // Directory might not exist
  }

  console.log(`[iOS Simulator] Loaded existing CRDT state for smart folders`);
  return doc;
}

// ==================== Reference Helpers ====================

/**
 * Get the sharded path for a reference ID
 * Format: references/{first}/{second}/{referenceId}/
 */
export function getShardedReferencePath(sdPath: string, referenceId: string): string {
  const first = referenceId.charAt(0).toLowerCase();
  const second = referenceId.charAt(1).toLowerCase();
  return join(sdPath, 'references', first, second, referenceId);
}

/**
 * Create a reference CRDT document with metadata (simulates iOS writing a reference)
 */
export function createReferenceDoc(
  referenceId: string,
  options: {
    sdId: string;
    citekey: string;
    title: string;
    authors?: string[];
    year?: number | null;
    abstract?: string;
    journal?: string;
    doi?: string;
    url?: string;
    type?: string;
    tags?: string[];
    sourceFile?: string;
  }
): Y.Doc {
  const doc = new Y.Doc();
  const metadata = doc.getMap('metadata');
  const now = Date.now();

  doc.transact(() => {
    metadata.set('id', referenceId);
    metadata.set('sdId', options.sdId);
    metadata.set('citekey', options.citekey);
    metadata.set('title', options.title);
    metadata.set('authors', JSON.stringify(options.authors ?? []));
    metadata.set('year', options.year ?? null);
    metadata.set('abstract', options.abstract ?? '');
    metadata.set('journal', options.journal ?? '');
    metadata.set('doi', options.doi ?? '');
    metadata.set('url', options.url ?? '');
    metadata.set('type', options.type ?? 'misc');
    metadata.set('tags', JSON.stringify(options.tags ?? []));
    metadata.set('sourceFile', options.sourceFile ?? '');
    metadata.set('created', now);
    metadata.set('modified', now);
    metadata.set('deleted', false);
  }, 'user');

  return doc;
}

/**
 * Write a CRDT log file for a reference (simulates iOS writing a reference)
 */
export async function writeReferenceCRDTLog(
  sdPath: string,
  referenceId: string,
  doc: Y.Doc,
  sequenceNumber: number
): Promise<void> {
  const refPath = getShardedReferencePath(sdPath, referenceId);
  const logsDir = join(refPath, 'logs');
  await mkdir(logsDir, { recursive: true });

  const timestamp = Date.now();
  const filename = `${IOS_PROFILE_ID}.${IOS_INSTANCE_ID}.${timestamp}.crdtlog`;
  const filePath = join(logsDir, filename);

  const update = Y.encodeStateAsUpdate(doc);
  const fileContent = buildCRDTLogFile(update, timestamp, sequenceNumber);

  await writeFile(filePath, fileContent);
  console.log(
    `[iOS Simulator] Wrote CRDT log for reference ${referenceId}: ${filename} (${fileContent.length} bytes)`
  );
}

/**
 * Simulate iOS creating a reference (writes CRDT log + activity log entry)
 */
export async function simulateIOSCreateReference(
  sdPath: string,
  referenceId: string,
  options: {
    sdId: string;
    citekey: string;
    title: string;
    authors?: string[];
    year?: number | null;
    abstract?: string;
    journal?: string;
    doi?: string;
    url?: string;
    type?: string;
    tags?: string[];
    sourceFile?: string;
  }
): Promise<Y.Doc> {
  const doc = createReferenceDoc(referenceId, options);
  await writeReferenceCRDTLog(sdPath, referenceId, doc, 1);
  await writeActivityLogEntry(sdPath, 'reference', referenceId, 1);
  return doc;
}

// ==================== Shared Helpers ====================
// applyLogFileToDoc, buildCRDTLogFile, encodeVarint, decodeVarint
// are imported from ./crdt-log-parser
