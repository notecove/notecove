/**
 * Item Discovery
 * Handles discovery of notes and tasks that exist on disk but not in the database
 */

import { join } from 'path';
import type { Database } from '@notecove/shared';
import { extractTitleFromDoc, extractTextAndSnippet, resolveLinks } from '@notecove/shared';
import { NoteDoc } from '@shared/crdt';
import type { CRDTManager } from './crdt';
import type { SqliteDatabase } from './database';
import { safeBroadcast } from './safe-broadcast';
import { syncNoteIndexes } from './sync-note-indexes.js';
import * as fs from 'fs/promises';
import { getSdFileSystem } from './storage/sd-file-system';
import * as Y from 'yjs';
import { mainLogger } from './logger';

/** An item found on disk with its type and ID */
interface DiscoveredDiskItem {
  itemId: string;
  itemType: 'note' | 'task';
}

/**
 * Scan a sharded directory (e.g. notes/ or tasks/) and return all item IDs found.
 * Handles both flat and two-level sharded directory structures.
 */
async function scanShardedDirectory(basePath: string): Promise<string[]> {
  const itemIds: string[] = [];

  try {
    const entries = await fs.readdir(basePath);

    for (const entry of entries) {
      const entryPath = join(basePath, entry);
      const stats = await fs.stat(entryPath).catch(() => null);
      if (!stats?.isDirectory()) {
        continue;
      }

      // Check if this is a sharded directory (single character) or a direct item directory
      if (entry.length === 1) {
        // This is a first-level shard directory - scan recursively
        const secondLevelDirs = await fs.readdir(entryPath);
        for (const secondLevel of secondLevelDirs) {
          const secondLevelPath = join(entryPath, secondLevel);
          const secondStats = await fs.stat(secondLevelPath).catch(() => null);
          if (!secondStats?.isDirectory() || secondLevel.length !== 1) {
            continue;
          }

          // Read actual item directories
          const itemDirs = await fs.readdir(secondLevelPath);
          for (const itemDir of itemDirs) {
            const itemDirPath = join(secondLevelPath, itemDir);
            const itemStats = await fs.stat(itemDirPath).catch(() => null);
            if (itemStats?.isDirectory()) {
              itemIds.push(itemDir);
            }
          }
        }
      } else {
        // This is a direct item directory (flat structure)
        itemIds.push(entry);
      }
    }
  } catch {
    // Directory doesn't exist or can't be read — this is normal
  }

  return itemIds;
}

/**
 * Build set of deleted item IDs from all deletion logs.
 * Checks both 'deleted/' (standard) and 'deletion/' (legacy) directories.
 */
export async function buildDeletedItemSet(sdPath: string): Promise<Set<string>> {
  const deletedIds = new Set<string>();
  const deletionDirs = [join(sdPath, 'deleted'), join(sdPath, 'deletion')];

  for (const deletionPath of deletionDirs) {
    try {
      const deletionFiles = await fs.readdir(deletionPath);
      for (const file of deletionFiles) {
        // Accept both .log and .deletions (legacy iOS) extensions
        if (!file.endsWith('.log') && !file.endsWith('.deletions')) continue;
        try {
          const filePath = join(deletionPath, file);
          const content = new TextDecoder().decode(await getSdFileSystem().readFile(filePath));
          const lines = content.split('\n').filter((l) => l.length > 0);
          for (const line of lines) {
            const parts = line.split('|');
            // Handle both old format (noteId|timestamp) and new format (itemtype|itemid|timestamp|vectorclock)
            if (parts.length >= 2) {
              // New format: first field is item type, second is item ID
              if (parts[0] === 'note' || parts[0] === 'task') {
                const itemId = parts[1];
                if (itemId) {
                  deletedIds.add(itemId);
                }
              } else if (!['folder', 'project'].includes(parts[0]!)) {
                // Old format: first field is the note ID itself
                const noteId = parts[0];
                if (noteId) {
                  deletedIds.add(noteId);
                }
              }
            }
          }
        } catch (error: unknown) {
          mainLogger.debug(
            `[discoverNewItems] Failed to read deletion log ${file}: ${error instanceof Error ? error.message : String(error)}`
          );
        }
      }
    } catch {
      // Directory doesn't exist - this is normal for one of the two directories
    }
  }

  return deletedIds;
}

/**
 * Import a discovered note into the database.
 */
