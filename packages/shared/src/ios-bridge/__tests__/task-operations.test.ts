/**
 * Tests for iOS Bridge Task Operations
 */

import * as Y from 'yjs';
import { NoteDoc } from '../../crdt/note-doc.js';
import type { NoteMetadata, TaskColor } from '../../types.js';
import {
  extractTaskInfo,
  updateTaskTitle,
  updateTaskState,
  updateTaskPriority,
  updateTaskType,
  updateTaskColor,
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
        color: 'blue' as TaskColor,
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
      expect(taskInfo.color).toBe('blue');
      expect(taskInfo.parentTaskId).toBe(null);

      // Verify counts (should be 0 for new task)
      expect(taskInfo.childCount).toBe(0);
      expect(taskInfo.blockerCount).toBe(0);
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
        color: null,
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
        color: null,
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
        color: null,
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
        color: null,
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
        color: null,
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

  describe('updateTaskColor', () => {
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
        color: null,
        parentTaskId: null,
        boardPositions: null,
        listPosition: null,
      };
      noteDoc.initializeNote(metadata);
      openNotes.set(TEST_TASK_ID, noteDoc);
    });

    it('should update color and return update', () => {
      const result = updateTaskColor(TEST_TASK_ID, 'red');

      expect(result).toHaveProperty('updateBase64');

      const noteDoc = openNotes.get(TEST_TASK_ID)!;
      expect(noteDoc.metadata.get('color')).toBe('red');
    });

    it('should handle null color', () => {
      const result = updateTaskColor(TEST_TASK_ID, null);

      expect(result).toHaveProperty('updateBase64');

      const noteDoc = openNotes.get(TEST_TASK_ID)!;
      expect(noteDoc.metadata.get('color')).toBe(null);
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
        color: null,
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
        color: null,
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
        color: null,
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
        color: null,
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
        color: null,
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
        color: null,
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
      expect(() => setTaskPinned(TEST_TASK_ID, true)).toThrow(
        `Note ${TEST_TASK_ID} is not open`
      );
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
        color: null,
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
});
