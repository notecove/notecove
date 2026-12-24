/**
 * Tests for syncNoteIndexes utility
 */

import { syncNoteIndexes, type NoteIndexDb } from '../sync-note-indexes';

function createMockDb(): NoteIndexDb & {
  tags: Map<string, { noteIds: Set<string>; id: string }>;
  noteTagIds: Map<string, Set<string>>; // noteId -> Set<tagId>
  links: Map<string, Set<string>>; // noteId -> Set<targetNoteId>
  taskLinks: Map<string, Set<string>>; // noteId -> Set<taskId>
  folderLinks: Map<string, Set<string>>; // noteId -> Set<folderId>
} {
  const tags = new Map<string, { noteIds: Set<string>; id: string }>();
  const noteTagIds = new Map<string, Set<string>>();
  const links = new Map<string, Set<string>>();
  const taskLinks = new Map<string, Set<string>>();
  const folderLinks = new Map<string, Set<string>>();
  let tagCounter = 0;

  return {
    tags,
    noteTagIds,
    links,
    taskLinks,
    folderLinks,

    async getTagsForNote(noteId: string) {
      const tagIds = noteTagIds.get(noteId) || new Set();
      const result: { id: string; name: string }[] = [];
      for (const [name, tag] of tags) {
        if (tagIds.has(tag.id)) {
          result.push({ id: tag.id, name });
        }
      }
      return result;
    },

    async getTagByName(name: string) {
      const tag = tags.get(name.toLowerCase());
      return tag ? { id: tag.id, name: name.toLowerCase() } : null;
    },

    async createTag(name: string) {
      const id = `tag-${++tagCounter}`;
      tags.set(name.toLowerCase(), { noteIds: new Set(), id });
      return { id, name: name.toLowerCase() };
    },

    async addTagToNote(noteId: string, tagId: string) {
      if (!noteTagIds.has(noteId)) noteTagIds.set(noteId, new Set());
      noteTagIds.get(noteId)!.add(tagId);
    },

    async removeTagFromNote(noteId: string, tagId: string) {
      noteTagIds.get(noteId)?.delete(tagId);
    },

    async getLinksFromNote(noteId: string) {
      return Array.from(links.get(noteId) || []);
    },

    async addLink(noteId: string, targetNoteId: string) {
      if (!links.has(noteId)) links.set(noteId, new Set());
      links.get(noteId)!.add(targetNoteId);
      return true;
    },

    async removeLink(noteId: string, targetNoteId: string) {
      links.get(noteId)?.delete(targetNoteId);
    },

    async getTaskLinksFromNote(noteId: string) {
      return Array.from(taskLinks.get(noteId) || []);
    },

    async addTaskLink(noteId: string, taskId: string) {
      if (!taskLinks.has(noteId)) taskLinks.set(noteId, new Set());
      taskLinks.get(noteId)!.add(taskId);
      return true;
    },

    async removeTaskLink(noteId: string, taskId: string) {
      taskLinks.get(noteId)?.delete(taskId);
    },

    async getFolderLinksFromNote(noteId: string) {
      return Array.from(folderLinks.get(noteId) || []);
    },

    async addFolderLink(noteId: string, folderId: string) {
      if (!folderLinks.has(noteId)) folderLinks.set(noteId, new Set());
      folderLinks.get(noteId)!.add(folderId);
      return true;
    },

    async removeFolderLink(noteId: string, folderId: string) {
      folderLinks.get(noteId)?.delete(folderId);
    },
  };
}

