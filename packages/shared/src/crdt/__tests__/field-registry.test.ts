import * as Y from 'yjs';
import type { NoteMetadata, EntityId } from '../../types.js';
import {
  NOTE_METADATA_FIELDS,
  getMetadataFromMap,
  setMetadataToMap,
  updateMetadataInMap,
  MUTABLE_FIELD_KEYS,
} from '../field-registry.js';

describe('NoteMetadata Field Registry', () => {
  describe('registry completeness', () => {
    it('should cover all keys of NoteMetadata', () => {
      // Build a full NoteMetadata object so we can extract its keys
      const fullMetadata: NoteMetadata = {
        id: 'test-id' as EntityId,
        created: 1000,
        modified: 2000,
        sdId: 'sd-1' as EntityId,
        folderId: 'folder-1' as EntityId,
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
      };

      const interfaceKeys = Object.keys(fullMetadata).sort();
      const registryKeys = NOTE_METADATA_FIELDS.map((f) => f.key).sort();

      expect(registryKeys).toEqual(interfaceKeys);
    });

    it('should have unique keys', () => {
      const keys = NOTE_METADATA_FIELDS.map((f) => f.key);
      const uniqueKeys = new Set(keys);
      expect(uniqueKeys.size).toBe(keys.length);
    });

    it('should mark id and created as immutable', () => {
      const idField = NOTE_METADATA_FIELDS.find((f) => f.key === 'id');
      const createdField = NOTE_METADATA_FIELDS.find((f) => f.key === 'created');

      expect(idField?.immutable).toBe(true);
      expect(createdField?.immutable).toBe(true);
    });

    it('should export MUTABLE_FIELD_KEYS excluding id and created', () => {
      expect(MUTABLE_FIELD_KEYS).not.toContain('id');
      expect(MUTABLE_FIELD_KEYS).not.toContain('created');
      expect(MUTABLE_FIELD_KEYS).toContain('modified');
      expect(MUTABLE_FIELD_KEYS).toContain('folderId');
      expect(MUTABLE_FIELD_KEYS).toContain('deleted');
    });
  });

  describe('setMetadataToMap', () => {
    it('should set all fields from NoteMetadata onto a Y.Map', () => {
      const doc = new Y.Doc();
      const map = doc.getMap('metadata') as Y.Map<unknown>;

      const meta: NoteMetadata = {
        id: 'note-123' as EntityId,
        created: 1000,
        modified: 2000,
        sdId: 'sd-abc' as EntityId,
        folderId: 'folder-456' as EntityId,
        deleted: false,
        pinned: true,
        isTask: true,
        title: 'Test Task',
        projectId: 'proj-1' as EntityId,
        stateId: 'state-1',
        priority: 3,
        typeId: 'type-1',
        parentTaskId: 'parent-1' as EntityId,
        boardPositions: { 'board-1': { columnId: 'col-1', position: 512 } },
        listPosition: 'aaa',
        folderListPosition: null,
        assigneeId: 'claude',
      };

      doc.transact(() => {
        setMetadataToMap(map, meta);
      });

      // Verify all fields were set
      expect(map.get('id')).toBe('note-123');
      expect(map.get('created')).toBe(1000);
      expect(map.get('modified')).toBe(2000);
      expect(map.get('sdId')).toBe('sd-abc');
      expect(map.get('folderId')).toBe('folder-456');
      expect(map.get('deleted')).toBe(false);
      expect(map.get('pinned')).toBe(true);
      expect(map.get('isTask')).toBe(true);
      expect(map.get('title')).toBe('Test Task');
      expect(map.get('projectId')).toBe('proj-1');
      expect(map.get('stateId')).toBe('state-1');
      expect(map.get('priority')).toBe(3);
      expect(map.get('typeId')).toBe('type-1');
      expect(map.get('parentTaskId')).toBe('parent-1');
      expect(map.get('boardPositions')).toEqual({
        'board-1': { columnId: 'col-1', position: 512 },
      });
      expect(map.get('listPosition')).toBe('aaa');
      expect(map.get('assigneeId')).toBe('claude');

      doc.destroy();
    });
  });

  describe('getMetadataFromMap', () => {
    it('should read all fields from a Y.Map and produce NoteMetadata', () => {
      const doc = new Y.Doc();
      const map = doc.getMap('metadata') as Y.Map<unknown>;

      const meta: NoteMetadata = {
        id: 'note-123' as EntityId,
        created: 1000,
        modified: 2000,
        sdId: 'sd-abc' as EntityId,
        folderId: 'folder-456' as EntityId,
        deleted: false,
        pinned: true,
        isTask: true,
        title: 'Test Task',
        projectId: 'proj-1' as EntityId,
        stateId: 'state-1',
        priority: 3,
        typeId: 'type-1',
        typeIds: [],
        parentTaskId: 'parent-1' as EntityId,
        boardPositions: { 'board-1': { columnId: 'col-1', position: 512 } },
        listPosition: 'aaa',
        folderListPosition: null,
        assigneeId: '@drew',
      };

      doc.transact(() => {
        setMetadataToMap(map, meta);
      });

      const result = getMetadataFromMap(map);

      expect(result).toEqual(meta);

      doc.destroy();
    });

    it('should provide defaults for missing optional fields', () => {
      const doc = new Y.Doc();
      const map = doc.getMap('metadata') as Y.Map<unknown>;

      // Only set required fields
      doc.transact(() => {
        map.set('id', 'note-123');
        map.set('sdId', 'sd-abc');
      });

      const result = getMetadataFromMap(map);

      // Required fields present
      expect(result.id).toBe('note-123');
      expect(result.sdId).toBe('sd-abc');

      // Timestamp fields default to current time
      expect(result.created).toBeGreaterThan(0);
      expect(result.modified).toBeGreaterThan(0);

      // Boolean fields default to false
      expect(result.deleted).toBe(false);
      expect(result.pinned).toBe(false);
      expect(result.isTask).toBe(false);

      // Nullable fields default to null
      expect(result.folderId).toBeNull();
      expect(result.title).toBeNull();
      expect(result.projectId).toBeNull();
      expect(result.stateId).toBeNull();
      expect(result.priority).toBeNull();
      expect(result.typeId).toBeNull();
      expect(result.typeIds).toEqual([]);
      expect(result.parentTaskId).toBeNull();
      expect(result.boardPositions).toBeNull();
      expect(result.listPosition).toBeNull();
      expect(result.assigneeId).toBeNull();

      doc.destroy();
    });
  });

  describe('updateMetadataInMap', () => {
    it('should only update provided fields', () => {
      const doc = new Y.Doc();
      const map = doc.getMap('metadata') as Y.Map<unknown>;

      const meta: NoteMetadata = {
        id: 'note-123' as EntityId,
        created: 1000,
        modified: 2000,
        sdId: 'sd-abc' as EntityId,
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

      doc.transact(() => {
        setMetadataToMap(map, meta);
      });

      // Update only folderId and modified
      doc.transact(() => {
        updateMetadataInMap(map, {
          folderId: 'new-folder' as EntityId,
          modified: 3000,
        });
      });

      // Changed fields
      expect(map.get('folderId')).toBe('new-folder');
      expect(map.get('modified')).toBe(3000);

      // Unchanged fields
      expect(map.get('id')).toBe('note-123');
      expect(map.get('created')).toBe(1000);
      expect(map.get('sdId')).toBe('sd-abc');
      expect(map.get('deleted')).toBe(false);
      expect(map.get('pinned')).toBe(false);

      doc.destroy();
    });

    it('should not update immutable fields (id, created)', () => {
      const doc = new Y.Doc();
      const map = doc.getMap('metadata') as Y.Map<unknown>;

      doc.transact(() => {
        map.set('id', 'original-id');
        map.set('created', 1000);
      });

      // These should be ignored since id and created are immutable
      doc.transact(() => {
        updateMetadataInMap(map, {
          modified: 5000,
        } as Partial<Omit<NoteMetadata, 'id' | 'created'>>);
      });

      expect(map.get('id')).toBe('original-id');
      expect(map.get('created')).toBe(1000);
      expect(map.get('modified')).toBe(5000);

      doc.destroy();
    });

    it('should handle updating all task-specific fields', () => {
      const doc = new Y.Doc();
      const map = doc.getMap('metadata') as Y.Map<unknown>;

      const meta: NoteMetadata = {
        id: 'note-123' as EntityId,
        created: 1000,
        modified: 2000,
        sdId: 'sd-abc' as EntityId,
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

      doc.transact(() => {
        setMetadataToMap(map, meta);
      });

      // Convert to task with all fields
      doc.transact(() => {
        updateMetadataInMap(map, {
          isTask: true,
          title: 'My Task',
          projectId: 'proj-1' as EntityId,
          stateId: 'state-1',
          priority: 2,
          typeId: 'type-1',
          parentTaskId: 'parent-1' as EntityId,
          boardPositions: { b1: { columnId: 'c1', position: 100 } },
          listPosition: 'bbb',
          modified: 3000,
          assigneeId: 'claude',
        });
      });

      const result = getMetadataFromMap(map);
      expect(result.isTask).toBe(true);
      expect(result.title).toBe('My Task');
      expect(result.projectId).toBe('proj-1');
      expect(result.stateId).toBe('state-1');
      expect(result.priority).toBe(2);
      expect(result.typeId).toBe('type-1');
      expect(result.parentTaskId).toBe('parent-1');
      expect(result.boardPositions).toEqual({ b1: { columnId: 'c1', position: 100 } });
      expect(result.listPosition).toBe('bbb');
      expect(result.modified).toBe(3000);
      expect(result.assigneeId).toBe('claude');

      doc.destroy();
    });
  });

  describe('round-trip', () => {
    it('should produce identical metadata after set → get round-trip', () => {
      const doc = new Y.Doc();
      const map = doc.getMap('metadata') as Y.Map<unknown>;

      const meta: NoteMetadata = {
        id: 'note-roundtrip' as EntityId,
        created: 1234567890,
        modified: 1234567890,
        sdId: 'sd-roundtrip' as EntityId,
        folderId: 'folder-rt' as EntityId,
        deleted: true,
        pinned: true,
        isTask: true,
        title: 'Round Trip Task',
        projectId: 'proj-rt' as EntityId,
        stateId: 'state-rt',
        priority: 5,
        typeId: 'type-rt',
        typeIds: [],
        parentTaskId: 'parent-rt' as EntityId,
        boardPositions: {
          'board-1': { columnId: 'col-a', position: 100 },
          'board-2': { columnId: 'col-b', position: 200 },
        },
        listPosition: 'zzz',
        folderListPosition: null,
        assigneeId: '@drew',
      };

      doc.transact(() => {
        setMetadataToMap(map, meta);
      });

      const result = getMetadataFromMap(map);
      expect(result).toEqual(meta);

      doc.destroy();
    });

    it('should produce identical metadata with null fields after round-trip', () => {
      const doc = new Y.Doc();
      const map = doc.getMap('metadata') as Y.Map<unknown>;

      const meta: NoteMetadata = {
        id: 'note-null' as EntityId,
        created: 1000,
        modified: 2000,
        sdId: 'sd-null' as EntityId,
        folderId: null,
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
      };

      doc.transact(() => {
        setMetadataToMap(map, meta);
      });

      const result = getMetadataFromMap(map);
      expect(result).toEqual(meta);

      doc.destroy();
    });
  });

  describe('CRDT sync behavior', () => {
    it('should work correctly after CRDT sync between two docs', () => {
      const doc1 = new Y.Doc();
      const doc2 = new Y.Doc();
      const map1 = doc1.getMap('metadata') as Y.Map<unknown>;

      const meta: NoteMetadata = {
        id: 'note-sync' as EntityId,
        created: 1000,
        modified: 2000,
        sdId: 'sd-sync' as EntityId,
        folderId: 'folder-sync' as EntityId,
        deleted: false,
        pinned: true,
        isTask: true,
        title: 'Synced Task',
        projectId: 'proj-sync' as EntityId,
        stateId: 'state-sync',
        priority: 4,
        typeId: 'type-sync',
        typeIds: [],
        parentTaskId: null,
        boardPositions: null,
        listPosition: 'abc',
        folderListPosition: null,
        assigneeId: 'claude',
      };

      doc1.transact(() => {
        setMetadataToMap(map1, meta);
      });

      // Sync to doc2
      const update = Y.encodeStateAsUpdate(doc1);
      Y.applyUpdate(doc2, update);

      const map2 = doc2.getMap('metadata') as Y.Map<unknown>;
      const result = getMetadataFromMap(map2);

      expect(result).toEqual(meta);

      doc1.destroy();
      doc2.destroy();
    });
  });
});
