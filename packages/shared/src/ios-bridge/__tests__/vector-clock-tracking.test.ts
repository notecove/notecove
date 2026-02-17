/**
 * Vector Clock Tracking Tests for Folder and Project Operations
 *
 * Verifies that applyFolderTreeLogFile and applyProjectsLogFile
 * correctly track vector clocks when filenames are provided.
 */

import * as Y from 'yjs';
import { FolderTreeDoc } from '../../crdt/folder-tree-doc.js';
import { ProjectsDoc } from '../../crdt/projects-doc.js';
import { createLogFile } from '../../storage/binary-format.js';
import {
  createFolderTree,
  applyFolderTreeLogFile,
  getFolderVectorClock,
  closeFolderTree,
} from '../folder-operations.js';
import {
  createProjectsDoc,
  applyProjectsLogFile,
  getProjectsVectorClock,
  closeProjectsDoc,
} from '../project-operations.js';
import {
  openFolderTrees,
  openProjectsDocs,
  folderVectorClocks,
  projectsVectorClocks,
} from '../state.js';

// Helper: encode Uint8Array to base64
function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binaryString = '';
  for (let i = 0; i < bytes.length; i++) {
    binaryString += String.fromCharCode(bytes[i]!);
  }
  return btoa(binaryString);
}

describe('Folder Vector Clock Tracking', () => {
  const sdId = 'test-sd-folders';

  beforeEach(() => {
    openFolderTrees.clear();
    folderVectorClocks.clear();
  });

  afterEach(() => {
    try {
      closeFolderTree(sdId);
    } catch {
      // ignore
    }
  });

  it('should return empty vector clock when no tracking has occurred', () => {
    const clock = getFolderVectorClock(sdId);
    expect(clock).toBe('{}');
  });

  it('should track vector clock when filename is provided', () => {
    createFolderTree(sdId);

    // Create a folder tree update to use as log file content
    const folderTree = new FolderTreeDoc(sdId + '-helper');
    let updateBytes: Uint8Array | null = null;
    folderTree.doc.on('update', (update: Uint8Array) => {
      updateBytes = update;
    });
    folderTree.createFolder({
      id: 'folder-1',
      name: 'Test Folder',
      parentId: null,
      sdId,
      order: 0,
      deleted: false,
    });

    expect(updateBytes).not.toBeNull();

    // Create a log file with sequence=1
    const logFile = createLogFile([{ data: updateBytes!, sequence: 1, timestamp: Date.now() }]);
    const logBase64 = uint8ArrayToBase64(logFile);

    // Apply with filename (triggers tracking)
    const filename = 'profile1.instance1.1700000000000.crdtlog';
    const applied = applyFolderTreeLogFile(sdId, logBase64, filename);

    expect(applied).toBe(1);

    // Check vector clock
    const clockJson = getFolderVectorClock(sdId);
    const clock = JSON.parse(clockJson);
    expect(clock['instance1']).toBeDefined();
    expect(clock['instance1'].sequence).toBe(1);
    expect(clock['instance1'].file).toBe(filename);

    folderTree.destroy();
  });

  it('should not track vector clock when no filename is provided', () => {
    createFolderTree(sdId);

    const folderTree = new FolderTreeDoc(sdId + '-helper');
    let updateBytes: Uint8Array | null = null;
    folderTree.doc.on('update', (update: Uint8Array) => {
      updateBytes = update;
    });
    folderTree.createFolder({
      id: 'folder-2',
      name: 'Untracked Folder',
      parentId: null,
      sdId,
      order: 0,
      deleted: false,
    });

    const logFile = createLogFile([{ data: updateBytes!, sequence: 1, timestamp: Date.now() }]);
    const logBase64 = uint8ArrayToBase64(logFile);

    // Apply WITHOUT filename (backward compat)
    const applied = applyFolderTreeLogFile(sdId, logBase64);
    expect(applied).toBe(1);

    // Vector clock should still be empty
    const clockJson = getFolderVectorClock(sdId);
    expect(clockJson).toBe('{}');

    folderTree.destroy();
  });

  it('should skip records already seen by vector clock', () => {
    createFolderTree(sdId);

    const folderTree = new FolderTreeDoc(sdId + '-helper');
    const updates: Uint8Array[] = [];
    folderTree.doc.on('update', (update: Uint8Array) => {
      updates.push(update);
    });

    // Create two folders (two updates, seq 1 and 2)
    folderTree.createFolder({
      id: 'folder-a',
      name: 'Folder A',
      parentId: null,
      sdId,
      order: 0,
      deleted: false,
    });
    folderTree.createFolder({
      id: 'folder-b',
      name: 'Folder B',
      parentId: null,
      sdId,
      order: 1,
      deleted: false,
    });

    expect(updates.length).toBe(2);

    const filename = 'profile1.instance1.1700000000000.crdtlog';

    // First apply: file with seq 1 only
    const logFile1 = createLogFile([{ data: updates[0]!, sequence: 1, timestamp: Date.now() }]);
    applyFolderTreeLogFile(sdId, uint8ArrayToBase64(logFile1), filename);

    const clock1 = JSON.parse(getFolderVectorClock(sdId));
    expect(clock1['instance1'].sequence).toBe(1);

    // Second apply: same file now has seq 1 and seq 2 (appended)
    const logFile2 = createLogFile([
      { data: updates[0]!, sequence: 1, timestamp: Date.now() },
      { data: updates[1]!, sequence: 2, timestamp: Date.now() },
    ]);
    const applied2 = applyFolderTreeLogFile(sdId, uint8ArrayToBase64(logFile2), filename);

    // Should only apply the new record (seq 2)
    expect(applied2).toBe(1);

    const clock2 = JSON.parse(getFolderVectorClock(sdId));
    expect(clock2['instance1'].sequence).toBe(2);

    folderTree.destroy();
  });
});

