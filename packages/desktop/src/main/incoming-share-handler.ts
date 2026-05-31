/**
 * Processes pending shares written by the macOS share extension.
 *
 * The share extension writes UUID-named JSON files to:
 *   ~/Library/Application Support/NoteCove/pending-shares/
 *
 * Each file contains a PendingShare payload with title, text, URL, and folder.
 * This module reads those files, creates notes, and returns the created note IDs.
 */

import * as fs from 'fs';
import * as path from 'path';
import { app } from 'electron';
import * as Y from 'yjs';
import { generateBase32Id, SyncDirectoryStructure } from '@notecove/shared';
import { NodeFileSystemAdapter } from './storage/node-fs-adapter.js';
import type { CRDTManager } from './crdt/types';
import type { SqliteDatabase } from './database';

interface PendingShare {
  id: string;
  title: string;
  text?: string;
  urlString?: string;
  folderId?: string;
  sdId: string;
  stagedImageIds: string[];
}

/**
 * Returns the pending-shares directory path.
 */
export function pendingSharesDir(): string {
  const userData = app.getPath('userData');
  // userData is ~/Library/Application Support/NoteCove on macOS
  return path.join(userData, 'pending-shares');
}

/**
 * Returns true if there are any pending share files waiting.
 * Fast synchronous check.
 */
export function hasPendingShares(): boolean {
  const dir = pendingSharesDir();
  if (!fs.existsSync(dir)) return false;
  try {
    return fs.readdirSync(dir).some((f) => f.endsWith('.json'));
  } catch {
    return false;
  }
}

/**
 * Reads and processes all pending shares, creating notes for each.
 * Returns an array of created note IDs (for navigation).
 */
export async function processPendingShares(
  database: SqliteDatabase,
  crdtManager: CRDTManager
): Promise<string[]> {
  const dir = pendingSharesDir();
  if (!fs.existsSync(dir)) return [];

  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  if (files.length === 0) return [];

  const createdNoteIds: string[] = [];

  for (const file of files) {
    const filePath = path.join(dir, file);
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      const share: PendingShare = JSON.parse(raw) as PendingShare;

      const noteId = await createNoteFromShare(share, database, crdtManager);
      if (noteId) {
        createdNoteIds.push(noteId);
      }

      // Clean up processed file
      fs.unlinkSync(filePath);
    } catch (err) {
      console.error(`[IncomingShare] Failed to process ${file}:`, err);
      // Leave file in place so it can be retried
    }
  }

  return createdNoteIds;
}

async function createNoteFromShare(
  share: PendingShare,
  database: SqliteDatabase,
  crdtManager: CRDTManager
): Promise<string | null> {
  // Resolve the storage directory — use share.sdId if valid, else fall back to first SD
  const sd =
    (await database.getStorageDir(share.sdId)) ?? (await database.getAllStorageDirs())[0] ?? null;
  if (!sd) {
    console.error('[IncomingShare] No storage directory available');
    return null;
  }
  const sdId = sd.id;

  const noteId = generateBase32Id();

  // Initialize note directory structure on disk
  const fsAdapter = new NodeFileSystemAdapter();
  const sdStructure = new SyncDirectoryStructure(fsAdapter, {
    id: sd.id,
    path: sd.path,
    label: sd.name,
  });
  await sdStructure.initializeNote(noteId);

  // Create and initialize the CRDT note document
  await crdtManager.loadNote(noteId, sdId);
  const noteDoc = crdtManager.getNoteDoc(noteId);
  if (!noteDoc) {
    console.error(`[IncomingShare] Failed to get NoteDoc for ${noteId}`);
    return null;
  }

  const now = Date.now();
  noteDoc.initializeNote({
    id: noteId,
    created: now,
    modified: now,
    sdId,
    folderId: share.folderId ?? null,
    deleted: false,
    pinned: false,
    isTask: false,
    title: null,
    projectId: null,
    stateId: null,
    priority: null,
    typeId: null,
    typeIds: [],
    parentTaskId: null,
    boardPositions: null,
    listPosition: null,
    folderListPosition: null,
    assigneeId: null,
  });

  // Insert content into the CRDT document using the public doc/content members
  const doc = noteDoc.doc;
  const content = noteDoc.content;
  doc.transact(() => {
    // Clear the default empty paragraph inserted by initializeNote
    if (content.length > 0) {
      content.delete(0, content.length);
    }

    const nodes: Y.XmlElement[] = [];

    // Title as heading
    const heading = new Y.XmlElement('heading');
    heading.setAttribute('level', '1');
    heading.insert(0, [new Y.XmlText(share.title || 'Untitled')]);
    nodes.push(heading);

    // Text body
    if (share.text && share.text.trim()) {
      for (const line of share.text.split('\n')) {
        const para = new Y.XmlElement('paragraph');
        if (line.trim()) {
          para.insert(0, [new Y.XmlText(line)]);
        }
        nodes.push(para);
      }
    }

    // URL as a paragraph
    if (share.urlString) {
      const urlPara = new Y.XmlElement('paragraph');
      urlPara.insert(0, [new Y.XmlText(share.urlString)]);
      nodes.push(urlPara);
    }

    content.insert(0, nodes);
  }, 'user');

  // Build content text for DB preview
  const contentParts: string[] = [];
  if (share.text) contentParts.push(share.text);
  if (share.urlString) contentParts.push(share.urlString);
  const contentText = contentParts.join('\n');

  // Upsert to database so note appears in list immediately
  await database.upsertNote({
    id: noteId,
    title: share.title || 'Untitled',
    sdId,
    folderId: share.folderId ?? null,
    created: now,
    modified: now,
    deleted: false,
    pinned: false,
    contentPreview: contentText.slice(0, 200),
    contentText,
  });

  return noteId;
}