async function importNote(
  noteId: string,
  sdId: string,
  doc: Y.Doc,
  vectorClock: Parameters<CRDTManager['saveImportSnapshot']>[3],
  isTask: boolean,
  database: Database,
  crdtManager: CRDTManager
): Promise<boolean> {
  const content = doc.getXmlFragment('content');
  if (content.length === 0) {
    mainLogger.debug(`[discoverNewItems] Note ${noteId} has no content, will retry later`);
    return false;
  }

  const noteDoc = new NoteDoc(noteId, doc);
  const { contentText, contentPreview } = extractTextAndSnippet(content, 200);

  let title = extractTitleFromDoc(doc, 'content');
  title = title.replace(/<[^>]+>/g, '').trim() || 'Untitled';

  const crdtMetadata = noteDoc.getMetadata();
  const folderId = crdtMetadata.folderId;

  // Resolve [[uuid]] links
  const linkResolver = async (linkNoteId: string) => {
    const linkedNote = await database.getNote(linkNoteId);
    return linkedNote?.title ?? null;
  };
  const resolvedTitle = await resolveLinks(title, linkResolver);
  const resolvedPreview = await resolveLinks(contentPreview, linkResolver);

  await database.upsertNote({
    id: noteId,
    title: resolvedTitle,
    sdId,
    folderId,
    created: crdtMetadata.created,
    modified: crdtMetadata.modified,
    deleted: crdtMetadata.deleted,
    pinned: crdtMetadata.pinned,
    contentPreview: resolvedPreview,
    contentText,
  });

  // Populate note_tags, note_links, and note_task_links from content text.
  // Without this, tag-filtered smart folder queries return 0 results for discovered notes.
  await syncNoteIndexes(database, noteId, contentText);

  await crdtManager.saveImportSnapshot(sdId, noteId, doc, vectorClock, isTask);

  safeBroadcast('note:created', { sdId, noteId, folderId });
  if (crdtMetadata.deleted) {
    safeBroadcast('note:deleted', noteId);
  }

  mainLogger.info(`[discoverNewItems] Successfully imported note ${noteId}: "${resolvedTitle}"`);
  return true;
}

/**
 * Import a discovered task into the database.
 * Tasks can have empty content (title is stored in metadata, not content body).
 */
