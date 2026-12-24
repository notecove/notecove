/**
 * Note Initialization
 * Handles default note creation and welcome content
 */

import { app } from 'electron';
import { join } from 'path';
import type { Database, ProfileMode } from '@notecove/shared';
import {
  markdownToProsemirror,
  prosemirrorJsonToYXmlFragment,
  generateBase32Id,
  extractTitleFromDoc,
} from '@notecove/shared';
import type { CRDTManager } from './crdt';
import * as fs from 'fs/promises';
import * as Y from 'yjs';

/**
 * Check if app.getAppPath() returns dist-electron/main (vs package root or asar).
 *
 * This varies by launch method:
 * - Dev mode (`pnpm dev`): package root
 * - Test with `args: ['.']`: package root
 * - Test with explicit main path: dist-electron/main
 * - Production (asar): path to asar file (NOT dist-electron/main inside)
 *
 * Note: For resource path resolution, production uses app.isPackaged check
 * with process.resourcesPath, so this function is only used for dev/test cases.
 */
function isAppPathInDistElectronMain(): boolean {
  const appPath = app.getAppPath();
  return appPath.endsWith('dist-electron/main');
}

/**
 * Get the path to a bundled resource file
 * In development/test, resources are in the project's resources directory
 * In production, they're in the app's resources folder
 */
function getResourcePath(filename: string): string {
  if (app.isPackaged) {
    // Production: resources are in the app's resources folder
    return join(process.resourcesPath, 'resources', filename);
  } else if (isAppPathInDistElectronMain()) {
    // E2E tests with explicit main path
    // app.getAppPath() = dist-electron/main, go up two levels
    return join(app.getAppPath(), '..', '..', 'resources', filename);
  } else {
    // Dev mode or test with args: ['.']
    // app.getAppPath() = package root
    return join(app.getAppPath(), 'resources', filename);
  }
}

/**
 * Read and parse the welcome.md file, populating the Y.XmlFragment with content
 * @param fragment The Y.XmlFragment to populate
 * @param secureMode When true, strip link display modes and prevent unfurls (for paranoid profiles)
 */
export async function populateWelcomeContent(
  fragment: Y.XmlFragment,
  secureMode = false
): Promise<void> {
  try {
    const welcomePath = getResourcePath('welcome.md');
    const markdown = await fs.readFile(welcomePath, 'utf-8');
    const prosemirrorJson = markdownToProsemirror(markdown, { secureMode });
    prosemirrorJsonToYXmlFragment(prosemirrorJson, fragment);
    console.log(
      `[ensureDefaultNote] Loaded welcome content from welcome.md (secureMode: ${secureMode})`
    );
  } catch (error) {
    // Fallback to hardcoded content if welcome.md can't be read
    console.warn('[ensureDefaultNote] Failed to load welcome.md, using fallback:', error);
    // CRITICAL: Wrap in transaction to ensure proper Y.js parent references
    const doc = fragment.doc;
    if (!doc) {
      throw new Error('Y.XmlFragment must be part of a Y.Doc', { cause: error });
    }
    doc.transact(() => {
      const heading = new Y.XmlElement('heading');
      heading.setAttribute('level', '1');
      const headingText = new Y.XmlText();
      headingText.insert(0, 'Welcome to NoteCove');
      heading.insert(0, [headingText]);
      const paragraph = new Y.XmlElement('paragraph');
      const text = new Y.XmlText();
      text.insert(0, 'Your notes, beautifully organized and always in sync.');
      paragraph.insert(0, [text]);
      fragment.insert(0, [heading, paragraph]);
    }, 'user');
  }
}

/**
 * Scan a sharded notes directory and return all note IDs found.
 * Handles the two-level sharding structure: notes/{shard1}/{shard2}/{noteId}/
 */
async function scanNotesDirectory(notesPath: string): Promise<string[]> {
  const noteIds: string[] = [];
  try {
    const entries = await fs.readdir(notesPath);
    for (const entry of entries) {
      const entryPath = join(notesPath, entry);
      const stats = await fs.stat(entryPath).catch(() => null);
      if (!stats?.isDirectory()) continue;

      if (entry.length === 1) {
        // First-level shard directory — scan for second level
        const secondLevel = await fs.readdir(entryPath);
        for (const sub of secondLevel) {
          const subPath = join(entryPath, sub);
          const subStats = await fs.stat(subPath).catch(() => null);
          if (!subStats?.isDirectory() || sub.length !== 1) continue;

          // Read actual note directories
          const itemDirs = await fs.readdir(subPath);
          for (const itemDir of itemDirs) {
            const itemPath = join(subPath, itemDir);
            const itemStats = await fs.stat(itemPath).catch(() => null);
            if (itemStats?.isDirectory()) {
              noteIds.push(itemDir);
            }
          }
        }
      } else {
        // Flat structure — direct note directory
        noteIds.push(entry);
      }
    }
  } catch {
    // notes dir might not exist yet
  }
  return noteIds;
}

