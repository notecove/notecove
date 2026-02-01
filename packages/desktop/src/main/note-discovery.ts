/**
 * Note Discovery
 * Handles discovery of notes that exist on disk but not in the database
 */

import { join } from 'path';
import { BrowserWindow } from 'electron';
import type { Database } from '@notecove/shared';
import { extractTitleFromDoc } from '@notecove/shared';
import { NoteDoc } from '@shared/crdt';
import type { CRDTManager } from './crdt';
import * as fs from 'fs/promises';
import * as Y from 'yjs';

/**
 * Discover notes that exist on disk but not in the database.
 *
 * This handles the case where node A creates a new note while node B is sleeping.
 * When node B wakes up, the activity sync may timeout waiting for CRDT files to sync.
 * This function scans the notes directory and imports any notes that weren't discovered.
 *
 * @param sdId - Storage directory ID
 * @param sdPath - Path to the storage directory
 * @param database - Database instance
 * @param crdtManager - CRDT manager instance
 * @returns Set of discovered note IDs
 */
export async function discoverNewNotes(
  sdId: string,
  sdPath: string,
  database: Database,
  crdtManager: CRDTManager
): Promise<Set<string>> {
  const discoveredNotes = new Set<string>();

  try {
    // List all note directories on disk (handles both flat and two-level sharded structure)
    const notesPath = join(sdPath, 'notes');
    let noteIds: string[];

    try {
      const entries = await fs.readdir(notesPath);
      noteIds = [];

      for (const entry of entries) {
        const entryPath = join(notesPath, entry);
        const stats = await fs.stat(entryPath).catch(() => null);
        if (!stats?.isDirectory()) {
          continue;
        }

        // Check if this is a sharded directory (single character) or a note directory
        if (entry.length === 1) {
          // This is a first-level shard directory - scan recursively
          const secondLevelDirs = await fs.readdir(entryPath);
          for (const secondLevel of secondLevelDirs) {
            const secondLevelPath = join(entryPath, secondLevel);
            const secondStats = await fs.stat(secondLevelPath).catch(() => null);
            if (!secondStats?.isDirectory() || secondLevel.length !== 1) {
              continue;
            }

            // Read actual note directories
            const noteDirs = await fs.readdir(secondLevelPath);
            for (const noteDir of noteDirs) {
              const noteDirPath = join(secondLevelPath, noteDir);
              const noteStats = await fs.stat(noteDirPath).catch(() => null);
              if (noteStats?.isDirectory()) {
                noteIds.push(noteDir);
              }
            }
          }
        } else {
          // This is a direct note directory (flat structure)
          noteIds.push(entry);
        }
      }
    } catch (error: unknown) {
      // Notes directory doesn't exist or can't be read
      console.log(`[discoverNewNotes] Cannot read notes directory for SD ${sdId}`, error);
      return discoveredNotes;
    }

    console.log(`[discoverNewNotes] Found ${noteIds.length} note directories in SD ${sdId}`);

    // Build set of deleted note IDs from all deletion logs
    // Check both 'deleted/' (standard) and 'deletion/' (legacy) directories
    const deletedNoteIds = new Set<string>();
    const deletionDirs = [join(sdPath, 'deleted'), join(sdPath, 'deletion')];

    for (const deletionPath of deletionDirs) {
      try {
        const deletionFiles = await fs.readdir(deletionPath);
        for (const file of deletionFiles) {
          // Accept both .log and .deletions (legacy iOS) extensions
          if (!file.endsWith('.log') && !file.endsWith('.deletions')) continue;
          try {
            const filePath = join(deletionPath, file);
            const content = await fs.readFile(filePath, 'utf-8');
            const lines = content.split('\n').filter((l) => l.length > 0);
            for (const line of lines) {
              const parts = line.split('|');
              // Handle both old format (noteId|timestamp) and new format (itemtype|itemid|timestamp|vectorclock)
              if (parts.length >= 2) {
                // New format: first field is item type, second is item ID
                // Only include 'note' or 'task' type deletions
                if (parts[0] === 'note' || parts[0] === 'task') {
                  const itemId = parts[1];
                  if (itemId) {
                    deletedNoteIds.add(itemId);
                  }
                } else if (!['folder', 'project'].includes(parts[0]!)) {
                  // Old format: first field is the note ID itself
                  const noteId = parts[0];
                  if (noteId) {
                    deletedNoteIds.add(noteId);
                  }
                }
              }
            }
          } catch (error: unknown) {
            // Skip unreadable files
            console.log(`[discoverNewNotes] Failed to read deletion log ${file}:`, error);
          }
        }
      } catch {
        // Directory doesn't exist - this is normal for one of the two directories
      }
    }

    console.log(`[discoverNewNotes] Found ${deletedNoteIds.size} deleted notes in logs`);

    // Check each note against the database
    let importCount = 0;
    for (const noteId of noteIds) {
      // Skip if we know it was deleted
      if (deletedNoteIds.has(noteId)) {
        console.log(`[discoverNewNotes] Skipping deleted note ${noteId}`);
        continue;
      }

      // Check if note exists in database
      const existingNote = await database.getNote(noteId);
      if (existingNote) {
        // Note already known
        continue;
      }

      console.log(`[discoverNewNotes] Discovered new note ${noteId}, attempting to import...`);

      // Try to load the note from CRDT storage using lightweight path
      // This avoids creating a DocumentSnapshot (double Y.Doc) which causes GC pressure
      try {
        const { doc, vectorClock, isTask } = await crdtManager.loadNoteForImport(noteId, sdId);

        try {
          // Extract content
          const content = doc.getXmlFragment('content');
          if (content.length === 0) {
            console.log(`[discoverNewNotes] Note ${noteId} has no content, will retry later`);
            continue;
          }

          // Create lightweight NoteDoc wrapper (no DocumentSnapshot overhead)
          const noteDoc = new NoteDoc(noteId, doc);

          // Extract text content
          let contentText = '';
          content.forEach((item) => {
            if (item instanceof Y.XmlText) {
              contentText += String(item.toString()) + '\n';
            } else if (item instanceof Y.XmlElement) {
              const extractText = (el: Y.XmlElement | Y.XmlText): string => {
                if (el instanceof Y.XmlText) {
                  return String(el.toString());
                }
                let text = '';
                el.forEach((child: unknown) => {
                  const childElement = child as Y.XmlElement | Y.XmlText;
                  text += extractText(childElement);
                });
                return text;
              };
              contentText += extractText(item) + '\n';
            }
          });

          // Generate content preview
          const lines = contentText.split('\n');
          const contentAfterTitle = lines.slice(1).join('\n').trim();
          const contentPreview = contentAfterTitle.substring(0, 200);

          // Extract title
          let title = extractTitleFromDoc(doc, 'content');
          title = title.replace(/<[^>]+>/g, '').trim() || 'Untitled';

          // Get metadata from NoteDoc
          const crdtMetadata = noteDoc.getMetadata();
          const folderId = crdtMetadata.folderId;

          // Upsert into database
          await database.upsertNote({
            id: noteId,
            title,
            sdId,
            folderId,
            created: crdtMetadata.created,
            modified: crdtMetadata.modified,
            deleted: crdtMetadata.deleted,
            pinned: crdtMetadata.pinned,
            contentPreview,
            contentText,
          });

          // Save DB cache + filesystem snapshot for future loads
          await crdtManager.saveImportSnapshot(sdId, noteId, doc, vectorClock, isTask);

          discoveredNotes.add(noteId);
          console.log(`[discoverNewNotes] Successfully imported note ${noteId}: "${title}"`);

          // Broadcast to all windows
          for (const window of BrowserWindow.getAllWindows()) {
            window.webContents.send('note:created', { sdId, noteId, folderId });
          }
        } finally {
          doc.destroy();
        }

        importCount++;
        // Force V8 garbage collection every 20 notes to prevent major GC pauses.
        // Without this, accumulated Y.Doc garbage triggers 5-7 second stop-the-world
        // GC pauses after ~90 notes. Explicit gc() keeps each call to ~10-30ms.
        if (importCount % 20 === 0) {
          if (typeof (global as { gc?: () => void }).gc === 'function') {
            (global as { gc: () => void }).gc();
          }
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      } catch (error: unknown) {
        console.error(`[discoverNewNotes] Failed to import note ${noteId}:`, error);
      }
    }

    // If we discovered any notes, reload the folder tree to ensure folders are synced
    if (discoveredNotes.size > 0) {
      console.log(`[discoverNewNotes] Reloading folder tree for SD ${sdId}`);
      try {
        const folderTree = await crdtManager.loadFolderTree(sdId);
        const folders = folderTree.getActiveFolders();

        // Update folder cache
        for (const folder of folders) {
          await database.upsertFolder(folder);
        }

        // Broadcast folder update
        for (const window of BrowserWindow.getAllWindows()) {
          window.webContents.send('folder:updated', { sdId });
        }
      } catch (error) {
        console.error(`[discoverNewNotes] Failed to reload folder tree for SD ${sdId}:`, error);
      }
    }

    return discoveredNotes;
  } catch (error) {
    console.error(`[discoverNewNotes] Error discovering notes for SD ${sdId}:`, error);
    return discoveredNotes;
  }
}