async function importTask(
  taskId: string,
  sdId: string,
  doc: Y.Doc,
  vectorClock: Parameters<CRDTManager['saveImportSnapshot']>[3],
  database: Database,
  crdtManager: CRDTManager
): Promise<boolean> {
  const noteDoc = new NoteDoc(taskId, doc);
  const crdtMetadata = noteDoc.getMetadata();

  if (!crdtMetadata.isTask || !crdtMetadata.projectId) {
    mainLogger.error(
      `[discoverNewItems] Task ${taskId} missing required metadata (isTask or projectId)`
    );
    return false;
  }

  // Tasks can have empty content — title is in metadata (not in content fragment)
  const content = doc.getXmlFragment('content');
  const { contentText, contentPreview } = extractTextAndSnippet(content, 200, false);

  const taskTitle = crdtMetadata.title ?? 'Untitled Task';

  // Resolve [[uuid]] links
  const linkResolver = async (linkNoteId: string) => {
    const linkedNote = await database.getNote(linkNoteId);
    return linkedNote?.title ?? null;
  };
  const resolvedTitle = await resolveLinks(taskTitle, linkResolver);
  const resolvedPreview = await resolveLinks(contentPreview, linkResolver);

  // Check for orphan note record: a previous run may have mis-imported this task as a note.
  // If a note record exists but no task record, update the note with correct metadata first,
  // then upsertTaskFromSync will detect the existing note and create the task record.
  const existingNote = await database.getNote(taskId);
  if (existingNote) {
    mainLogger.info(
      `[discoverNewItems] Upgrading orphan note ${taskId} to task (was incorrectly imported as note)`
    );
    // Update the existing note record with correct metadata from CRDT.
    // Always use the local sdId (not crdtMetadata.sdId which may be from a different profile).
    // Using the original SD ID here would fail the notes.sd_id → storage_dirs.id FK when
    // a new profile connects to an existing SD.
    await database.upsertNote({
      id: taskId,
      title: resolvedTitle,
      sdId,
      folderId: crdtMetadata.folderId,
      created: crdtMetadata.created ?? Date.now(),
      modified: crdtMetadata.modified ?? Date.now(),
      deleted: crdtMetadata.deleted ?? false,
      pinned: crdtMetadata.pinned ?? false,
      contentPreview: resolvedPreview,
      contentText,
    });
  }

  const taskRepo = (database as SqliteDatabase).getTaskRepository();
  // Pass database so upsertTaskFromSync also populates note_tags (for smart folder tag filters)
  const syncedTask = await taskRepo.upsertTaskFromSync(
    {
      id: taskId,
      title: resolvedTitle,
      // Always use the local sdId — crdtMetadata.sdId may be from a different profile/device.
      // Using the original SD ID would fail the FK constraint when a new profile connects to
      // an existing SD (the original SD ID won't exist in this profile's storage_dirs).
      sdId,
      folderId: crdtMetadata.folderId,
      created: crdtMetadata.created ?? Date.now(),
      modified: crdtMetadata.modified ?? Date.now(),
      deleted: crdtMetadata.deleted ?? false,
      pinned: crdtMetadata.pinned ?? false,
      contentPreview: resolvedPreview,
      contentText,
      projectId: crdtMetadata.projectId,
      stateId: crdtMetadata.stateId,
      priority: crdtMetadata.priority,
      typeId: crdtMetadata.typeId,
      parentTaskId: crdtMetadata.parentTaskId,
      listPosition: crdtMetadata.listPosition ?? null,
      boardPositions: crdtMetadata.boardPositions ?? null,
      assigneeId: crdtMetadata.assigneeId ?? null,
    },
    database
  );

  // Sync task relationships from CRDT to SQL
  const { blockers, discoveredFrom } = noteDoc.getRelationships();
  await taskRepo.syncRelationshipsFromCRDT(taskId, blockers, discoveredFrom);

  await crdtManager.saveImportSnapshot(sdId, taskId, doc, vectorClock, true);

  // Include full task so UI can add it reactively without re-fetching
  safeBroadcast('task.created', {
    task: syncedTask ?? undefined,
    sdId,
    taskId,
    projectId: crdtMetadata.projectId,
    folderId: crdtMetadata.folderId ?? null,
  });
  if (crdtMetadata.deleted) {
    safeBroadcast('task.deleted', {
      taskId,
      projectId: crdtMetadata.projectId,
      folderId: crdtMetadata.folderId,
    });
  }

  mainLogger.info(`[discoverNewItems] Successfully imported task ${taskId}: "${resolvedTitle}"`);
  return true;
}

/**
 * Discover notes and tasks that exist on disk but not in the database.
 *
 * This handles the case where node A creates items while node B is sleeping.
 * When node B wakes up, the activity sync may timeout waiting for CRDT files to sync.
 * This function scans both notes/ and tasks/ directories and imports any items
 * that weren't discovered via activity sync.
 *
 * @param sdId - Storage directory ID
 * @param sdPath - Path to the storage directory
 * @param database - Database instance
 * @param crdtManager - CRDT manager instance
 * @returns Set of discovered item IDs
 */