describe('syncNoteIndexes', () => {
  const noteId = 'note-1';

  describe('tags', () => {
    it('should add new tags', async () => {
      const db = createMockDb();
      await syncNoteIndexes(db, noteId, 'Hello #world #test');

      const tags = await db.getTagsForNote(noteId);
      expect(tags.map((t) => t.name).sort()).toEqual(['test', 'world']);
    });

    it('should remove old tags', async () => {
      const db = createMockDb();
      // Set up existing tags
      await syncNoteIndexes(db, noteId, 'Hello #world #test #old');
      // Now remove #old
      await syncNoteIndexes(db, noteId, 'Hello #world #test');

      const tags = await db.getTagsForNote(noteId);
      expect(tags.map((t) => t.name).sort()).toEqual(['test', 'world']);
    });

    it('should not duplicate existing tags', async () => {
      const db = createMockDb();
      await syncNoteIndexes(db, noteId, 'Hello #world');
      await syncNoteIndexes(db, noteId, 'Hello #world');

      const tags = await db.getTagsForNote(noteId);
      expect(tags).toHaveLength(1);
      expect(tags[0]!.name).toBe('world');
    });

    it('should reuse existing tag records', async () => {
      const db = createMockDb();
      // Create tag on one note
      await syncNoteIndexes(db, 'note-a', 'Hello #shared');
      // Use same tag on another note
      await syncNoteIndexes(db, 'note-b', '#shared tag');

      // Both notes should reference the same tag
      const tagsA = await db.getTagsForNote('note-a');
      const tagsB = await db.getTagsForNote('note-b');
      expect(tagsA[0]!.id).toBe(tagsB[0]!.id);
    });
  });

  describe('links', () => {
    it('should add new links', async () => {
      const db = createMockDb();
      // Use Base32 format IDs (26 lowercase alphanumeric chars)
      await syncNoteIndexes(db, noteId, 'See [[abcdefghijklmnopqrstuvwxyz|My Note]]');

      const links = await db.getLinksFromNote(noteId);
      expect(links).toEqual(['abcdefghijklmnopqrstuvwxyz']);
    });

    it('should remove old links', async () => {
      const db = createMockDb();
      const idA = 'abcdefghijklmnopqrstuvwxyz';
      const idB = 'zyxwvutsrqponmlkjihgfedcba';
      await syncNoteIndexes(db, noteId, `See [[${idA}|A]] and [[${idB}|B]]`);
      await syncNoteIndexes(db, noteId, `See [[${idA}|A]]`);

      const links = await db.getLinksFromNote(noteId);
      expect(links).toEqual([idA]);
    });

    it('should not write when links unchanged', async () => {
      const db = createMockDb();
      const idA = 'abcdefghijklmnopqrstuvwxyz';
      await syncNoteIndexes(db, noteId, `See [[${idA}|A]]`);

      // Spy on addLink/removeLink
      const addSpy = jest.spyOn(db, 'addLink');
      const removeSpy = jest.spyOn(db, 'removeLink');
      await syncNoteIndexes(db, noteId, `See [[${idA}|A]]`);

      expect(addSpy).not.toHaveBeenCalled();
      expect(removeSpy).not.toHaveBeenCalled();
    });
  });

  describe('task links', () => {
    it('should add new task links', async () => {
      const db = createMockDb();
      await syncNoteIndexes(db, noteId, 'Task: [[T:ABCDEFGHIJKLMNOPQRSTUVWXYZ|My Task]]');

      const taskLinks = await db.getTaskLinksFromNote(noteId);
      expect(taskLinks).toEqual(['ABCDEFGHIJKLMNOPQRSTUVWXYZ']);
    });

    it('should remove old task links', async () => {
      const db = createMockDb();
      await syncNoteIndexes(
        db,
        noteId,
        '[[T:ABCDEFGHIJKLMNOPQRSTUVWXYZ|A]] [[T:ZYXWVUTSRQPONMLKJIHGFEDCBA|B]]'
      );
      await syncNoteIndexes(db, noteId, '[[T:ABCDEFGHIJKLMNOPQRSTUVWXYZ|A]]');

      const taskLinks = await db.getTaskLinksFromNote(noteId);
      expect(taskLinks).toEqual(['ABCDEFGHIJKLMNOPQRSTUVWXYZ']);
    });
  });

  describe('folder links', () => {
    const folderId = '7zjn42r72k7cgzy589m7jy7f7f';

    it('should add new folder links', async () => {
      const db = createMockDb();
      await syncNoteIndexes(db, noteId, `See [[F:${folderId}|Work / Projects]]`);

      const links = await db.getFolderLinksFromNote(noteId);
      expect(links).toEqual([folderId]);
    });

    it('should remove old folder links', async () => {
      const db = createMockDb();
      const folderIdB = 'aaaaaaaaaaaaaaaaaaaaaaaaa1';
      await syncNoteIndexes(db, noteId, `[[F:${folderId}|A]] [[F:${folderIdB}|B]]`);
      await syncNoteIndexes(db, noteId, `[[F:${folderId}|A]]`);

      const links = await db.getFolderLinksFromNote(noteId);
      expect(links).toEqual([folderId]);
    });

    it('should not write when folder links unchanged', async () => {
      const db = createMockDb();
      await syncNoteIndexes(db, noteId, `[[F:${folderId}|Work]]`);

      const addSpy = jest.spyOn(db, 'addFolderLink');
      const removeSpy = jest.spyOn(db, 'removeFolderLink');
      await syncNoteIndexes(db, noteId, `[[F:${folderId}|Work]]`);

      expect(addSpy).not.toHaveBeenCalled();
      expect(removeSpy).not.toHaveBeenCalled();
    });
  });

  describe('empty content', () => {
    it('should remove all indexes when content is empty', async () => {
      const db = createMockDb();
      const linkId = 'abcdefghijklmnopqrstuvwxyz';
      const folderId = '7zjn42r72k7cgzy589m7jy7f7f';
      await syncNoteIndexes(
        db,
        noteId,
        `#tag [[${linkId}|Note]] [[T:ABCDEFGHIJKLMNOPQRSTUVWXYZ|Task]] [[F:${folderId}|Work]]`
      );
      await syncNoteIndexes(db, noteId, '');

      expect(await db.getTagsForNote(noteId)).toEqual([]);
      expect(await db.getLinksFromNote(noteId)).toEqual([]);
      expect(await db.getTaskLinksFromNote(noteId)).toEqual([]);
      expect(await db.getFolderLinksFromNote(noteId)).toEqual([]);
    });
  });

  describe('no changes', () => {
    it('should not write when nothing changed', async () => {
      const db = createMockDb();
      const linkId = 'abcdefghijklmnopqrstuvwxyz';
      const folderId = '7zjn42r72k7cgzy589m7jy7f7f';
      const content = `#tag [[${linkId}|Note]] [[T:ABCDEFGHIJKLMNOPQRSTUVWXYZ|Task]] [[F:${folderId}|Work]]`;
      await syncNoteIndexes(db, noteId, content);

      const addTagSpy = jest.spyOn(db, 'addTagToNote');
      const removeTagSpy = jest.spyOn(db, 'removeTagFromNote');
      const addLinkSpy = jest.spyOn(db, 'addLink');
      const removeLinkSpy = jest.spyOn(db, 'removeLink');
      const addTaskLinkSpy = jest.spyOn(db, 'addTaskLink');
      const removeTaskLinkSpy = jest.spyOn(db, 'removeTaskLink');
      const addFolderLinkSpy = jest.spyOn(db, 'addFolderLink');
      const removeFolderLinkSpy = jest.spyOn(db, 'removeFolderLink');

      await syncNoteIndexes(db, noteId, content);

      expect(addTagSpy).not.toHaveBeenCalled();
      expect(removeTagSpy).not.toHaveBeenCalled();
      expect(addLinkSpy).not.toHaveBeenCalled();
      expect(removeLinkSpy).not.toHaveBeenCalled();
      expect(addTaskLinkSpy).not.toHaveBeenCalled();
      expect(removeTaskLinkSpy).not.toHaveBeenCalled();
      expect(addFolderLinkSpy).not.toHaveBeenCalled();
      expect(removeFolderLinkSpy).not.toHaveBeenCalled();
    });
  });
});
