/**
 * syncNoteIndexes — Single function for tag/link/taskLink extraction and DB sync
 *
 * Replaces duplicated extraction + diffing logic across 5 call sites:
 * - note-handlers.ts (handleApplyUpdate)
 * - note-edit-handlers.ts (handleUpdateTitle)
 * - sd-watcher-callbacks.ts (new note path)
 * - sd-watcher-callbacks.ts (update note path)
 * - sd-watcher-helpers.ts (reindexTagsForNotes — tags only)
 */

import { extractTags, extractLinks, extractTaskLinks, extractFolderLinks } from '@notecove/shared';

/** Minimal database interface needed by syncNoteIndexes */
export interface NoteIndexDb {
  getTagsForNote(noteId: string): Promise<{ id: string; name: string }[]>;
  getTagByName(name: string): Promise<{ id: string; name: string } | null>;
  createTag(name: string): Promise<{ id: string; name: string }>;
  addTagToNote(noteId: string, tagId: string): Promise<void>;
  removeTagFromNote(noteId: string, tagId: string): Promise<void>;
  getLinksFromNote(noteId: string): Promise<string[]>;
  addLink(sourceNoteId: string, targetNoteId: string): Promise<boolean>;
  removeLink(sourceNoteId: string, targetNoteId: string): Promise<void>;
  getTaskLinksFromNote(noteId: string): Promise<string[]>;
  addTaskLink(sourceNoteId: string, targetTaskId: string): Promise<boolean>;
  removeTaskLink(sourceNoteId: string, targetTaskId: string): Promise<void>;
  getFolderLinksFromNote(noteId: string): Promise<string[]>;
  addFolderLink(sourceNoteId: string, targetFolderId: string): Promise<boolean>;
  removeFolderLink(sourceNoteId: string, targetFolderId: string): Promise<void>;
}

/**
 * Extract tags, links, and task links from note content, then diff against
 * the current database state and apply adds/removes as needed.
 */
export async function syncNoteIndexes(
  db: NoteIndexDb,
  noteId: string,
  contentText: string
): Promise<void> {
  // --- Tags ---
  const tags = extractTags(contentText);
  const existingTags = await db.getTagsForNote(noteId);
  const existingTagsMap = new Map(existingTags.map((t) => [t.name.toLowerCase(), t]));
  const newTagNames = new Set(tags);

  const tagsToRemove = existingTags.filter((tag) => !newTagNames.has(tag.name.toLowerCase()));
  const tagsToAdd = tags.filter((tagName) => !existingTagsMap.has(tagName));

  for (const tag of tagsToRemove) {
    await db.removeTagFromNote(noteId, tag.id);
  }
  for (const tagName of tagsToAdd) {
    let tag = await db.getTagByName(tagName);
    if (!tag) {
      tag = await db.createTag(tagName);
    }
    await db.addTagToNote(noteId, tag.id);
  }

  // --- Inter-note links ---
  const links = extractLinks(contentText);
  const existingLinks = await db.getLinksFromNote(noteId);
  const existingLinksSet = new Set(existingLinks);
  const newLinksSet = new Set(links);

  const linksToRemove = existingLinks.filter((linkId) => !newLinksSet.has(linkId));
  const linksToAdd = links.filter((linkId) => !existingLinksSet.has(linkId));

  for (const linkId of linksToRemove) {
    await db.removeLink(noteId, linkId);
  }
  for (const linkId of linksToAdd) {
    await db.addLink(noteId, linkId);
  }

  // --- Task links ---
  const taskLinks = extractTaskLinks(contentText);
  const existingTaskLinks = await db.getTaskLinksFromNote(noteId);
  const existingTaskLinksSet = new Set(existingTaskLinks);
  const newTaskLinksSet = new Set(taskLinks);

  const taskLinksToRemove = existingTaskLinks.filter((id) => !newTaskLinksSet.has(id));
  const taskLinksToAdd = taskLinks.filter((id) => !existingTaskLinksSet.has(id));

  for (const taskId of taskLinksToRemove) {
    await db.removeTaskLink(noteId, taskId);
  }
  for (const taskId of taskLinksToAdd) {
    await db.addTaskLink(noteId, taskId);
  }

  // --- Folder links ---
  const folderLinks = extractFolderLinks(contentText);
  const existingFolderLinks = await db.getFolderLinksFromNote(noteId);
  const existingFolderLinksSet = new Set(existingFolderLinks);
  const newFolderLinksSet = new Set(folderLinks);

  const folderLinksToRemove = existingFolderLinks.filter((id) => !newFolderLinksSet.has(id));
  const folderLinksToAdd = folderLinks.filter((id) => !existingFolderLinksSet.has(id));

  for (const folderId of folderLinksToRemove) {
    await db.removeFolderLink(noteId, folderId);
  }
  for (const folderId of folderLinksToAdd) {
    await db.addFolderLink(noteId, folderId);
  }
}
