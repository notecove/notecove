import type { NoteMetadata, FolderData, UserInfo, EntityId } from '../types.js';

describe('Types', () => {
  describe('NoteMetadata', () => {
    it('should accept valid note metadata', () => {
      const note: NoteMetadata = {
        id: 'note-123' as EntityId,
        created: Date.now(),
        modified: Date.now(),
        sdId: 'sd-123' as EntityId,
        folderId: 'folder-456' as EntityId,
        deleted: false,
        pinned: false,
        isTask: false,
        title: null,
        projectId: null,
        stateId: null,
        priority: null,
        typeId: null,
        parentTaskId: null,
        boardPositions: null,
        listPosition: null,
        folderListPosition: null,
        assigneeId: null,
      };

      expect(note.id).toBe('note-123');
      expect(note.deleted).toBe(false);
    });

    it('should accept null folderId for orphan notes', () => {
      const orphanNote: NoteMetadata = {
        id: 'note-789' as EntityId,
        created: Date.now(),
        modified: Date.now(),
        sdId: 'sd-123' as EntityId,
        folderId: null,
        deleted: false,
        pinned: false,
        isTask: false,
        title: null,
        projectId: null,
        stateId: null,
        priority: null,
        typeId: null,
        parentTaskId: null,
        boardPositions: null,
        listPosition: null,
        folderListPosition: null,
        assigneeId: null,
      };

      expect(orphanNote.folderId).toBeNull();
    });
  });

  describe('FolderData', () => {
    it('should accept valid folder data', () => {
      const folder: FolderData = {
        id: 'folder-123' as EntityId,
        name: 'My Folder',
        parentId: null,
        sdId: 'sd-456' as EntityId,
        order: 0,
        deleted: false,
      };

      expect(folder.name).toBe('My Folder');
      expect(folder.parentId).toBeNull();
    });

    it('should accept nested folder with parentId', () => {
      const nestedFolder: FolderData = {
        id: 'folder-child' as EntityId,
        name: 'Nested',
        parentId: 'folder-parent' as EntityId,
        sdId: 'sd-456' as EntityId,
        order: 1,
        deleted: false,
      };

      expect(nestedFolder.parentId).toBe('folder-parent');
    });
  });

  describe('UserInfo', () => {
    it('should accept valid user info', () => {
      const user: UserInfo = {
        userId: 'user-123' as EntityId,
        username: 'testuser',
        timestamp: Date.now(),
      };

      expect(user.username).toBe('testuser');
      expect(typeof user.timestamp).toBe('number');
    });
  });
});
