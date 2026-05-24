import { NoteDoc } from '../note-doc.js';
import type { NoteMetadata, EntityId } from '../../types.js';

describe('NoteDoc', () => {
  const noteId = 'test-note-123' as EntityId;
  const mockMetadata: NoteMetadata = {
    id: noteId,
    created: 1234567890,
    modified: 1234567890,
    folderId: 'folder-456' as EntityId,
    deleted: false,
  };

  afterEach(() => {
    // Clean up any resources
  });

  describe('constructor', () => {
    it('should create a new NoteDoc with correct GUID', () => {
      const noteDoc = new NoteDoc(noteId);

      expect(noteDoc.doc.guid).toBe(noteId);
      expect(noteDoc.metadata).toBeDefined();
      expect(noteDoc.content).toBeDefined();

      noteDoc.destroy();
    });
  });

  describe('initializeNote', () => {
    it('should initialize note with metadata', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(mockMetadata);

      const meta = noteDoc.getMetadata();
      expect(meta.id).toBe(noteId);
      expect(meta.created).toBe(1234567890);
      expect(meta.modified).toBe(1234567890);
      expect(meta.folderId).toBe('folder-456');
      expect(meta.deleted).toBe(false);

      noteDoc.destroy();
    });

    it('should handle null folderId for orphan notes', () => {
      const noteDoc = new NoteDoc(noteId);
      const orphanMetadata: NoteMetadata = {
        ...mockMetadata,
        folderId: null,
      };
      noteDoc.initializeNote(orphanMetadata);

      const meta = noteDoc.getMetadata();
      expect(meta.folderId).toBeNull();

      noteDoc.destroy();
    });
  });

  describe('updateMetadata', () => {
    it('should update modified timestamp', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(mockMetadata);

      const newModified = Date.now();
      noteDoc.updateMetadata({ modified: newModified });

      const meta = noteDoc.getMetadata();
      expect(meta.modified).toBe(newModified);

      noteDoc.destroy();
    });

    it('should update folderId when moving note', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(mockMetadata);

      const newFolderId = 'folder-789' as EntityId;
      noteDoc.updateMetadata({ folderId: newFolderId });

      const meta = noteDoc.getMetadata();
      expect(meta.folderId).toBe(newFolderId);

      noteDoc.destroy();
    });

    it('should update deleted flag', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(mockMetadata);

      noteDoc.updateMetadata({ deleted: true });

      const meta = noteDoc.getMetadata();
      expect(meta.deleted).toBe(true);

      noteDoc.destroy();
    });
  });

  describe('markDeleted', () => {
    it('should mark note as deleted and update modified time', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(mockMetadata);

      const beforeDelete = Date.now();
      noteDoc.markDeleted();
      const afterDelete = Date.now();

      const meta = noteDoc.getMetadata();
      expect(meta.deleted).toBe(true);
      expect(meta.modified).toBeGreaterThanOrEqual(beforeDelete);
      expect(meta.modified).toBeLessThanOrEqual(afterDelete);

      noteDoc.destroy();
    });

    it('should clear folderId when marking deleted (move-vs-delete CRDT convergence)', () => {
      // If instance A moves a note (sets folderId) and instance B deletes it
      // concurrently, after CRDT merge both operations are present. markDeleted
      // must clear folderId so both instances converge to the same state.
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote({ ...mockMetadata, folderId: 'folder-456' as EntityId });

      noteDoc.markDeleted();

      const meta = noteDoc.getMetadata();
      expect(meta.deleted).toBe(true);
      expect(meta.folderId).toBeNull();

      noteDoc.destroy();
    });
  });

  describe('CRDT synchronization', () => {
    it('should encode and apply updates', () => {
      const doc1 = new NoteDoc(noteId);
      doc1.initializeNote(mockMetadata);

      // Encode state from doc1
      const update = doc1.encodeStateAsUpdate();
      expect(update).toBeInstanceOf(Uint8Array);
      expect(update.length).toBeGreaterThan(0);

      // Create doc2 and apply update
      const doc2 = new NoteDoc(noteId);
      doc2.applyUpdate(update);

      // Verify doc2 has same data
      const meta2 = doc2.getMetadata();
      expect(meta2.id).toBe(noteId);
      expect(meta2.created).toBe(mockMetadata.created);
      expect(meta2.folderId).toBe(mockMetadata.folderId);

      doc1.destroy();
      doc2.destroy();
    });

    it('should merge concurrent updates correctly', () => {
      const doc1 = new NoteDoc(noteId);
      const doc2 = new NoteDoc(noteId);

      doc1.initializeNote(mockMetadata);
      const initialUpdate = doc1.encodeStateAsUpdate();
      doc2.applyUpdate(initialUpdate);

      // Make concurrent changes
      doc1.updateMetadata({ folderId: 'folder-111' as EntityId });
      doc2.updateMetadata({ deleted: true });

      // Sync bidirectionally
      const update1 = doc1.encodeStateAsUpdate();
      const update2 = doc2.encodeStateAsUpdate();

      doc1.applyUpdate(update2);
      doc2.applyUpdate(update1);

      // Both should converge to same state
      const meta1 = doc1.getMetadata();
      const meta2 = doc2.getMetadata();

      expect(meta1.folderId).toBe('folder-111');
      expect(meta1.deleted).toBe(true);
      expect(meta2.folderId).toBe('folder-111');
      expect(meta2.deleted).toBe(true);

      doc1.destroy();
      doc2.destroy();
    });
  });

  describe('fromUpdate', () => {
    it('should create NoteDoc from existing update', () => {
      const doc1 = new NoteDoc(noteId);
      doc1.initializeNote(mockMetadata);
      const update = doc1.encodeStateAsUpdate();

      const doc2 = NoteDoc.fromUpdate(noteId, update);
      const meta = doc2.getMetadata();

      expect(meta.id).toBe(noteId);
      expect(meta.created).toBe(mockMetadata.created);

      doc1.destroy();
      doc2.destroy();
    });
  });

  describe('Y.Doc update events (cross-instance sync behavior)', () => {
    it('should emit update event when initializeNote is called', () => {
      const noteDoc = new NoteDoc(noteId);
      const updates: Uint8Array[] = [];

      // Set up listener BEFORE calling initializeNote
      noteDoc.doc.on('update', (update: Uint8Array) => {
        updates.push(update);
      });

      // This simulates what happens in handleCreateNote:
      // 1. loadNote() sets up the listener
      // 2. initializeNote() is called
      noteDoc.initializeNote(mockMetadata);

      // The update event should have fired synchronously
      expect(updates.length).toBe(1);
      expect(updates[0]).toBeInstanceOf(Uint8Array);
      expect(updates[0].length).toBeGreaterThan(0);

      noteDoc.destroy();
    });

    it('should emit update event when updateMetadata is called', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(mockMetadata);

      const updates: Uint8Array[] = [];
      noteDoc.doc.on('update', (update: Uint8Array) => {
        updates.push(update);
      });

      noteDoc.updateMetadata({ folderId: 'new-folder' as EntityId });

      expect(updates.length).toBe(1);
      expect(updates[0]).toBeInstanceOf(Uint8Array);

      noteDoc.destroy();
    });

    it('should emit update event when markDeleted is called', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(mockMetadata);

      const updates: Uint8Array[] = [];
      noteDoc.doc.on('update', (update: Uint8Array) => {
        updates.push(update);
      });

      noteDoc.markDeleted();

      expect(updates.length).toBe(1);
      expect(updates[0]).toBeInstanceOf(Uint8Array);

      noteDoc.destroy();
    });

    it('should allow another NoteDoc to sync from update event', () => {
      const noteDoc1 = new NoteDoc(noteId);
      const noteDoc2 = new NoteDoc(noteId);

      // Set up listener to capture update
      let capturedUpdate: Uint8Array | null = null;
      noteDoc1.doc.on('update', (update: Uint8Array) => {
        capturedUpdate = update;
      });

      // Initialize note (simulates note creation)
      noteDoc1.initializeNote(mockMetadata);

      // The update should have been captured
      expect(capturedUpdate).not.toBeNull();

      // Apply to second doc (simulates cross-instance sync)
      noteDoc2.applyUpdate(capturedUpdate!);

      // Second doc should have the metadata
      const meta2 = noteDoc2.getMetadata();
      expect(meta2.id).toBe(noteId);
      expect(meta2.created).toBe(mockMetadata.created);
      expect(meta2.folderId).toBe(mockMetadata.folderId);
      expect(meta2.deleted).toBe(false);

      noteDoc1.destroy();
      noteDoc2.destroy();
    });
  });

  describe('concurrent content edits', () => {
    it('should merge concurrent text insertions without duplication', () => {
      const doc1 = new NoteDoc(noteId);
      const doc2 = new NoteDoc(noteId);

      // Initialize both docs with same starting state
      doc1.initializeNote(mockMetadata);
      const initialUpdate = doc1.encodeStateAsUpdate();
      doc2.applyUpdate(initialUpdate);

      // Both should start with an empty paragraph
      expect(doc1.content.length).toBe(1);
      expect(doc2.content.length).toBe(1);

      // Client 1: Insert text "Hello" into the paragraph
      doc1.doc.transact(() => {
        const para = doc1.content.get(0) as import('yjs').XmlElement;
        const text = new (require('yjs').XmlText)();
        text.insert(0, 'Hello');
        para.insert(0, [text]);
      });

      // Client 2: Insert text "World" into the paragraph (before syncing)
      doc2.doc.transact(() => {
        const para = doc2.content.get(0) as import('yjs').XmlElement;
        const text = new (require('yjs').XmlText)();
        text.insert(0, 'World');
        para.insert(0, [text]);
      });

      // Sync bidirectionally
      const update1 = doc1.encodeStateAsUpdate();
      const update2 = doc2.encodeStateAsUpdate();

      doc1.applyUpdate(update2);
      doc2.applyUpdate(update1);

      // Both should converge to same state
      const content1 = doc1.content.toJSON();
      const content2 = doc2.content.toJSON();

      console.log('Doc1 content after merge:', JSON.stringify(content1, null, 2));
      console.log('Doc2 content after merge:', JSON.stringify(content2, null, 2));

      // They should be identical
      expect(content1).toEqual(content2);

      // The paragraph should have both texts (order determined by client IDs)
      const para1 = doc1.content.get(0) as import('yjs').XmlElement;
      console.log('Paragraph children count:', para1.length);

      doc1.destroy();
      doc2.destroy();
    });

    it('should handle concurrent paragraph insertions', () => {
      const doc1 = new NoteDoc(noteId);
      const doc2 = new NoteDoc(noteId);

      // Initialize both docs
      doc1.initializeNote(mockMetadata);
      const initialUpdate = doc1.encodeStateAsUpdate();
      doc2.applyUpdate(initialUpdate);

      // Client 1: Add a second paragraph with "First addition"
      doc1.doc.transact(() => {
        const para = new (require('yjs').XmlElement)('paragraph');
        const text = new (require('yjs').XmlText)();
        text.insert(0, 'First addition');
        para.insert(0, [text]);
        doc1.content.insert(1, [para]);
      });

      // Client 2: Add a second paragraph with "Second addition" (before syncing)
      doc2.doc.transact(() => {
        const para = new (require('yjs').XmlElement)('paragraph');
        const text = new (require('yjs').XmlText)();
        text.insert(0, 'Second addition');
        para.insert(0, [text]);
        doc2.content.insert(1, [para]);
      });

      // Sync bidirectionally
      const update1 = doc1.encodeStateAsUpdate();
      const update2 = doc2.encodeStateAsUpdate();

      doc1.applyUpdate(update2);
      doc2.applyUpdate(update1);

      // Both should converge
      const content1 = doc1.content.toJSON();
      const content2 = doc2.content.toJSON();

      console.log('Doc1 after paragraph merge:', JSON.stringify(content1, null, 2));
      console.log('Doc2 after paragraph merge:', JSON.stringify(content2, null, 2));

      expect(content1).toEqual(content2);

      // Should have 3 paragraphs: initial empty + both additions
      expect(doc1.content.length).toBe(3);

      doc1.destroy();
      doc2.destroy();
    });

    it('should handle editing same paragraph from both clients', () => {
      const doc1 = new NoteDoc(noteId);
      const doc2 = new NoteDoc(noteId);

      // Initialize doc1 with some content
      doc1.initializeNote(mockMetadata);
      doc1.doc.transact(() => {
        const para = doc1.content.get(0) as import('yjs').XmlElement;
        const text = new (require('yjs').XmlText)();
        text.insert(0, 'Original text');
        para.insert(0, [text]);
      });

      // Sync to doc2
      const initialUpdate = doc1.encodeStateAsUpdate();
      doc2.applyUpdate(initialUpdate);

      // Verify both have same content
      expect(doc1.content.toJSON()).toEqual(doc2.content.toJSON());

      // Client 1: Append " from client 1"
      doc1.doc.transact(() => {
        const para = doc1.content.get(0) as import('yjs').XmlElement;
        const text = para.get(0) as import('yjs').XmlText;
        text.insert(text.length, ' from client 1');
      });

      // Client 2: Append " from client 2" (before syncing)
      doc2.doc.transact(() => {
        const para = doc2.content.get(0) as import('yjs').XmlElement;
        const text = para.get(0) as import('yjs').XmlText;
        text.insert(text.length, ' from client 2');
      });

      // Sync bidirectionally
      const update1 = doc1.encodeStateAsUpdate();
      const update2 = doc2.encodeStateAsUpdate();

      doc1.applyUpdate(update2);
      doc2.applyUpdate(update1);

      // Both should converge
      const content1 = doc1.content.toJSON();
      const content2 = doc2.content.toJSON();

      console.log('Doc1 after same-paragraph edit:', JSON.stringify(content1, null, 2));
      console.log('Doc2 after same-paragraph edit:', JSON.stringify(content2, null, 2));

      expect(content1).toEqual(content2);

      // Check the merged text
      const para = doc1.content.get(0) as import('yjs').XmlElement;
      const text = para.get(0) as import('yjs').XmlText;
      console.log('Merged text:', text.toString());

      // Should contain both additions (order by client ID)
      expect(text.toString()).toContain('Original text');
      expect(text.toString()).toContain('from client 1');
      expect(text.toString()).toContain('from client 2');

      doc1.destroy();
      doc2.destroy();
    });
  });

  describe('hasMetadata', () => {
    it('should return true when all required metadata fields exist', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(mockMetadata);

      expect(noteDoc.hasMetadata()).toBe(true);

      noteDoc.destroy();
    });

    it('should return false when metadata is not initialized', () => {
      const noteDoc = new NoteDoc(noteId);

      expect(noteDoc.hasMetadata()).toBe(false);

      noteDoc.destroy();
    });
  });

  describe('task-specific metadata fields', () => {
    it('should update isTask field', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(mockMetadata);

      noteDoc.updateMetadata({ isTask: true, modified: Date.now() });

      const meta = noteDoc.getMetadata();
      expect(meta.isTask).toBe(true);

      noteDoc.destroy();
    });

    it('should update projectId field', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(mockMetadata);

      const projectId = 'project-123' as EntityId;
      noteDoc.updateMetadata({ projectId, modified: Date.now() });

      const meta = noteDoc.getMetadata();
      expect(meta.projectId).toBe(projectId);

      noteDoc.destroy();
    });

    it('should update stateId field', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(mockMetadata);

      const stateId = 'state-456' as EntityId;
      noteDoc.updateMetadata({ stateId, modified: Date.now() });

      const meta = noteDoc.getMetadata();
      expect(meta.stateId).toBe(stateId);

      noteDoc.destroy();
    });

    it('should update priority field', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(mockMetadata);

      noteDoc.updateMetadata({ priority: 5, modified: Date.now() });

      const meta = noteDoc.getMetadata();
      expect(meta.priority).toBe(5);

      noteDoc.destroy();
    });

    it('should update typeId field', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(mockMetadata);

      const typeId = 'type-789' as EntityId;
      noteDoc.updateMetadata({ typeId, modified: Date.now() });

      const meta = noteDoc.getMetadata();
      expect(meta.typeId).toBe(typeId);

      noteDoc.destroy();
    });

    it('should default typeIds to empty array', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(mockMetadata);

      const meta = noteDoc.getMetadata();
      expect(meta.typeIds).toEqual([]);

      noteDoc.destroy();
    });

    it('should update typeIds to an array of type IDs', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(mockMetadata);

      const typeIds = ['type-bug', 'type-quality'] as EntityId[];
      noteDoc.updateMetadata({ typeIds, modified: Date.now() });

      const meta = noteDoc.getMetadata();
      expect(meta.typeIds).toEqual(['type-bug', 'type-quality']);

      noteDoc.destroy();
    });

    it('should persist typeIds across serialize/deserialize', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(mockMetadata);
      noteDoc.updateMetadata({
        typeIds: ['type-desktop', 'type-feature'] as EntityId[],
        modified: Date.now(),
      });

      // Serialize and restore
      const update = noteDoc.encodeStateAsUpdate();
      const noteDoc2 = new NoteDoc(noteId);
      noteDoc2.applyUpdate(update);

      expect(noteDoc2.getMetadata().typeIds).toEqual(['type-desktop', 'type-feature']);

      noteDoc.destroy();
      noteDoc2.destroy();
    });

    it('should update parentTaskId field', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(mockMetadata);

      const parentTaskId = 'parent-task-123' as EntityId;
      noteDoc.updateMetadata({ parentTaskId, modified: Date.now() });

      const meta = noteDoc.getMetadata();
      expect(meta.parentTaskId).toBe(parentTaskId);

      noteDoc.destroy();
    });

    it('should update boardPositions field', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(mockMetadata);

      const boardPositions = {
        'board-1': { columnId: 'col-1', position: 512 },
        'board-2': { columnId: 'col-2', position: 1024 },
      };
      noteDoc.updateMetadata({ boardPositions, modified: Date.now() });

      const meta = noteDoc.getMetadata();
      expect(meta.boardPositions).toEqual(boardPositions);

      noteDoc.destroy();
    });

    it('should update pinned field', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(mockMetadata);

      noteDoc.updateMetadata({ pinned: true, modified: Date.now() });

      const meta = noteDoc.getMetadata();
      expect(meta.pinned).toBe(true);

      noteDoc.destroy();
    });

    it('should update sdId field', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(mockMetadata);

      const newSdId = 'new-sd-123';
      noteDoc.updateMetadata({ sdId: newSdId, modified: Date.now() });

      const meta = noteDoc.getMetadata();
      expect(meta.sdId).toBe(newSdId);

      noteDoc.destroy();
    });
  });

  describe('updateBoardPosition', () => {
    it('should add a board position', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(mockMetadata);

      noteDoc.updateBoardPosition('board-1', { columnId: 'col-1', position: 512 });

      const meta = noteDoc.getMetadata();
      expect(meta.boardPositions).toEqual({
        'board-1': { columnId: 'col-1', position: 512 },
      });

      noteDoc.destroy();
    });

    it('should update an existing board position', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(mockMetadata);

      noteDoc.updateBoardPosition('board-1', { columnId: 'col-1', position: 512 });
      noteDoc.updateBoardPosition('board-1', { columnId: 'col-2', position: 1024 });

      const meta = noteDoc.getMetadata();
      expect(meta.boardPositions).toEqual({
        'board-1': { columnId: 'col-2', position: 1024 },
      });

      noteDoc.destroy();
    });

    it('should add multiple board positions', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(mockMetadata);

      noteDoc.updateBoardPosition('board-1', { columnId: 'col-1', position: 512 });
      noteDoc.updateBoardPosition('board-2', { columnId: 'col-2', position: 1024 });

      const meta = noteDoc.getMetadata();
      expect(meta.boardPositions).toEqual({
        'board-1': { columnId: 'col-1', position: 512 },
        'board-2': { columnId: 'col-2', position: 1024 },
      });

      noteDoc.destroy();
    });

    it('should remove a board position when set to null', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(mockMetadata);

      noteDoc.updateBoardPosition('board-1', { columnId: 'col-1', position: 512 });
      noteDoc.updateBoardPosition('board-2', { columnId: 'col-2', position: 1024 });
      noteDoc.updateBoardPosition('board-1', null);

      const meta = noteDoc.getMetadata();
      expect(meta.boardPositions).toEqual({
        'board-2': { columnId: 'col-2', position: 1024 },
      });

      noteDoc.destroy();
    });

    it('should set boardPositions to null when removing last position', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(mockMetadata);

      noteDoc.updateBoardPosition('board-1', { columnId: 'col-1', position: 512 });
      noteDoc.updateBoardPosition('board-1', null);

      const meta = noteDoc.getMetadata();
      expect(meta.boardPositions).toBeNull();

      noteDoc.destroy();
    });

    it('should handle removing position when none exist', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(mockMetadata);

      // Should not throw
      noteDoc.updateBoardPosition('board-1', null);

      const meta = noteDoc.getMetadata();
      expect(meta.boardPositions).toBeNull();

      noteDoc.destroy();
    });
  });

  describe('task relationships', () => {
    const taskMetadata: NoteMetadata = {
      ...mockMetadata,
      isTask: true,
      projectId: 'project-123' as EntityId,
      stateId: 'state-456',
      priority: 3,
      typeId: null,
      parentTaskId: null,
      boardPositions: null,
    };

    it('should initialize relationships map when creating a task', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(taskMetadata);

      // Relationships map should exist
      const relationships = noteDoc.relationships;
      expect(relationships).toBeDefined();
      expect(relationships.has('blockers')).toBe(true);
      expect(relationships.has('discoveredFrom')).toBe(true);

      // Arrays should be empty initially
      const { blockers, discoveredFrom } = noteDoc.getRelationships();
      expect(blockers).toEqual([]);
      expect(discoveredFrom).toEqual([]);

      noteDoc.destroy();
    });

    it('should not initialize relationships map for regular notes', () => {
      const regularNoteMetadata: NoteMetadata = {
        ...mockMetadata,
        isTask: false,
      };
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(regularNoteMetadata);

      // Relationships map should not have blockers/discoveredFrom
      const relationships = noteDoc.relationships;
      expect(relationships.has('blockers')).toBe(false);
      expect(relationships.has('discoveredFrom')).toBe(false);

      // getRelationships should return empty arrays for non-tasks
      const { blockers, discoveredFrom } = noteDoc.getRelationships();
      expect(blockers).toEqual([]);
      expect(discoveredFrom).toEqual([]);

      noteDoc.destroy();
    });

    it('should add a blocker task', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(taskMetadata);

      const blockerId = 'blocker-task-123' as EntityId;
      noteDoc.addBlocker(blockerId);

      const { blockers } = noteDoc.getRelationships();
      expect(blockers).toEqual([blockerId]);

      noteDoc.destroy();
    });

    it('should add multiple blockers', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(taskMetadata);

      const blocker1 = 'blocker-1' as EntityId;
      const blocker2 = 'blocker-2' as EntityId;
      noteDoc.addBlocker(blocker1);
      noteDoc.addBlocker(blocker2);

      const { blockers } = noteDoc.getRelationships();
      expect(blockers).toEqual([blocker1, blocker2]);

      noteDoc.destroy();
    });

    it('should not duplicate blockers', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(taskMetadata);

      const blockerId = 'blocker-task-123' as EntityId;
      noteDoc.addBlocker(blockerId);
      noteDoc.addBlocker(blockerId);
      noteDoc.addBlocker(blockerId);

      const { blockers } = noteDoc.getRelationships();
      expect(blockers).toEqual([blockerId]);

      noteDoc.destroy();
    });

    it('should remove a blocker', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(taskMetadata);

      const blocker1 = 'blocker-1' as EntityId;
      const blocker2 = 'blocker-2' as EntityId;
      noteDoc.addBlocker(blocker1);
      noteDoc.addBlocker(blocker2);

      noteDoc.removeBlocker(blocker1);

      const { blockers } = noteDoc.getRelationships();
      expect(blockers).toEqual([blocker2]);

      noteDoc.destroy();
    });

    it('should handle removing non-existent blocker', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(taskMetadata);

      // Should not throw
      noteDoc.removeBlocker('non-existent' as EntityId);

      const { blockers } = noteDoc.getRelationships();
      expect(blockers).toEqual([]);

      noteDoc.destroy();
    });

    it('should add a discoveredFrom task', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(taskMetadata);

      const sourceTaskId = 'source-task-123' as EntityId;
      noteDoc.addDiscoveredFrom(sourceTaskId);

      const { discoveredFrom } = noteDoc.getRelationships();
      expect(discoveredFrom).toEqual([sourceTaskId]);

      noteDoc.destroy();
    });

    it('should add multiple discoveredFrom tasks', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(taskMetadata);

      const source1 = 'source-1' as EntityId;
      const source2 = 'source-2' as EntityId;
      noteDoc.addDiscoveredFrom(source1);
      noteDoc.addDiscoveredFrom(source2);

      const { discoveredFrom } = noteDoc.getRelationships();
      expect(discoveredFrom).toEqual([source1, source2]);

      noteDoc.destroy();
    });

    it('should not duplicate discoveredFrom tasks', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(taskMetadata);

      const sourceTaskId = 'source-task-123' as EntityId;
      noteDoc.addDiscoveredFrom(sourceTaskId);
      noteDoc.addDiscoveredFrom(sourceTaskId);
      noteDoc.addDiscoveredFrom(sourceTaskId);

      const { discoveredFrom } = noteDoc.getRelationships();
      expect(discoveredFrom).toEqual([sourceTaskId]);

      noteDoc.destroy();
    });

    it('should remove a discoveredFrom task', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(taskMetadata);

      const source1 = 'source-1' as EntityId;
      const source2 = 'source-2' as EntityId;
      noteDoc.addDiscoveredFrom(source1);
      noteDoc.addDiscoveredFrom(source2);

      noteDoc.removeDiscoveredFrom(source1);

      const { discoveredFrom } = noteDoc.getRelationships();
      expect(discoveredFrom).toEqual([source2]);

      noteDoc.destroy();
    });

    it('should handle removing non-existent discoveredFrom task', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(taskMetadata);

      // Should not throw
      noteDoc.removeDiscoveredFrom('non-existent' as EntityId);

      const { discoveredFrom } = noteDoc.getRelationships();
      expect(discoveredFrom).toEqual([]);

      noteDoc.destroy();
    });

    it('should sync relationships across instances', () => {
      const doc1 = new NoteDoc(noteId);
      const doc2 = new NoteDoc(noteId);

      // Initialize first doc
      doc1.initializeNote(taskMetadata);
      const initialUpdate = doc1.encodeStateAsUpdate();
      doc2.applyUpdate(initialUpdate);

      // Add relationships in doc1
      const blocker1 = 'blocker-1' as EntityId;
      const blocker2 = 'blocker-2' as EntityId;
      const source1 = 'source-1' as EntityId;
      doc1.addBlocker(blocker1);
      doc1.addBlocker(blocker2);
      doc1.addDiscoveredFrom(source1);

      // Sync to doc2
      const update = doc1.encodeStateAsUpdate();
      doc2.applyUpdate(update);

      // Verify doc2 has the relationships
      const { blockers: blockers2, discoveredFrom: discoveredFrom2 } = doc2.getRelationships();
      expect(blockers2).toEqual([blocker1, blocker2]);
      expect(discoveredFrom2).toEqual([source1]);

      doc1.destroy();
      doc2.destroy();
    });

    it('should merge concurrent relationship additions', () => {
      const doc1 = new NoteDoc(noteId);
      const doc2 = new NoteDoc(noteId);

      // Initialize both docs
      doc1.initializeNote(taskMetadata);
      const initialUpdate = doc1.encodeStateAsUpdate();
      doc2.applyUpdate(initialUpdate);

      // Concurrent additions
      const blocker1 = 'blocker-1' as EntityId;
      const blocker2 = 'blocker-2' as EntityId;
      doc1.addBlocker(blocker1);
      doc2.addBlocker(blocker2);

      // Sync bidirectionally
      const update1 = doc1.encodeStateAsUpdate();
      const update2 = doc2.encodeStateAsUpdate();
      doc1.applyUpdate(update2);
      doc2.applyUpdate(update1);

      // Both should have both blockers
      const { blockers: blockers1 } = doc1.getRelationships();
      const { blockers: blockers2 } = doc2.getRelationships();

      expect(blockers1).toContain(blocker1);
      expect(blockers1).toContain(blocker2);
      expect(blockers2).toContain(blocker1);
      expect(blockers2).toContain(blocker2);
      expect(blockers1).toEqual(blockers2);

      doc1.destroy();
      doc2.destroy();
    });

    it('should handle lazy initialization of relationships', () => {
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote(taskMetadata);

      // Clear relationships (simulate legacy task)
      const relationships = noteDoc.relationships;
      relationships.delete('blockers');
      relationships.delete('discoveredFrom');

      // getRelationships should return empty arrays
      const { blockers, discoveredFrom } = noteDoc.getRelationships();
      expect(blockers).toEqual([]);
      expect(discoveredFrom).toEqual([]);

      // Adding should work even without initialization
      const blockerId = 'blocker-1' as EntityId;
      noteDoc.addBlocker(blockerId);

      // Should have created the array
      const { blockers: newBlockers } = noteDoc.getRelationships();
      expect(newBlockers).toEqual([blockerId]);

      noteDoc.destroy();
    });
  });
});
