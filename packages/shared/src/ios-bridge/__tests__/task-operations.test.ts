/**
 * Tests for iOS Bridge Task Operations
 */

import * as Y from 'yjs';
import { NoteDoc } from '../../crdt/note-doc.js';
import type { NoteMetadata } from '../../types.js';
import {
  computeTaskSlug,
  extractTaskInfo,
  initializeTask,
  updateTaskTitle,
  updateTaskState,
  updateTaskPriority,
  updateTaskType,
  setTaskParent,
  setTaskPinned,
  addBlockingTask,
  removeBlockingTask,
  addDiscoveredFromTask,
  removeDiscoveredFromTask,
  getTaskRelationships,
} from '../task-operations.js';
import { openNotes } from '../state.js';
import { base64ToUint8Array } from '../utils.js';

describe('Task Bridge Operations', () => {
  const TEST_SD_ID = 'test-sd-123';
  const TEST_TASK_ID = '01hx2y4z6a8b0c2d4e6f8g0h2j';
  const TEST_PROJECT_ID = 'project-abc123';

  beforeEach(() => {
    // Clear any open notes
    openNotes.clear();
  });

  describe('extractTaskInfo', () => {
    it('should handle old-format tasks with missing isTask and id metadata', () => {
      // Old-format tasks (22-char base64url IDs, pre-Crockford migration) may not have
      // isTask or id set in their CRDT metadata map. We must treat missing isTask as true
      // and fall back to the noteId parameter for missing id.
      const OLD_FORMAT_ID = '8lztnlMcQLGbDc5H9GCt8g';
      const noteDoc = new NoteDoc(OLD_FORMAT_ID);
      // Simulate old-format CRDT: set some metadata but NOT isTask or id
      noteDoc.metadata.set('created', 1700000000000);
      noteDoc.metadata.set('modified', 1700000000000);
      noteDoc.metadata.set('projectId', TEST_PROJECT_ID);
      // isTask and id intentionally NOT set
      openNotes.set(OLD_FORMAT_ID, noteDoc);

      // Should not throw "Note is not a task" — missing isTask means it IS a task
      const info = extractTaskInfo(OLD_FORMAT_ID);
      expect(info.isTask).toBe(true);
      // id should fall back to the noteId parameter
      expect(info.id).toBe(OLD_FORMAT_ID);
      expect(info.projectId).toBe(TEST_PROJECT_ID);
    });

    it('should provide defaults for old-format tasks missing created/modified/deleted/pinned', () => {
      // Old-format tasks may have none of the required timestamp/boolean fields set.
      // Swift's JSONDecoder requires non-optional Int64 for created/modified, so we
      // must provide numeric defaults rather than returning undefined.
      const OLD_FORMAT_ID = '8lztnlMcQLGbDc5H9GCt8g';
      const noteDoc = new NoteDoc(OLD_FORMAT_ID);
      // Simulate the most minimal old-format CRDT: only projectId is set
      noteDoc.metadata.set('projectId', TEST_PROJECT_ID);
      // created, modified, deleted, pinned intentionally NOT set
      openNotes.set(OLD_FORMAT_ID, noteDoc);

      const info = extractTaskInfo(OLD_FORMAT_ID);
      // Numeric timestamps must be numbers (not undefined) for Swift JSONDecoder
      expect(typeof info.created).toBe('number');
      expect(typeof info.modified).toBe('number');
      // Booleans must be booleans (not undefined)
      expect(typeof info.deleted).toBe('boolean');
      expect(typeof info.pinned).toBe('boolean');
    });

    it('should still reject notes with explicit isTask=false', () => {
      const noteDoc = new NoteDoc(TEST_TASK_ID);
      noteDoc.metadata.set('isTask', false);
      openNotes.set(TEST_TASK_ID, noteDoc);

      expect(() => extractTaskInfo(TEST_TASK_ID)).toThrow('Note is not a task');
    });

    it('should extract full task info from note CRDT', () => {
      // Create a task note
      const noteDoc = new NoteDoc(TEST_TASK_ID);
      const metadata: NoteMetadata = {
        id: TEST_TASK_ID,
        created: Date.now(),
        modified: Date.now(),
        sdId: TEST_SD_ID,
        folderId: 'folder-1',
        deleted: false,
        pinned: false,
        isTask: true,
        title: 'Test Task',
        projectId: TEST_PROJECT_ID,
        stateId: 'todo',
        priority: 3,
        typeId: 'feature',
        parentTaskId: null,
        boardPositions: null,
        listPosition: null,
      };
      noteDoc.initializeNote(metadata);
      openNotes.set(TEST_TASK_ID, noteDoc);

      // Extract task info
      const taskInfo = extractTaskInfo(TEST_TASK_ID);

      // Verify basic fields
      expect(taskInfo.id).toBe(TEST_TASK_ID);
      expect(taskInfo.title).toBe('Test Task');
      expect(taskInfo.isTask).toBe(true);
      expect(taskInfo.projectId).toBe(TEST_PROJECT_ID);
      expect(taskInfo.stateId).toBe('todo');
      expect(taskInfo.priority).toBe(3);
      expect(taskInfo.typeId).toBe('feature');
      expect(taskInfo.parentTaskId).toBe(null);

      // Verify counts (should be 0 for new task)
      expect(taskInfo.childCount).toBe(0);
      expect(taskInfo.blockerCount).toBe(0);
      expect(taskInfo.totalBlockerCount).toBe(0);
      expect(taskInfo.discoveredFromCount).toBe(0);
    });

    it('should throw error if task is not open', () => {
      expect(() => extractTaskInfo(TEST_TASK_ID)).toThrow(`Note ${TEST_TASK_ID} is not open`);
    });

    it('should throw error if note is not a task', () => {
      // Create a regular note (not a task)
      const noteDoc = new NoteDoc(TEST_TASK_ID);
      const metadata: NoteMetadata = {
        id: TEST_TASK_ID,
        created: Date.now(),
        modified: Date.now(),
        sdId: TEST_SD_ID,
        folderId: 'folder-1',
        deleted: false,
        pinned: false,
        isTask: false,
        title: 'Regular Note',
        projectId: null,
        stateId: null,
        priority: null,
        typeId: null,
        parentTaskId: null,
        boardPositions: null,
        listPosition: null,
      };
      noteDoc.initializeNote(metadata);
      openNotes.set(TEST_TASK_ID, noteDoc);

      expect(() => extractTaskInfo(TEST_TASK_ID)).toThrow('Note is not a task');
    });
  });

  describe('updateTaskTitle', () => {
    beforeEach(() => {
      // Create a task for testing
      const noteDoc = new NoteDoc(TEST_TASK_ID);
      const metadata: NoteMetadata = {
        id: TEST_TASK_ID,
        created: Date.now(),
        modified: Date.now(),
        sdId: TEST_SD_ID,
        folderId: 'folder-1',
        deleted: false,
        pinned: false,
        isTask: true,
        title: 'Original Title',
        projectId: TEST_PROJECT_ID,
        stateId: 'todo',
        priority: 3,
        typeId: null,
        parentTaskId: null,
        boardPositions: null,
        listPosition: null,
      };
      noteDoc.initializeNote(metadata);
      openNotes.set(TEST_TASK_ID, noteDoc);
    });

    it('should update task title and return update', () => {
      const result = updateTaskTitle(TEST_TASK_ID, 'Updated Title');

      expect(result).toHaveProperty('updateBase64');
      expect(typeof result.updateBase64).toBe('string');
      expect(result.updateBase64.length).toBeGreaterThan(0);

      // Verify the title was updated
      const noteDoc = openNotes.get(TEST_TASK_ID);
      expect(noteDoc?.metadata.get('title')).toBe('Updated Title');
    });

    it('should throw error if task is not open', () => {
      openNotes.delete(TEST_TASK_ID);
      expect(() => updateTaskTitle(TEST_TASK_ID, 'New Title')).toThrow(
        `Note ${TEST_TASK_ID} is not open`
      );
    });
  });

  describe('updateTaskState', () => {
    beforeEach(() => {
      // Create a task for testing
      const noteDoc = new NoteDoc(TEST_TASK_ID);
      const metadata: NoteMetadata = {
        id: TEST_TASK_ID,
        created: Date.now(),
        modified: Date.now(),
        sdId: TEST_SD_ID,
        folderId: 'folder-1',
        deleted: false,
        pinned: false,
        isTask: true,
        title: 'Test Task',
        projectId: TEST_PROJECT_ID,
        stateId: 'todo',
        priority: 3,
        typeId: null,
        parentTaskId: null,
        boardPositions: null,
        listPosition: null,
      };
      noteDoc.initializeNote(metadata);
      openNotes.set(TEST_TASK_ID, noteDoc);
    });

    it('should update task state and return update', () => {
      const result = updateTaskState(TEST_TASK_ID, 'doing');

      expect(result).toHaveProperty('updateBase64');
      expect(typeof result.updateBase64).toBe('string');

      // Verify state was updated
      const noteDoc = openNotes.get(TEST_TASK_ID)!;
      expect(noteDoc.metadata.get('stateId')).toBe('doing');
    });

    it('should update modified timestamp', () => {
      const beforeModified = openNotes.get(TEST_TASK_ID)!.metadata.get('modified') as number;

      // Wait a tick
      const result = updateTaskState(TEST_TASK_ID, 'doing');

      const afterModified = openNotes.get(TEST_TASK_ID)!.metadata.get('modified') as number;
      expect(afterModified).toBeGreaterThanOrEqual(beforeModified);
    });

    it('should throw error if task is not open', () => {
      expect(() => updateTaskState('nonexistent-task', 'doing')).toThrow();
    });
  });

  describe('updateTaskPriority', () => {
    beforeEach(() => {
      const noteDoc = new NoteDoc(TEST_TASK_ID);
      const metadata: NoteMetadata = {
        id: TEST_TASK_ID,
        created: Date.now(),
        modified: Date.now(),
        sdId: TEST_SD_ID,
        folderId: 'folder-1',
        deleted: false,
        pinned: false,
        isTask: true,
        title: 'Test Task',
        projectId: TEST_PROJECT_ID,
        stateId: 'todo',
        priority: 3,
        typeId: null,
        parentTaskId: null,
        boardPositions: null,
        listPosition: null,
      };
      noteDoc.initializeNote(metadata);
      openNotes.set(TEST_TASK_ID, noteDoc);
    });

    it('should update priority and return update', () => {
      const result = updateTaskPriority(TEST_TASK_ID, 5);

      expect(result).toHaveProperty('updateBase64');

      const noteDoc = openNotes.get(TEST_TASK_ID)!;
      expect(noteDoc.metadata.get('priority')).toBe(5);
    });

    it('should validate priority is between 1 and 5', () => {
      expect(() => updateTaskPriority(TEST_TASK_ID, 0)).toThrow('Priority must be between 1 and 5');
      expect(() => updateTaskPriority(TEST_TASK_ID, 6)).toThrow('Priority must be between 1 and 5');
    });
  });

  describe('updateTaskType', () => {
    beforeEach(() => {
      const noteDoc = new NoteDoc(TEST_TASK_ID);
      const metadata: NoteMetadata = {
        id: TEST_TASK_ID,
        created: Date.now(),
        modified: Date.now(),
        sdId: TEST_SD_ID,
        folderId: 'folder-1',
        deleted: false,
        pinned: false,
        isTask: true,
        title: 'Test Task',
        projectId: TEST_PROJECT_ID,
        stateId: 'todo',
        priority: 3,
        typeId: null,
        parentTaskId: null,
        boardPositions: null,
        listPosition: null,
      };
      noteDoc.initializeNote(metadata);
      openNotes.set(TEST_TASK_ID, noteDoc);
    });

    it('should update type and return update', () => {
      const result = updateTaskType(TEST_TASK_ID, 'bug');

      expect(result).toHaveProperty('updateBase64');

      const noteDoc = openNotes.get(TEST_TASK_ID)!;
      expect(noteDoc.metadata.get('typeId')).toBe('bug');
    });

    it('should handle null type (no type)', () => {
      const result = updateTaskType(TEST_TASK_ID, null);

      expect(result).toHaveProperty('updateBase64');

      const noteDoc = openNotes.get(TEST_TASK_ID)!;
      expect(noteDoc.metadata.get('typeId')).toBe(null);
    });
  });

  describe('setTaskParent', () => {
    const PARENT_TASK_ID = '01parent-task-id';

    beforeEach(() => {
      const noteDoc = new NoteDoc(TEST_TASK_ID);
      const metadata: NoteMetadata = {
        id: TEST_TASK_ID,
        created: Date.now(),
        modified: Date.now(),
        sdId: TEST_SD_ID,
        folderId: 'folder-1',
        deleted: false,
        pinned: false,
        isTask: true,
        title: 'Test Task',
        projectId: TEST_PROJECT_ID,
        stateId: 'todo',
        priority: 3,
        typeId: null,
        parentTaskId: null,
        boardPositions: null,
        listPosition: null,
      };
      noteDoc.initializeNote(metadata);
      openNotes.set(TEST_TASK_ID, noteDoc);
    });

    it('should set parent task and return update', () => {
      const result = setTaskParent(TEST_TASK_ID, PARENT_TASK_ID);

      expect(result).toHaveProperty('updateBase64');

      const noteDoc = openNotes.get(TEST_TASK_ID)!;
      expect(noteDoc.metadata.get('parentTaskId')).toBe(PARENT_TASK_ID);
    });

    it('should remove parent task when null', () => {
      // First set a parent
      setTaskParent(TEST_TASK_ID, PARENT_TASK_ID);

      // Then remove it
      const result = setTaskParent(TEST_TASK_ID, null);

      expect(result).toHaveProperty('updateBase64');

      const noteDoc = openNotes.get(TEST_TASK_ID)!;
      expect(noteDoc.metadata.get('parentTaskId')).toBe(null);
    });
  });

  describe('addBlockingTask', () => {
    const BLOCKER_TASK_ID = '01blocker-task-id';

    beforeEach(() => {
      const noteDoc = new NoteDoc(TEST_TASK_ID);
      const metadata: NoteMetadata = {
        id: TEST_TASK_ID,
        created: Date.now(),
        modified: Date.now(),
        sdId: TEST_SD_ID,
        folderId: 'folder-1',
        deleted: false,
        pinned: false,
        isTask: true,
        title: 'Test Task',
        projectId: TEST_PROJECT_ID,
        stateId: 'todo',
        priority: 3,
        typeId: null,
        parentTaskId: null,
        boardPositions: null,
        listPosition: null,
      };
      noteDoc.initializeNote(metadata);
      openNotes.set(TEST_TASK_ID, noteDoc);
    });

    it('should add blocker and return update', () => {
      const result = addBlockingTask(TEST_TASK_ID, BLOCKER_TASK_ID);

      expect(result).toHaveProperty('updateBase64');

      const noteDoc = openNotes.get(TEST_TASK_ID)!;
      const relationships = noteDoc.doc.getMap('relationships');
      const blockers = relationships.get('blockers') as Y.Array<string>;

      expect(blockers.toArray()).toContain(BLOCKER_TASK_ID);
    });

    it('should not add duplicate blocker', () => {
      // Add blocker twice
      addBlockingTask(TEST_TASK_ID, BLOCKER_TASK_ID);
      addBlockingTask(TEST_TASK_ID, BLOCKER_TASK_ID);

      const noteDoc = openNotes.get(TEST_TASK_ID)!;
      const relationships = noteDoc.doc.getMap('relationships');
      const blockers = relationships.get('blockers') as Y.Array<string>;

      // Should only have one entry
      expect(blockers.toArray().filter((id) => id === BLOCKER_TASK_ID).length).toBe(1);
    });
  });

  describe('removeBlockingTask', () => {
    const BLOCKER_TASK_ID = '01blocker-task-id';

    beforeEach(() => {
      const noteDoc = new NoteDoc(TEST_TASK_ID);
      const metadata: NoteMetadata = {
        id: TEST_TASK_ID,
        created: Date.now(),
        modified: Date.now(),
        sdId: TEST_SD_ID,
        folderId: 'folder-1',
        deleted: false,
        pinned: false,
        isTask: true,
        title: 'Test Task',
        projectId: TEST_PROJECT_ID,
        stateId: 'todo',
        priority: 3,
        typeId: null,
        parentTaskId: null,
        boardPositions: null,
        listPosition: null,
      };
      noteDoc.initializeNote(metadata);
      openNotes.set(TEST_TASK_ID, noteDoc);

      // Add a blocker first
      addBlockingTask(TEST_TASK_ID, BLOCKER_TASK_ID);
    });

    it('should remove blocker and return update', () => {
      const result = removeBlockingTask(TEST_TASK_ID, BLOCKER_TASK_ID);

      expect(result).toHaveProperty('updateBase64');

      const noteDoc = openNotes.get(TEST_TASK_ID)!;
      const relationships = noteDoc.doc.getMap('relationships');
      const blockers = relationships.get('blockers') as Y.Array<string>;

      expect(blockers.toArray()).not.toContain(BLOCKER_TASK_ID);
    });

    it('should handle removing non-existent blocker', () => {
      // Should not throw
      const result = removeBlockingTask(TEST_TASK_ID, 'nonexistent-blocker');
      expect(result).toHaveProperty('updateBase64');
    });
  });

  describe('addDiscoveredFromTask', () => {
    const SOURCE_TASK_ID = '01source-task-id';

    beforeEach(() => {
      const noteDoc = new NoteDoc(TEST_TASK_ID);
      const metadata: NoteMetadata = {
        id: TEST_TASK_ID,
        created: Date.now(),
        modified: Date.now(),
        sdId: TEST_SD_ID,
        folderId: 'folder-1',
        deleted: false,
        pinned: false,
        isTask: true,
        title: 'Test Task',
        projectId: TEST_PROJECT_ID,
        stateId: 'todo',
        priority: 3,
        typeId: null,
        parentTaskId: null,
        boardPositions: null,
        listPosition: null,
      };
      noteDoc.initializeNote(metadata);
      openNotes.set(TEST_TASK_ID, noteDoc);
    });

    it('should add discovered-from and return update', () => {
      const result = addDiscoveredFromTask(TEST_TASK_ID, SOURCE_TASK_ID);

      expect(result).toHaveProperty('updateBase64');

      const noteDoc = openNotes.get(TEST_TASK_ID)!;
      const relationships = noteDoc.doc.getMap('relationships');
      const discoveredFrom = relationships.get('discoveredFrom') as Y.Array<string>;

      expect(discoveredFrom.toArray()).toContain(SOURCE_TASK_ID);
    });

    it('should not add duplicate discovered-from', () => {
      addDiscoveredFromTask(TEST_TASK_ID, SOURCE_TASK_ID);
      addDiscoveredFromTask(TEST_TASK_ID, SOURCE_TASK_ID);

      const noteDoc = openNotes.get(TEST_TASK_ID)!;
      const relationships = noteDoc.doc.getMap('relationships');
      const discoveredFrom = relationships.get('discoveredFrom') as Y.Array<string>;

      expect(discoveredFrom.toArray().filter((id) => id === SOURCE_TASK_ID).length).toBe(1);
    });
  });

  describe('removeDiscoveredFromTask', () => {
    const SOURCE_TASK_ID = '01source-task-id';

    beforeEach(() => {
      const noteDoc = new NoteDoc(TEST_TASK_ID);
      const metadata: NoteMetadata = {
        id: TEST_TASK_ID,
        created: Date.now(),
        modified: Date.now(),
        sdId: TEST_SD_ID,
        folderId: 'folder-1',
        deleted: false,
        pinned: false,
        isTask: true,
        title: 'Test Task',
        projectId: TEST_PROJECT_ID,
        stateId: 'todo',
        priority: 3,
        typeId: null,
        parentTaskId: null,
        boardPositions: null,
        listPosition: null,
      };
      noteDoc.initializeNote(metadata);
      openNotes.set(TEST_TASK_ID, noteDoc);

      // Add a discovered-from first
      addDiscoveredFromTask(TEST_TASK_ID, SOURCE_TASK_ID);
    });

    it('should remove discovered-from and return update', () => {
      const result = removeDiscoveredFromTask(TEST_TASK_ID, SOURCE_TASK_ID);

      expect(result).toHaveProperty('updateBase64');

      const noteDoc = openNotes.get(TEST_TASK_ID)!;
      const relationships = noteDoc.doc.getMap('relationships');
      const discoveredFrom = relationships.get('discoveredFrom') as Y.Array<string>;

      expect(discoveredFrom.toArray()).not.toContain(SOURCE_TASK_ID);
    });

    it('should handle removing non-existent discovered-from', () => {
      // Should not throw
      const result = removeDiscoveredFromTask(TEST_TASK_ID, 'nonexistent-source');
      expect(result).toHaveProperty('updateBase64');
    });
  });

  describe('setTaskPinned', () => {
    beforeEach(() => {
      const noteDoc = new NoteDoc(TEST_TASK_ID);
      const metadata: NoteMetadata = {
        id: TEST_TASK_ID,
        created: Date.now(),
        modified: Date.now(),
        sdId: TEST_SD_ID,
        folderId: 'folder-1',
        deleted: false,
        pinned: false,
        isTask: true,
        title: 'Test Task',
        projectId: TEST_PROJECT_ID,
        stateId: 'todo',
        priority: 3,
        typeId: null,
        parentTaskId: null,
        boardPositions: null,
        listPosition: null,
      };
      noteDoc.initializeNote(metadata);
      openNotes.set(TEST_TASK_ID, noteDoc);
    });

    it('should set pinned to true and return delta update', () => {
      const result = setTaskPinned(TEST_TASK_ID, true);

      expect(result).toHaveProperty('updateBase64');
      expect(typeof result.updateBase64).toBe('string');
      expect(result.updateBase64.length).toBeGreaterThan(0);

      const noteDoc = openNotes.get(TEST_TASK_ID)!;
      expect(noteDoc.metadata.get('pinned')).toBe(true);
    });

    it('should set pinned to false and return delta update', () => {
      // First pin it
      setTaskPinned(TEST_TASK_ID, true);
      expect(openNotes.get(TEST_TASK_ID)!.metadata.get('pinned')).toBe(true);

      // Then unpin it
      const result = setTaskPinned(TEST_TASK_ID, false);

      expect(result).toHaveProperty('updateBase64');
      expect(typeof result.updateBase64).toBe('string');

      const noteDoc = openNotes.get(TEST_TASK_ID)!;
      expect(noteDoc.metadata.get('pinned')).toBe(false);
    });

    it('should update modified timestamp', () => {
      const beforeModified = openNotes.get(TEST_TASK_ID)!.metadata.get('modified') as number;

      setTaskPinned(TEST_TASK_ID, true);

      const afterModified = openNotes.get(TEST_TASK_ID)!.metadata.get('modified') as number;
      expect(afterModified).toBeGreaterThanOrEqual(beforeModified);
    });

    it('should throw error if task is not open', () => {
      openNotes.clear();
      expect(() => setTaskPinned(TEST_TASK_ID, true)).toThrow(`Note ${TEST_TASK_ID} is not open`);
    });

    it('should return a smaller update than full state encoding', () => {
      // The delta encoding should be smaller than full state
      const noteDoc = openNotes.get(TEST_TASK_ID)!;
      const fullStateSize = Y.encodeStateAsUpdate(noteDoc.doc).length;

      const result = setTaskPinned(TEST_TASK_ID, true);
      const deltaSize = base64ToUint8Array(result.updateBase64).length;

      // Delta should be smaller than full state (it only contains the pin change)
      expect(deltaSize).toBeLessThan(fullStateSize);
    });
  });

  describe('getTaskRelationships', () => {
    const BLOCKER_1 = '01blocker-1';
    const BLOCKER_2 = '01blocker-2';
    const SOURCE_1 = '01source-1';
    const SOURCE_2 = '01source-2';

    beforeEach(() => {
      const noteDoc = new NoteDoc(TEST_TASK_ID);
      const metadata: NoteMetadata = {
        id: TEST_TASK_ID,
        created: Date.now(),
        modified: Date.now(),
        sdId: TEST_SD_ID,
        folderId: 'folder-1',
        deleted: false,
        pinned: false,
        isTask: true,
        title: 'Test Task',
        projectId: TEST_PROJECT_ID,
        stateId: 'todo',
        priority: 3,
        typeId: null,
        parentTaskId: null,
        boardPositions: null,
        listPosition: null,
      };
      noteDoc.initializeNote(metadata);
      openNotes.set(TEST_TASK_ID, noteDoc);
    });

    it('should return empty arrays when no relationships exist', () => {
      const result = getTaskRelationships(TEST_TASK_ID);

      expect(result.blockerIds).toEqual([]);
      expect(result.discoveredFromIds).toEqual([]);
    });

    it('should return blocker IDs', () => {
      addBlockingTask(TEST_TASK_ID, BLOCKER_1);
      addBlockingTask(TEST_TASK_ID, BLOCKER_2);

      const result = getTaskRelationships(TEST_TASK_ID);

      expect(result.blockerIds).toContain(BLOCKER_1);
      expect(result.blockerIds).toContain(BLOCKER_2);
      expect(result.blockerIds.length).toBe(2);
    });

    it('should return discovered-from IDs', () => {
      addDiscoveredFromTask(TEST_TASK_ID, SOURCE_1);
      addDiscoveredFromTask(TEST_TASK_ID, SOURCE_2);

      const result = getTaskRelationships(TEST_TASK_ID);

      expect(result.discoveredFromIds).toContain(SOURCE_1);
      expect(result.discoveredFromIds).toContain(SOURCE_2);
      expect(result.discoveredFromIds.length).toBe(2);
    });

    it('should return both blocker and discovered-from IDs', () => {
      addBlockingTask(TEST_TASK_ID, BLOCKER_1);
      addDiscoveredFromTask(TEST_TASK_ID, SOURCE_1);

      const result = getTaskRelationships(TEST_TASK_ID);

      expect(result.blockerIds).toEqual([BLOCKER_1]);
      expect(result.discoveredFromIds).toEqual([SOURCE_1]);
    });

    it('should throw for non-open task', () => {
      openNotes.clear();
      expect(() => getTaskRelationships(TEST_TASK_ID)).toThrow(`Note ${TEST_TASK_ID} is not open`);
    });
  });

  describe('initializeTask', () => {
    const TASK_ID = '01hx2y4z6a8b0c2d4e6f8g0h3k';
    const PROJECT_ID = 'proj-init-abc123';
    const FOLDER_ID = 'folder-init-xyz';
    const SD_ID = 'sd-init-123';
    const now = Date.now();

    beforeEach(() => {
      openNotes.clear();
      // Open a bare note (simulating what createNote() does on iOS)
      const { createNote } = require('../note-operations.js');
      createNote(TASK_ID);
    });

    it('should set isTask=true and all required fields', () => {
      const result = initializeTask(TASK_ID, {
        id: TASK_ID,
        sdId: SD_ID,
        projectId: PROJECT_ID,
        folderId: FOLDER_ID,
        created: now,
        modified: now,
      });

      expect(result).toHaveProperty('updateBase64');
      expect(typeof result.updateBase64).toBe('string');
      expect(result.updateBase64.length).toBeGreaterThan(0);

      const noteDoc = openNotes.get(TASK_ID)!;
      expect(noteDoc.metadata.get('isTask')).toBe(true);
      expect(noteDoc.metadata.get('projectId')).toBe(PROJECT_ID);
      expect(noteDoc.metadata.get('sdId')).toBe(SD_ID);
      expect(noteDoc.metadata.get('folderId')).toBe(FOLDER_ID);
      expect(noteDoc.metadata.get('id')).toBe(TASK_ID);
      expect(noteDoc.metadata.get('created')).toBe(now);
      expect(noteDoc.metadata.get('modified')).toBe(now);
      expect(noteDoc.metadata.get('deleted')).toBe(false);
      expect(noteDoc.metadata.get('pinned')).toBe(false);
      expect(noteDoc.metadata.get('priority')).toBe(3);
      expect(noteDoc.metadata.get('listPosition')).toBeNull();
      expect(noteDoc.metadata.get('folderListPosition')).toBeNull();
    });

    it('should initialize relationships arrays', () => {
      initializeTask(TASK_ID, {
        id: TASK_ID,
        sdId: SD_ID,
        projectId: PROJECT_ID,
        folderId: null,
        created: now,
        modified: now,
      });

      const noteDoc = openNotes.get(TASK_ID)!;
      const relationships = noteDoc.doc.getMap('relationships');
      expect(relationships.has('blockers')).toBe(true);
      expect(relationships.has('discoveredFrom')).toBe(true);
    });

    it('should allow extractTaskInfo to succeed after initialization', () => {
      initializeTask(TASK_ID, {
        id: TASK_ID,
        sdId: SD_ID,
        projectId: PROJECT_ID,
        folderId: null,
        created: now,
        modified: now,
      });

      // Should not throw "Note is not a task"
      expect(() => extractTaskInfo(TASK_ID)).not.toThrow();
      const info = extractTaskInfo(TASK_ID);
      expect(info.isTask).toBe(true);
      expect(info.projectId).toBe(PROJECT_ID);
    });

    it('should throw if note is not open', () => {
      openNotes.clear();
      expect(() =>
        initializeTask(TASK_ID, {
          id: TASK_ID,
          sdId: SD_ID,
          projectId: PROJECT_ID,
          folderId: null,
          created: now,
          modified: now,
        })
      ).toThrow(`Note ${TASK_ID} is not open`);
    });
  });

  describe('computeTaskSlug', () => {
    // Valid 26-char Crockford base32 IDs for testing
    const TASK_A = '01hx2y4z6a8b0c2d4e6f8g0h2j'; // encoded: starts with '01'
    const TASK_B = '01hx2y4z6a8b0c2d4e6f8g0h2k'; // same first 22 chars, differs at 23
    const TASK_C = 'abcdef0123456789abcdef0123'; // distinct prefix 'ab' (26 chars)

    it('should compute short and full slug from task ID and project slug prefix', () => {
      const result = computeTaskSlug(TASK_A, 'myproj');
      expect(result.short).toMatch(/^myproj-[0-9a-hj-km-np-tv-z]{3}$/);
      expect(result.full).toMatch(/^myproj-[0-9a-hj-km-np-tv-z]{3}:[0-9a-hj-km-np-tv-z]+$/);
    });

    it('should produce a stable slug for the same inputs', () => {
      const a = computeTaskSlug(TASK_A, 'TSK');
      const b = computeTaskSlug(TASK_A, 'TSK');
      expect(a.short).toBe(b.short);
      expect(a.full).toBe(b.full);
    });

    it('should use the slug prefix in both short and full forms', () => {
      const result = computeTaskSlug(TASK_A, 'ALPHA');
      expect(result.short.startsWith('ALPHA-')).toBe(true);
      expect(result.full.startsWith('ALPHA-')).toBe(true);
    });

    it('full slug should contain a colon separator', () => {
      const result = computeTaskSlug(TASK_A, 'BETA');
      expect(result.full).toContain(':');
    });

    it('should use N=3 (minimum) for a single task', () => {
      const result = computeTaskSlug(TASK_A, 'TSK', [TASK_A]);
      expect(result.short).toMatch(/^TSK-[0-9a-hj-km-np-tv-z]{3}$/);
    });

    it('should increase N when task IDs share a common prefix', () => {
      // TASK_A and TASK_B share the same 22 chars, so N must be at least 23
      const resultA = computeTaskSlug(TASK_A, 'TSK', [TASK_A, TASK_B]);
      const resultB = computeTaskSlug(TASK_B, 'TSK', [TASK_A, TASK_B]);

      // The unique prefix must be longer than 3 to distinguish them
      const prefixLenA = resultA.short.split('-')[1]!.length;
      expect(prefixLenA).toBeGreaterThan(3);

      // The two slugs must still be distinct
      expect(resultA.short).not.toBe(resultB.short);
    });

    it('should use N=3 when all task IDs have distinct 3-char prefixes', () => {
      // TASK_A starts with '01', TASK_C starts with 'ab' — distinct at position 0
      const result = computeTaskSlug(TASK_A, 'TSK', [TASK_A, TASK_C]);
      expect(result.short).toMatch(/^TSK-[0-9a-hj-km-np-tv-z]{3}$/);
    });

    it('result short slug matches: {prefix}-{uniquePrefix from full}', () => {
      const result = computeTaskSlug(TASK_A, 'PRJ', [TASK_A]);
      const [, uniquePrefix] = result.full.split(':')[0]!.split('-');
      expect(result.short).toBe(`PRJ-${uniquePrefix}`);
    });
  });
});