describe('Projects Vector Clock Tracking', () => {
  const sdId = 'test-sd-projects';

  beforeEach(() => {
    openProjectsDocs.clear();
    projectsVectorClocks.clear();
  });

  afterEach(() => {
    try {
      closeProjectsDoc(sdId);
    } catch {
      // ignore
    }
  });

  it('should return empty vector clock when no tracking has occurred', () => {
    const clock = getProjectsVectorClock(sdId);
    expect(clock).toBe('{}');
  });

  it('should track vector clock when filename is provided', () => {
    createProjectsDoc(sdId);

    // Create a projects update
    const tempDoc = ProjectsDoc.create(sdId + '-helper');
    let updateBytes: Uint8Array | null = null;
    tempDoc.doc.on('update', (update: Uint8Array) => {
      updateBytes = update;
    });
    tempDoc.createProject({
      name: 'Test Project',
      slugPrefix: 'TST',
    });

    expect(updateBytes).not.toBeNull();

    // Create a log file with this update
    const logFile = createLogFile([{ data: updateBytes!, sequence: 1, timestamp: Date.now() }]);
    const logBase64 = uint8ArrayToBase64(logFile);

    const filename = 'profile1.desktop-1.1700000000000.crdtlog';
    const applied = applyProjectsLogFile(sdId, logBase64, filename);

    expect(applied).toBe(1);

    // Check vector clock
    const clockJson = getProjectsVectorClock(sdId);
    const clock = JSON.parse(clockJson);
    expect(clock['desktop-1']).toBeDefined();
    expect(clock['desktop-1'].sequence).toBe(1);
    expect(clock['desktop-1'].file).toBe(filename);

    tempDoc.destroy();
  });

  it('should not track vector clock when no filename is provided', () => {
    createProjectsDoc(sdId);

    const tempDoc = ProjectsDoc.create(sdId + '-helper');
    let updateBytes: Uint8Array | null = null;
    tempDoc.doc.on('update', (update: Uint8Array) => {
      updateBytes = update;
    });
    tempDoc.createProject({
      name: 'Untracked Project',
      slugPrefix: 'UNT',
    });

    const logFile = createLogFile([{ data: updateBytes!, sequence: 1, timestamp: Date.now() }]);
    const logBase64 = uint8ArrayToBase64(logFile);

    // Apply WITHOUT filename
    const applied = applyProjectsLogFile(sdId, logBase64);
    expect(applied).toBe(1);

    // Vector clock should still be empty
    const clockJson = getProjectsVectorClock(sdId);
    expect(clockJson).toBe('{}');

    tempDoc.destroy();
  });

  it('should track multiple instances in vector clock', () => {
    createProjectsDoc(sdId);

    const tempDoc = ProjectsDoc.create(sdId + '-helper');
    const updates: Uint8Array[] = [];
    tempDoc.doc.on('update', (update: Uint8Array) => {
      updates.push(update);
    });
    tempDoc.createProject({ name: 'Project A', slugPrefix: 'PA' });
    tempDoc.createProject({ name: 'Project B', slugPrefix: 'PB' });

    expect(updates.length).toBe(2);

    // File from instance 1 with seq 1
    const file1 = createLogFile([{ data: updates[0]!, sequence: 1, timestamp: Date.now() }]);
    applyProjectsLogFile(
      sdId,
      uint8ArrayToBase64(file1),
      'profile1.instance1.1700000000000.crdtlog'
    );

    // File from instance 2 with seq 3
    const file2 = createLogFile([{ data: updates[1]!, sequence: 3, timestamp: Date.now() }]);
    applyProjectsLogFile(
      sdId,
      uint8ArrayToBase64(file2),
      'profile1.instance2.1700000000000.crdtlog'
    );

    const clock = JSON.parse(getProjectsVectorClock(sdId));
    expect(clock['instance1'].sequence).toBe(1);
    expect(clock['instance2'].sequence).toBe(3);

    tempDoc.destroy();
  });
});
