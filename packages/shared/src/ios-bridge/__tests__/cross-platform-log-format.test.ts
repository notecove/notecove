/**
 * Cross-Platform Log Format Round-Trip Tests
 *
 * Verifies that CRDT data written by one platform (iOS bridge or desktop)
 * can be correctly read by the other platform. Tests cover all item types:
 * notes, tasks, folders, and projects.
 *
 * These tests exercise the full path: create CRDT doc → encode update → write log →
 * parse log → apply update → verify content matches.
 */

import * as Y from 'yjs';
import { NoteDoc } from '../../crdt/note-doc.js';
import { FolderTreeDoc } from '../../crdt/folder-tree-doc.js';
import { ProjectsDoc } from '../../crdt/projects-doc.js';
import {
  createLogFile,
  parseLogFile,
  writeTerminationSentinel,
} from '../../storage/binary-format.js';
import { createLogFileFromUpdate, createLogRecordFromUpdate } from '../log-format-operations.js';
import { applyLogFile, createNote } from '../note-operations.js';
import {
  createFolderTree,
  applyFolderTreeLogFile,
  extractFolders,
  createFolder,
} from '../folder-operations.js';
import {
  createProjectsDoc,
  applyProjectsLogFile,
  extractProjects,
  createProject,
  getProjectsState,
} from '../project-operations.js';
import {
  createSmartFoldersDoc,
  applySmartFoldersLogFile,
  extractSmartFolders,
  closeSmartFoldersDoc,
} from '../smart-folder-operations.js';
import { extractTaskInfo } from '../task-operations.js';
import { openNotes, openFolderTrees, openProjectsDocs, openSmartFolderDocs } from '../state.js';
import { generateCompactId } from '../../utils/uuid-encoding.js';

// Helper: encode Uint8Array to base64
function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binaryString = '';
  for (let i = 0; i < bytes.length; i++) {
    binaryString += String.fromCharCode(bytes[i]!);
  }
  return btoa(binaryString);
}

