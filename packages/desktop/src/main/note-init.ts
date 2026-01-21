/**
 * Note Initialization
 * Handles default note creation and welcome content
 */

import { app } from 'electron';
import { join } from 'path';
import type { Database, ProfileMode } from '@notecove/shared';
import { markdownToProsemirror, prosemirrorJsonToYXmlFragment } from '@notecove/shared';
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
      throw new Error('Y.XmlFragment must be part of a Y.Doc');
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
    });
  }
}

/**
 * Check if there are activity logs from other instances in the SD
 * This indicates content may be syncing from another machine
 * @param sdPath Path to the storage directory
 * @param instanceId Our instance ID (to exclude our own log)
 * @returns Array of other instance IDs that have activity logs
 */
async function getOtherInstanceActivityLogs(sdPath: string, instanceId: string): Promise<string[]> {
  const activityDir = join(sdPath, 'activity');
  try {
    const files = await fs.readdir(activityDir);
    const otherInstances: string[] = [];

    for (const f of files) {
      if (!f.endsWith('.log')) continue;

      const baseName = f.replace('.log', '');
      let fileInstanceId: string | null = null;

      // Try new dot format: {profileId}.{instanceId}.log
      const dotIndex = baseName.lastIndexOf('.');
      if (dotIndex !== -1) {
        fileInstanceId = baseName.slice(dotIndex + 1);
      } else {
        // Old format: just {instanceId}.log
        fileInstanceId = baseName;
      }

      // Skip our own log
      if (fileInstanceId && fileInstanceId !== instanceId) {
        otherInstances.push(fileInstanceId);
      }
    }

    return otherInstances;
  } catch {
    // Activity directory might not exist yet
    return [];
  }
}

/**
 * Check if there are CRDT log files from other instances in a note's logs directory
 * This indicates content from another machine has synced
 * @param logsPath Path to the note's logs directory
 * @param instanceId Our instance ID (to exclude our own logs)
 * @returns Array of other instance IDs that have CRDT log files
 */
async function getOtherInstanceCRDTLogs(logsPath: string, instanceId: string): Promise<string[]> {
  try {
    const files = await fs.readdir(logsPath);
    const otherInstances = new Set<string>();
    for (const file of files) {
      if (file.endsWith('.crdtlog')) {
        const baseName = file.replace('.crdtlog', '');
        let fileInstanceId: string | null = null;

        // Try new dot format first: {profileId}.{instanceId}.{timestamp}.crdtlog
        // The dot format uses the last part before .crdtlog as timestamp,
        // second-to-last as instanceId, and first part as profileId
        const dotMatch = /^(.+)\.([^.]+)\.(\d+)$/.exec(baseName);
        if (dotMatch) {
          fileInstanceId = dotMatch[2] ?? null; // instanceId is the second captured group
        } else {
          // Try old underscore format: {profileId}_{instanceId}_{timestamp}.crdtlog
          // or legacy format: {instanceId}_{timestamp}.crdtlog
          const parts = baseName.split('_');
          if (parts.length >= 2) {
            // The timestamp is always the last part
            // For legacy format (2 parts): parts[0] is instanceId
            // For old format (3+ parts): parts[1] is instanceId (or all but last for complex IDs)
            if (parts.length === 2) {
              fileInstanceId = parts[0] ?? null;
            } else {
              // Assume middle part is instanceId for old format
              fileInstanceId = parts[parts.length - 2] ?? null;
            }
          }
        }

        if (fileInstanceId && fileInstanceId !== instanceId) {
          otherInstances.add(fileInstanceId);
        }
      }
    }
    return Array.from(otherInstances);
  } catch {
    // Logs directory might not exist yet
    return [];
  }
}

/**
 * Ensure a default note exists for the user
 * @param db Database instance
 * @param crdtMgr CRDT manager instance
 * @param instanceId Our instance ID (to avoid checking our own activity logs)
 * @param profileMode Profile mode for determining privacy settings (paranoid mode uses secure import)
 */