export async function discoverNewItems(
  sdId: string,
  sdPath: string,
  database: Database,
  crdtManager: CRDTManager
): Promise<Set<string>> {
  const discoveredItems = new Set<string>();

  try {
    // Scan both notes/ and tasks/ directories
    const noteIds = await scanShardedDirectory(join(sdPath, 'notes'));
    const taskIds = await scanShardedDirectory(join(sdPath, 'tasks'));

    // Build combined list with type annotations
    const diskItems: DiscoveredDiskItem[] = [
      ...noteIds.map((id) => ({ itemId: id, itemType: 'note' as const })),
      ...taskIds.map((id) => ({ itemId: id, itemType: 'task' as const })),
    ];

    mainLogger.debug(
      `[discoverNewItems] Found ${noteIds.length} note + ${taskIds.length} task directories in SD ${sdId}`
    );

    // Build set of deleted item IDs from deletion logs
    const deletedIds = await buildDeletedItemSet(sdPath);
    mainLogger.debug(`[discoverNewItems] Found ${deletedIds.size} deleted items in logs`);

    // Check each item against the database
    let importCount = 0;
    for (const { itemId, itemType } of diskItems) {
      // Skip if we know it was deleted
      if (deletedIds.has(itemId)) {
        mainLogger.debug(`[discoverNewItems] Skipping deleted ${itemType} ${itemId}`);
        continue;
      }

      // Check if item exists in database
      if (itemType === 'task') {
        const taskRepo = (database as SqliteDatabase).getTaskRepository();
        const existingTask = await taskRepo.getTask(itemId);
        if (existingTask) continue;
        // Note: even if a note record exists for this ID, we still need to import
        // it as a task. This handles the "orphan note" case where a task was previously
        // mis-imported as a note (e.g., before task discovery was implemented).
      } else {
        const existingNote = await database.getNote(itemId);
        if (existingNote) continue;
      }

      mainLogger.debug(
        `[discoverNewItems] Discovered new ${itemType} ${itemId}, attempting to import...`
      );

      try {
        const isTaskHint = itemType === 'task';
        const { doc, vectorClock, isTask } = await crdtManager.loadNoteForImport(
          itemId,
          sdId,
          isTaskHint
        );

        try {
          let imported: boolean;
          // Use the disk directory type as primary signal, but also check CRDT metadata
          if (itemType === 'task' || isTask) {
            imported = await importTask(itemId, sdId, doc, vectorClock, database, crdtManager);
          } else {
            imported = await importNote(
              itemId,
              sdId,
              doc,
              vectorClock,
              isTask,
              database,
              crdtManager
            );
          }

          if (imported) {
            discoveredItems.add(itemId);
          }
        } finally {
          doc.destroy();
        }

        importCount++;
        // Force V8 garbage collection every 20 items to prevent major GC pauses
        if (importCount % 20 === 0) {
          if (typeof (global as { gc?: () => void }).gc === 'function') {
            (global as { gc: () => void }).gc();
          }
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      } catch (error: unknown) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        const errorName = error instanceof Error ? error.name : '';
        if (
          (errorMessage.includes('FOREIGN KEY constraint failed') ||
            errorMessage.includes('Project does not exist') ||
            errorMessage.includes('Project states do not exist')) &&
          itemType === 'task'
        ) {
          // Task's parent project hasn't been imported yet. Projects sync in parallel with
          // discovery — by the time all initial syncs complete, the project will be available.
          // index.ts runs a second discoverAllSDs pass after syncs complete to pick these up.
          mainLogger.debug(
            `[discoverNewItems] FK constraint for task ${itemId} (project not yet imported), deferred to post-sync pass [${errorName}: ${errorMessage}]`
          );
        } else {
          mainLogger.error(
            `[discoverNewItems] Failed to import ${itemType} ${itemId}`,
            error instanceof Error ? error : new Error(String(error))
          );
        }
      }
    }

    // If we discovered any items, reload the folder tree to ensure folders are synced
    if (discoveredItems.size > 0) {
      mainLogger.debug(`[discoverNewItems] Reloading folder tree for SD ${sdId}`);
      try {
        const folderTree = await crdtManager.loadFolderTree(sdId);
        const folders = folderTree.getActiveFolders();

        for (const folder of folders) {
          // Override sdId — CRDT may contain the creating instance's sdId
          // which differs from this machine's SD id under cross-machine sync
          await database.upsertFolder({ ...folder, sdId });
        }

        safeBroadcast('folder.updated', { sdId });
      } catch (error) {
        mainLogger.error(
          `[discoverNewItems] Failed to reload folder tree for SD ${sdId}`,
          error instanceof Error ? error : new Error(String(error))
        );
      }
    }

    return discoveredItems;
  } catch (error) {
    mainLogger.error(
      `[discoverNewItems] Error discovering items for SD ${sdId}`,
      error instanceof Error ? error : new Error(String(error))
    );
    return discoveredItems;
  }
}

/**
 * Discover new notes and tasks across all registered storage directories.
 *
 * Designed to run in the background after windows are created, so it does not
 * block the initial render. Errors in individual SDs are caught and logged so
 * one bad SD cannot prevent discovery in the others.
 *
 * @returns Total number of newly discovered items across all SDs
 */
export async function discoverAllSDs(
  sds: Array<{ id: string; path: string }>,
  database: Database,
  crdtManager: CRDTManager
): Promise<number> {
  let total = 0;
  for (const sd of sds) {
    try {
      const discovered = await discoverNewItems(sd.id, sd.path, database, crdtManager);
      if (discovered.size > 0) {
        mainLogger.info(`[discoverAllSDs] Discovered ${discovered.size} items in SD ${sd.id}`);
        total += discovered.size;
      }
    } catch (error: unknown) {
      mainLogger.error(
        `[discoverAllSDs] Failed to discover items in SD ${sd.id}`,
        error instanceof Error ? error : new Error(String(error))
      );
    }
  }
  return total;
}