// Helper: decode base64 to Uint8Array
function base64ToUint8Array(base64: string): Uint8Array {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

describe('Cross-Platform Log Format Round-Trip', () => {
  beforeEach(() => {
    openNotes.clear();
    openFolderTrees.clear();
    openProjectsDocs.clear();
    openSmartFolderDocs.clear();
  });

  // ==================== Notes ====================

  describe('Notes: iOS bridge writes → Desktop reads', () => {
    it('should create a note on iOS bridge and read it via desktop parseLogFile', () => {
      // Simulate iOS creating a note
      const noteId = 'test-note-001';
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote({
        id: noteId,
        created: 1700000000000,
        modified: 1700000000000,
        deleted: false,
        pinned: false,
        isTask: false,
        title: 'iOS Note',
      });

      // Get the Yjs state
      const state = Y.encodeStateAsUpdate(noteDoc.doc);
      const stateBase64 = uint8ArrayToBase64(state);

      // Create log file using iOS bridge function
      const logFileBase64 = createLogFileFromUpdate(stateBase64, 1700000000000, 1);
      expect(logFileBase64).not.toBe('');

      // Parse using desktop's parseLogFile
      const logFileData = base64ToUint8Array(logFileBase64);
      const parsed = parseLogFile(logFileData);

      expect(parsed.version).toBe(1);
      expect(parsed.records).toHaveLength(1);
      expect(parsed.records[0]!.timestamp).toBe(1700000000000);
      expect(parsed.records[0]!.sequence).toBe(1);

      // Apply the parsed update to a fresh doc and verify
      const targetDoc = new Y.Doc();
      Y.applyUpdate(targetDoc, parsed.records[0]!.data);

      const metadata = targetDoc.getMap('metadata');
      expect(metadata.get('title')).toBe('iOS Note');
      expect(metadata.get('id')).toBe(noteId);
    });
  });

  describe('Notes: Desktop writes → iOS bridge reads', () => {
    it('should create a note on desktop and read it via iOS bridge applyLogFile', () => {
      // Simulate desktop creating a note
      const noteId = 'test-note-002';
      const desktopDoc = new NoteDoc(noteId);
      desktopDoc.initializeNote({
        id: noteId,
        created: 1700000000000,
        modified: 1700000000000,
        deleted: false,
        pinned: false,
        isTask: false,
        title: 'Desktop Note',
      });

      // Create log file using desktop format
      const state = Y.encodeStateAsUpdate(desktopDoc.doc);
      const logFile = createLogFile([{ timestamp: 1700000000000, sequence: 1, data: state }]);
      const logFileBase64 = uint8ArrayToBase64(logFile);

      // Open note on iOS bridge and apply
      createNote(noteId);
      const applied = applyLogFile(noteId, logFileBase64);

      expect(applied).toBe(1);

      // Verify via the open note's metadata map
      // Note: extractNoteMetadata reads title from content fragment (ProseMirror),
      // but initializeNote stores title in the metadata map, not the content.
      // For round-trip verification, check the metadata map directly.
      const noteDoc = openNotes.get(noteId)!;
      expect(noteDoc).toBeDefined();
      expect(noteDoc.metadata.get('title')).toBe('Desktop Note');
      expect(noteDoc.metadata.get('id')).toBe(noteId);
    });
  });

  // ==================== Tasks ====================

  describe('Tasks: iOS bridge writes → Desktop reads', () => {
    it('should create a task on iOS bridge and read it via desktop parseLogFile', () => {
      // Simulate iOS creating a task
      const taskId = 'test-task-001';
      const taskDoc = new NoteDoc(taskId);
      taskDoc.initializeNote({
        id: taskId,
        created: 1700000000000,
        modified: 1700000000000,
        deleted: false,
        pinned: false,
        isTask: true,
        title: 'iOS Task',
        projectId: 'project-001',
        stateId: 'todo',
        sdId: 'sd-001',
      });

      const state = Y.encodeStateAsUpdate(taskDoc.doc);
      const stateBase64 = uint8ArrayToBase64(state);

      // Create log file via bridge
      const logFileBase64 = createLogFileFromUpdate(stateBase64, 1700000000000, 1);
      const logFileData = base64ToUint8Array(logFileBase64);
      const parsed = parseLogFile(logFileData);

      expect(parsed.records).toHaveLength(1);

      // Apply and verify
      const targetDoc = new Y.Doc();
      Y.applyUpdate(targetDoc, parsed.records[0]!.data);

      const metadata = targetDoc.getMap('metadata');
      expect(metadata.get('title')).toBe('iOS Task');
      expect(metadata.get('isTask')).toBe(true);
      expect(metadata.get('projectId')).toBe('project-001');
      expect(metadata.get('stateId')).toBe('todo');
    });
  });

  describe('Tasks: Desktop writes → iOS bridge reads', () => {
    it('should create a task on desktop and read it via iOS bridge extractTaskInfo', () => {
      // Use a compact ID (valid for normalizeUuid)
      const taskId = generateCompactId();
      const sdId = 'sd-001';

      // Desktop creates a task
      const desktopDoc = new NoteDoc(taskId);
      desktopDoc.initializeNote({
        id: taskId,
        created: 1700000000000,
        modified: 1700000000000,
        deleted: false,
        pinned: false,
        isTask: true,
        title: 'Desktop Task',
        projectId: 'project-001',
        stateId: 'in-progress',
        sdId,
        priority: 3,
      });

      // Create log file in desktop format
      const state = Y.encodeStateAsUpdate(desktopDoc.doc);
      const logFile = createLogFile([{ timestamp: 1700000000000, sequence: 1, data: state }]);
      const logFileBase64 = uint8ArrayToBase64(logFile);

      // Open on iOS bridge
      createNote(taskId);
      applyLogFile(taskId, logFileBase64);

      // Create a projects doc so slug lookup works
      createProjectsDoc(sdId);
      // Use the bridge's createProject with proper positional args
      createProject(
        sdId,
        generateCompactId(),
        'Test Project',
        'TST',
        null, // description
        null, // defaultFolderId
        [], // states
        [], // types
        [] // boards
      );

      // extractTaskInfo takes only noteId
      const taskInfo = extractTaskInfo(taskId);
      expect(taskInfo).not.toBeNull();
      expect(taskInfo.title).toBe('Desktop Task');
      expect(taskInfo.isTask).toBe(true);
      expect(taskInfo.stateId).toBe('in-progress');
      expect(taskInfo.priority).toBe(3);
    });
  });

  // ==================== Folders ====================

  describe('Folders: iOS bridge writes → Desktop reads', () => {
    it('should create a folder on iOS bridge and read it via desktop parseLogFile', () => {
      const sdId = 'sd-folder-001';

      // Create folder tree on bridge
      createFolderTree(sdId);
      const result = createFolder(sdId, null, 'Work');
      expect(result).not.toBeNull();

      // createFolder returns {folderId, updateBase64} — use the updateBase64
      const logFileBase64 = createLogFileFromUpdate(result.updateBase64, 1700000000000, 1);
      expect(logFileBase64).not.toBe('');

      const logFileData = base64ToUint8Array(logFileBase64);
      const parsed = parseLogFile(logFileData);

      expect(parsed.records).toHaveLength(1);

      // Apply to a fresh folder tree and verify
      const freshDoc = new FolderTreeDoc(sdId);
      Y.applyUpdate(freshDoc.doc, parsed.records[0]!.data);

      const folders = freshDoc.getAllFolders();
      expect(folders).toHaveLength(1);
      expect(folders[0]!.name).toBe('Work');
    });
  });

  describe('Folders: Desktop writes → iOS bridge reads', () => {
    it('should create a folder on desktop and read it via iOS bridge applyFolderTreeLogFile', () => {
      const sdId = 'sd-folder-002';

      // Desktop creates a folder using FolderTreeDoc (takes FolderData object)
      const desktopFolderTree = new FolderTreeDoc(sdId);
      desktopFolderTree.createFolder({
        id: 'folder-002',
        name: 'Personal',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });
      const state = Y.encodeStateAsUpdate(desktopFolderTree.doc);

      // Create desktop-format log file
      const logFile = createLogFile([{ timestamp: 1700000000000, sequence: 1, data: state }]);
      const logFileBase64 = uint8ArrayToBase64(logFile);

      // Apply via iOS bridge
      createFolderTree(sdId);
      const applied = applyFolderTreeLogFile(sdId, logFileBase64);
      expect(applied).toBe(1);

      // Extract and verify - extractFolders returns FolderInfo[] directly
      const folders = extractFolders(sdId);
      expect(folders).toHaveLength(1);
      expect(folders[0]!.name).toBe('Personal');
      expect(folders[0]!.id).toBe('folder-002');
    });

    it('extractFolders should include soft-deleted folders so syncFolders can write deleted=true to DB', () => {
      // Regression: syncFolders must upsert deleted folders so cross-device deletions
      // propagate to the iOS DB. Previously syncFolders called getVisibleFolders which
      // silently skipped deleted entries, leaving stale active records in the iOS DB.
      const sdId = 'sd-folder-deleted-sync';

      // Build a desktop doc that creates then soft-deletes a folder
      const desktopDoc = new FolderTreeDoc(sdId);
      desktopDoc.createFolder({
        id: 'folder-del-001',
        name: 'ToBeDeleted',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });
      desktopDoc.deleteFolder('folder-del-001');
      const state = desktopDoc.encodeStateAsUpdate();

      const logFile = createLogFile([{ timestamp: 1700000002000, sequence: 1, data: state }]);
      createFolderTree(sdId);
      applyFolderTreeLogFile(sdId, uint8ArrayToBase64(logFile));

      // extractFolders must return ALL folders including deleted ones so that
      // Swift syncFolders can upsert them with deleted=true into the iOS DB.
      const all = extractFolders(sdId);
      const deleted = all.find((f) => f.id === 'folder-del-001');
      expect(deleted).toBeDefined();
      expect(deleted!.deleted).toBe(true);
    });
  });

  // ==================== Projects ====================

  describe('Projects: iOS bridge writes → Desktop reads', () => {
    it('should create a project on iOS bridge and read it via desktop parseLogFile', () => {
      const sdId = 'sd-project-001';

      // Create projects doc on bridge
      createProjectsDoc(sdId);
      const resultJson = createProject(
        sdId,
        generateCompactId(),
        'Test Project',
        'TST',
        null, // description
        null, // defaultFolderId
        [], // states (defaults will be used)
        [], // types
        [] // boards
      );
      // createProject returns base64 update or ERROR:...
      expect(resultJson).not.toMatch(/^ERROR:/);

      // Get the state
      const stateBase64 = getProjectsState(sdId);
      expect(stateBase64).not.toBeNull();

      // Create log file via bridge
      const logFileBase64 = createLogFileFromUpdate(stateBase64!, 1700000000000, 1);
      const logFileData = base64ToUint8Array(logFileBase64);
      const parsed = parseLogFile(logFileData);

      expect(parsed.records).toHaveLength(1);

      // Apply to fresh projects doc and verify
      const freshDoc = ProjectsDoc.fromUpdate(sdId, parsed.records[0]!.data);
      const projects = freshDoc.extractAllProjects();
      expect(projects.length).toBeGreaterThanOrEqual(1);

      const testProject = projects.find((p) => p.name === 'Test Project');
      expect(testProject).toBeDefined();
      expect(testProject!.slugPrefix).toBe('TST');
    });
  });

  describe('Projects: Desktop writes → iOS bridge reads', () => {
    it('should create a project on desktop and read it via iOS bridge applyProjectsLogFile', () => {
      const sdId = 'sd-project-002';

      // Desktop creates a project using ProjectsDoc directly
      const desktopProjectsDoc = ProjectsDoc.create(sdId);
      desktopProjectsDoc.createProject({ name: 'Backend API', slugPrefix: 'API', sdId });
      const state = Y.encodeStateAsUpdate(desktopProjectsDoc.doc);

      // Create desktop-format log file
      const logFile = createLogFile([{ timestamp: 1700000000000, sequence: 1, data: state }]);
      const logFileBase64 = uint8ArrayToBase64(logFile);

      // Apply via iOS bridge
      createProjectsDoc(sdId);
      const applied = applyProjectsLogFile(sdId, logFileBase64);
      expect(applied).toBe(1);

      // Extract and verify - extractProjects returns ProjectsInfo object directly
      const projectsInfo = extractProjects(sdId);
      expect(projectsInfo).not.toBeNull();

      const apiProject = projectsInfo.projects.find((p) => p.name === 'Backend API');
      expect(apiProject).toBeDefined();
      expect(apiProject!.slugPrefix).toBe('API');
    });
  });

  // ==================== Multi-Record & Edge Cases ====================

  describe('Multi-record log files', () => {
    it('should handle log files with multiple records from bridge writes', () => {
      const noteId = 'multi-record-001';
      const doc = new NoteDoc(noteId);
      doc.initializeNote({
        id: noteId,
        created: 1700000000000,
        modified: 1700000000000,
        deleted: false,
        pinned: false,
        isTask: false,
        title: 'Initial',
      });

      // First record: initial state
      const state1 = Y.encodeStateAsUpdate(doc.doc);
      const state1Base64 = uint8ArrayToBase64(state1);
      const logFileBase64 = createLogFileFromUpdate(state1Base64, 1700000000000, 1);

      // Modify the doc
      doc.metadata.set('title', 'Modified');
      const state2 = Y.encodeStateAsUpdate(doc.doc);
      const state2Base64 = uint8ArrayToBase64(state2);
      const recordBase64 = createLogRecordFromUpdate(state2Base64, 1700000001000, 2);

      // Concatenate: file (header + record1) + record2
      const file = base64ToUint8Array(logFileBase64);
      const record = base64ToUint8Array(recordBase64);
      const combined = new Uint8Array(file.length + record.length);
      combined.set(file, 0);
      combined.set(record, file.length);

      // Parse with desktop
      const parsed = parseLogFile(combined);
      expect(parsed.records).toHaveLength(2);
      expect(parsed.records[0]!.sequence).toBe(1);
      expect(parsed.records[1]!.sequence).toBe(2);

      // Apply both to a fresh doc
      const targetDoc = new Y.Doc();
      for (const rec of parsed.records) {
        Y.applyUpdate(targetDoc, rec.data);
      }
      expect(targetDoc.getMap('metadata').get('title')).toBe('Modified');
    });

    it('should handle desktop multi-record files via iOS bridge', () => {
      const noteId = 'multi-record-002';

      // Desktop creates a multi-record log file
      const doc1 = new NoteDoc(noteId);
      doc1.initializeNote({
        id: noteId,
        created: 1700000000000,
        modified: 1700000000000,
        deleted: false,
        pinned: false,
        isTask: false,
        title: 'Record 1',
      });
      const state1 = Y.encodeStateAsUpdate(doc1.doc);

      doc1.metadata.set('title', 'Record 2');
      const state2 = Y.encodeStateAsUpdate(doc1.doc);

      const logFile = createLogFile([
        { timestamp: 1700000000000, sequence: 1, data: state1 },
        { timestamp: 1700000001000, sequence: 2, data: state2 },
      ]);
      const logFileBase64 = uint8ArrayToBase64(logFile);

      // Apply via bridge
      createNote(noteId);
      const applied = applyLogFile(noteId, logFileBase64);
      expect(applied).toBe(2);

      // Verify via open note's metadata map
      const noteDoc = openNotes.get(noteId)!;
      expect(noteDoc.metadata.get('title')).toBe('Record 2');
    });
  });

  describe('Terminated log files', () => {
    it('should handle desktop terminated log file via iOS bridge', () => {
      const noteId = 'terminated-001';

      // Desktop creates a terminated log file
      const doc = new NoteDoc(noteId);
      doc.initializeNote({
        id: noteId,
        created: 1700000000000,
        modified: 1700000000000,
        deleted: false,
        pinned: false,
        isTask: false,
        title: 'Terminated',
      });
      const state = Y.encodeStateAsUpdate(doc.doc);

      const logFile = createLogFile(
        [{ timestamp: 1700000000000, sequence: 1, data: state }],
        true // terminated
      );
      const logFileBase64 = uint8ArrayToBase64(logFile);

      // Apply via bridge - should still work (termination is just a signal)
      createNote(noteId);
      const applied = applyLogFile(noteId, logFileBase64);
      expect(applied).toBe(1);

      // Verify via open note's metadata map
      const noteDoc = openNotes.get(noteId)!;
      expect(noteDoc.metadata.get('title')).toBe('Terminated');
    });

    it('should produce terminated log files detectable by desktop', () => {
      // Create a log file then append termination sentinel
      const doc = new NoteDoc('term-002');
      doc.initializeNote({
        id: 'term-002',
        created: 1700000000000,
        modified: 1700000000000,
        deleted: false,
        pinned: false,
        isTask: false,
        title: 'Will Terminate',
      });
      const state = Y.encodeStateAsUpdate(doc.doc);
      const stateBase64 = uint8ArrayToBase64(state);

      const logFileBase64 = createLogFileFromUpdate(stateBase64, 1700000000000, 1);
      const logFileData = base64ToUint8Array(logFileBase64);
      const sentinel = writeTerminationSentinel();

      // Append sentinel
      const terminated = new Uint8Array(logFileData.length + sentinel.length);
      terminated.set(logFileData, 0);
      terminated.set(sentinel, logFileData.length);

      const parsed = parseLogFile(terminated);
      expect(parsed.records).toHaveLength(1);
      expect(parsed.terminated).toBe(true);
    });
  });

  // ==================== Smart Folders ====================

  describe('Smart Folders: desktop writes NCLG log → iOS bridge reads', () => {
    const sdId = 'sf-cross-platform-test-sd';

    afterEach(() => {
      try {
        closeSmartFoldersDoc(sdId);
      } catch {
        // ignore if already closed
      }
    });

    it('should apply a desktop-written NCLG log file and extract the smart folder', () => {
      // Simulate desktop creating a smart folder: get a Yjs update
      const { SmartFolderDoc } =
        require('../../crdt/smart-folder-doc.js') as typeof import('../../crdt/smart-folder-doc.js');
      const doc = SmartFolderDoc.create(sdId);
      let capturedUpdate: Uint8Array | null = null;
      doc.doc.on('update', (update: Uint8Array) => {
        capturedUpdate = update;
      });
      doc.createFolder({
        name: 'From Desktop',
        icon: 'star',
        sdId,
      });
      expect(capturedUpdate).not.toBeNull();

      // Desktop writes it as an NCLG log file via createLogFileFromUpdate
      const updateBase64 = uint8ArrayToBase64(capturedUpdate!);
      const logFileBase64 = createLogFileFromUpdate(updateBase64, Date.now(), 1);

      // iOS bridge reads it via applySmartFoldersLogFile
      createSmartFoldersDoc(sdId);
      const recordCount = applySmartFoldersLogFile(
        sdId,
        logFileBase64,
        'test-profile.test-instance.1234567890.crdtlog'
      );
      expect(recordCount).toBe(1);

      // Verify the smart folder is extractable
      const folders = extractSmartFolders(sdId);
      expect(folders).toHaveLength(1);
      expect(folders[0]!.name).toBe('From Desktop');
      expect(folders[0]!.deleted).toBe(false);
    });

    it('should return 0 for a file with wrong magic (not NCLG format)', () => {
      createSmartFoldersDoc(sdId);

      // Build a fake file with wrong magic
      const fake = new Uint8Array([0x00, 0x01, 0x02, 0x03, 0x01, 0xff]);
      const fakeBase64 = uint8ArrayToBase64(fake);

      const recordCount = applySmartFoldersLogFile(sdId, fakeBase64);
      expect(recordCount).toBe(0);
    });

    it('should return 0 for a file shorter than 5 bytes', () => {
      createSmartFoldersDoc(sdId);
      const tooShort = uint8ArrayToBase64(new Uint8Array([0x4e, 0x43]));
      expect(applySmartFoldersLogFile(sdId, tooShort)).toBe(0);
    });
  });
});