export async function ensureDefaultNote(
  db: Database,
  crdtMgr: CRDTManager,
  instanceId: string | undefined,
  profileMode: ProfileMode = 'local'
): Promise<void> {
  // Use secure mode for paranoid profiles to prevent unfurl/chip nodes
  const secureMode = profileMode === 'paranoid';
  const DEFAULT_NOTE_ID = 'default-note';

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
  const DEFAULT_SD_ID = primarySD.id;
  console.log('[Main] Using existing SD:', DEFAULT_SD_ID);

  // Check if the default note exists in ANY SD (not just the default SD)
  // This is important because the note might have been moved to another SD
  const defaultNoteInAnySD = await db.getNote(DEFAULT_NOTE_ID);

  if (defaultNoteInAnySD) {
    // Default note exists somewhere, use it
    console.log(
      '[ensureDefaultNote] Found default note in SD:',
      defaultNoteInAnySD.sdId,
      '(might have been moved)'
    );

    // Load the note from CRDT to sync metadata (handles folder moves from other instances)
    await crdtMgr.loadNote(DEFAULT_NOTE_ID, defaultNoteInAnySD.sdId);
    const noteDoc = crdtMgr.getNoteDoc(DEFAULT_NOTE_ID);
    if (noteDoc) {
      const crdtMetadata = noteDoc.getMetadata();
      // Defensive fallbacks are handled in getMetadata() itself
      const folderId = crdtMetadata.folderId;
      const deleted = crdtMetadata.deleted;
      const modified = crdtMetadata.modified;
      // Preserve deleted state: if database says deleted, keep it deleted.
      // This prevents "undeleting" notes when CRDT writes didn't complete before shutdown.
      const preservedDeleted = defaultNoteInAnySD.deleted ? true : deleted;

      if (
        folderId !== defaultNoteInAnySD.folderId ||
        preservedDeleted !== defaultNoteInAnySD.deleted
      ) {
        console.log('[ensureDefaultNote] Syncing CRDT metadata to database:', {
          folderId,
          deleted: preservedDeleted,
        });
        await db.upsertNote({
          ...defaultNoteInAnySD,
          folderId,
          deleted: preservedDeleted,
          modified,
        });
      }
    }

    await db.setState('selectedNoteId', DEFAULT_NOTE_ID);
    return;
  }

  // Check if other notes exist in the default SD
  const existingNotes = await db.getNotesBySd(DEFAULT_SD_ID);
  const defaultNote = existingNotes.find((note) => note.id === DEFAULT_NOTE_ID);

  if (defaultNote) {
    // Default note exists, check if it has content
    console.log('[ensureDefaultNote] Found default note, checking content');
    await crdtMgr.loadNote(DEFAULT_NOTE_ID, DEFAULT_SD_ID);
    const doc = crdtMgr.getDocument(DEFAULT_NOTE_ID);
    if (doc) {
      const content = doc.getXmlFragment('content');
      if (content.length === 0) {
        // No content, add the welcome message
        console.log('[ensureDefaultNote] Default note is empty, adding content');
        await populateWelcomeContent(content, secureMode);
      }

      // Sync CRDT metadata to database (handles folder moves from other instances)
      const noteDoc = crdtMgr.getNoteDoc(DEFAULT_NOTE_ID);
      if (noteDoc) {
        const crdtMetadata = noteDoc.getMetadata();
        // Defensive fallbacks are handled in getMetadata() itself
        const folderId = crdtMetadata.folderId;
        const deleted = crdtMetadata.deleted;
        const modified = crdtMetadata.modified;

        // Preserve deleted state: if database says deleted, keep it deleted.
        const preservedDeleted = defaultNote.deleted ? true : deleted;

        if (folderId !== defaultNote.folderId || preservedDeleted !== defaultNote.deleted) {
          console.log('[ensureDefaultNote] Syncing CRDT metadata to database:', {
            folderId,
            deleted: preservedDeleted,
          });
          await db.upsertNote({
            ...defaultNote,
            folderId,
            deleted: preservedDeleted,
            modified,
          });
        }
      }
    }
    await db.setState('selectedNoteId', DEFAULT_NOTE_ID);
    return;
  }

  // Check if user has permanently deleted the default note
  const defaultNoteDeleted = await db.getState('defaultNoteDeleted');
  if (defaultNoteDeleted === 'true') {
    console.log('[ensureDefaultNote] Default note was permanently deleted by user, not recreating');
    // If other notes exist, select the first one
    if (existingNotes.length > 0) {
      const firstNote = existingNotes[0];
      if (firstNote) {
        console.log('[ensureDefaultNote] Selecting first available note:', firstNote.id);
        await db.setState('selectedNoteId', firstNote.id);
      }
    }
    return;
  }

  // Check if any other notes exist
  if (existingNotes.length > 0) {
    // Other notes exist, select the first one
    const firstNote = existingNotes[0];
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

  console.log('[ensureDefaultNote] No existing notes in database, loading from CRDT');

  // Get the SD path to check for activity logs from other instances
  const sdRecord = await db.getStorageDir(DEFAULT_SD_ID);
  if (!sdRecord) {
    throw new Error(`SD with id ${DEFAULT_SD_ID} not found in database`);
  }
  const sdPath = sdRecord.path;

  // No notes exist in database, but CRDT files might exist
  // Load the note to check if it already has content from sync directory

  await crdtMgr.loadNote(DEFAULT_NOTE_ID, DEFAULT_SD_ID);

  // Get the document to check/insert initial content
  const doc = crdtMgr.getDocument(DEFAULT_NOTE_ID);
  if (doc) {
    // Check if content already exists (from sync directory)
    const content = doc.getXmlFragment('content');
    if (content.length === 0) {
      // Check if there are activity logs OR CRDT logs from other instances
      // If so, wait for content to sync before creating welcome content
      const noteLogsPath = join(sdPath, 'notes', DEFAULT_NOTE_ID, 'logs');
      const otherActivityInstances = instanceId
        ? await getOtherInstanceActivityLogs(sdPath, instanceId)
        : [];
      const otherCRDTInstances = instanceId
        ? await getOtherInstanceCRDTLogs(noteLogsPath, instanceId)
        : [];

      // Combine both sources of other instance detection
      const allOtherInstances = [...new Set([...otherActivityInstances, ...otherCRDTInstances])];

      if (allOtherInstances.length > 0) {
        console.log(
          `[ensureDefaultNote] Found ${allOtherInstances.length} other instance(s): ${allOtherInstances.join(', ')}`
        );
        console.log(
          `[ensureDefaultNote]   Activity logs: ${otherActivityInstances.length}, CRDT logs: ${otherCRDTInstances.length}`
        );
        console.log('[ensureDefaultNote] Waiting for content to sync from other instances...');

        // Poll for content to arrive (max 2 seconds in 200ms intervals)
        // Keep this short to avoid blocking startup - stale syncs will be handled
        // by the background sync mechanism
        const maxWaitMs = 2000;
        const pollIntervalMs = 200;
        const startTime = Date.now();

        while (Date.now() - startTime < maxWaitMs) {
          // Reload the note to check for new content
          await crdtMgr.loadNote(DEFAULT_NOTE_ID, DEFAULT_SD_ID);
          const reloadedDoc = crdtMgr.getDocument(DEFAULT_NOTE_ID);
          if (reloadedDoc) {
            const reloadedContent = reloadedDoc.getXmlFragment('content');
            if (reloadedContent.length > 0) {
              console.log(
                '[ensureDefaultNote] Content arrived from another instance, skipping welcome content creation'
              );
              break;
            }
          }
          await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
        }

        // Check one more time after waiting
        const finalDoc = crdtMgr.getDocument(DEFAULT_NOTE_ID);
        if (finalDoc) {
          const finalContent = finalDoc.getXmlFragment('content');
          if (finalContent.length > 0) {
            console.log('[ensureDefaultNote] Content found after waiting, using synced content');
          } else {
            console.log(
              '[ensureDefaultNote] Timeout waiting for content from other instances, creating welcome content'
            );
            // Create welcome content since nothing arrived
            await populateWelcomeContent(finalContent, secureMode);
          }
        }
      } else {
        // No other instances, create welcome content immediately
        console.log('[ensureDefaultNote] CRDT is empty, adding welcome content');
        await populateWelcomeContent(content, secureMode);
      }
    } else {
      console.log(
        '[ensureDefaultNote] CRDT already has content from sync directory, skipping welcome content'
      );
    }
  }

  // Read metadata from CRDT (may include synced pinned/folderId/etc from other instance)
  const noteDoc = crdtMgr.getNoteDoc(DEFAULT_NOTE_ID);
  const crdtMetadata = noteDoc?.getMetadata();

  // Create note cache entry in SQLite with metadata from CRDT
  // Title and content preview will be updated by the IPC handler when the note is first opened
  await db.upsertNote({
    id: DEFAULT_NOTE_ID,
    title: 'Welcome to NoteCove',
    sdId: DEFAULT_SD_ID,
    folderId: crdtMetadata?.folderId ?? null,
    created: crdtMetadata?.created ?? Date.now(),
    modified: crdtMetadata?.modified ?? Date.now(),
    deleted: crdtMetadata?.deleted ?? false,
    pinned: crdtMetadata?.pinned ?? false,
    contentPreview: 'Your notes, beautifully organized and always in sync.',
    contentText: 'Welcome to NoteCove Your notes, beautifully organized and always in sync.',
  });

  console.log(
    `[ensureDefaultNote] Created SQLite entry with metadata: pinned=${crdtMetadata?.pinned}, folderId=${crdtMetadata?.folderId}`
  );

  // Set as selected note
  await db.setState('selectedNoteId', DEFAULT_NOTE_ID);
}