/**
 * Ensure a welcome note exists for new users
 *
 * This function checks if the user has any notes. If not, it creates a welcome
 * note with a regular generated ID (not a hardcoded ID).
 *
 * @param db Database instance
 * @param crdtMgr CRDT manager instance
 * @param instanceId Our instance ID (to avoid checking our own activity logs)
 * @param profileMode Profile mode for determining privacy settings (paranoid mode uses secure import)
 */
export async function ensureDefaultNote(
  db: Database,
  crdtMgr: CRDTManager,
  _instanceId: string | undefined,
  profileMode: ProfileMode = 'local'
): Promise<void> {
  // Use secure mode for paranoid profiles to prevent unfurl/chip nodes
  const secureMode = profileMode === 'paranoid';

  // Get the active/primary SD - it must already exist from profile creation
  const existingSDs = await db.getAllStorageDirs();
  if (existingSDs.length === 0) {
    throw new Error('No storage directories found. SDs should be created during profile creation.');
  }
  const activeSD = await db.getActiveStorageDir();
  const primarySD = activeSD ?? existingSDs[0];
  if (!primarySD) {
    throw new Error('No primary SD found after loading storage directories');
  }
  const sdId = primarySD.id;
  console.log('[Main] Using existing SD:', sdId);

  // Check if any non-deleted notes exist
  const nonDeletedNotes = await db.getActiveNotes();

  if (nonDeletedNotes.length > 0) {
    // Notes exist, select the first one (most recently modified)
    const firstNote = nonDeletedNotes[0];
    if (firstNote) {
      console.log(
        '[ensureDefaultNote] Found existing note:',
        firstNote.id,
        'title:',
        firstNote.title
      );
      await db.setState('selectedNoteId', firstNote.id);
    }
    return;
  }

  // Check if user has indicated they don't want a welcome note
  const welcomeNoteDeclined = await db.getState('welcomeNoteDeclined');
  if (welcomeNoteDeclined === 'true') {
    console.log('[ensureDefaultNote] User declined welcome note, not creating');
    return;
  }

  // Get the SD path for checking note files on disk
  const sdRecord = await db.getStorageDir(sdId);
  if (!sdRecord) {
    throw new Error(`SD with id ${sdId} not found in database`);
  }
  const sdPath = sdRecord.path;

  // Check for note CRDT files on disk. SD watchers haven't started yet, so SQL
  // won't have these notes. If CRDT files exist, load one and select it to avoid
  // creating a duplicate welcome note. The notes directory uses sharded storage
  // (notes/{shard1}/{shard2}/{noteId}/), so we scan recursively.
  const noteIdsOnDisk = await scanNotesDirectory(join(sdPath, 'notes'));
  if (noteIdsOnDisk.length > 0) {
    const firstNoteId = noteIdsOnDisk[0]!;
    console.log(
      `[ensureDefaultNote] Found ${noteIdsOnDisk.length} note(s) on disk, loading: ${firstNoteId}`
    );
    try {
      await crdtMgr.loadNote(firstNoteId, sdId);
      const doc = crdtMgr.getDocument(firstNoteId);
      const title = doc ? extractTitleFromDoc(doc, 'content') : 'Untitled';
      const now = Date.now();
      await db.upsertNote({
        id: firstNoteId,
        title,
        sdId,
        folderId: null,
        created: now,
        modified: now,
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });
      await db.setState('selectedNoteId', firstNoteId);
      console.log(`[ensureDefaultNote] Loaded note from disk: ${firstNoteId} (${title})`);
      return;
    } catch (loadErr) {
      console.warn('[ensureDefaultNote] Failed to load note from disk:', loadErr);
      // Fall through to create welcome note
    }
  }

  // No notes exist - create a welcome note with a regular generated ID
  console.log('[ensureDefaultNote] No existing notes, creating welcome note');

  const noteId = generateBase32Id();
  await crdtMgr.loadNote(noteId, sdId);

  const noteDoc = crdtMgr.getNoteDoc(noteId);
  if (noteDoc) {
    const now = Date.now();
    noteDoc.initializeNote({
      id: noteId,
      created: now,
      modified: now,
      sdId: sdId,
      folderId: null,
      deleted: false,
      pinned: false,
      isTask: false,
      title: null, // Notes extract title from content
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
  }

  // Get the document to add welcome content
  const doc = crdtMgr.getDocument(noteId);
  if (doc) {
    const content = doc.getXmlFragment('content');
    await populateWelcomeContent(content, secureMode);
  }

  // Create note cache entry in SQLite
  await db.upsertNote({
    id: noteId,
    title: 'Welcome to NoteCove',
    sdId: sdId,
    folderId: null,
    created: Date.now(),
    modified: Date.now(),
    deleted: false,
    pinned: false,
    contentPreview: 'Your notes, beautifully organized and always in sync.',
    contentText: 'Welcome to NoteCove Your notes, beautifully organized and always in sync.',
  });

  console.log(`[ensureDefaultNote] Created welcome note with ID: ${noteId}`);

  // Set as selected note
  await db.setState('selectedNoteId', noteId);
}
