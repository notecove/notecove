/**
 * Tests for note/task discovery
 *
 * Verifies that discoverNewItems scans both notes/ and tasks/ directories,
 * correctly importing items that exist on disk but not in the database.
 */

import { discoverNewItems, discoverAllSDs } from '../note-discovery';
import * as fs from 'fs/promises';
import * as Y from 'yjs';

// Mock electron
jest.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: jest.fn().mockReturnValue([]),
  },
}));

// Mock safe-broadcast
jest.mock('../safe-broadcast', () => ({
  safeBroadcast: jest.fn(),
}));

// Mock mainLogger so we can assert on debug/error calls without console noise
jest.mock('../logger', () => ({
  mainLogger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

// Deletion logs are read through the SD file system adapter
const mockSdReadFile = jest.fn();
jest.mock('../storage/sd-file-system', () => ({
  getSdFileSystem: () => ({ readFile: mockSdReadFile }),
}));

// Mock fs/promises
jest.mock('fs/promises');
const mockFs = fs as jest.Mocked<typeof fs>;

describe('discoverNewItems', () => {
  let mockDatabase: any;

  let mockCrdtManager: any;

  let mockTaskRepo: any;

  beforeEach(() => {
    jest.clearAllMocks();

    mockTaskRepo = {
      getTask: jest.fn().mockResolvedValue(null),
      upsertTaskFromSync: jest.fn().mockResolvedValue({ id: 'test-task' }),
      syncRelationshipsFromCRDT: jest.fn().mockResolvedValue(undefined),
    };

    mockDatabase = {
      getNote: jest.fn().mockResolvedValue(null),
      upsertNote: jest.fn().mockResolvedValue(undefined),
      upsertFolder: jest.fn().mockResolvedValue(undefined),
      getTaskRepository: jest.fn().mockReturnValue(mockTaskRepo),
      // syncNoteIndexes dependencies (needed by importNote after tag-indexing fix)
      getTagsForNote: jest.fn().mockResolvedValue([]),
      getTagByName: jest.fn().mockResolvedValue(null),
      createTag: jest.fn().mockResolvedValue({ id: 'tag-id', name: 'tag' }),
      addTagToNote: jest.fn().mockResolvedValue(undefined),
      removeTagFromNote: jest.fn().mockResolvedValue(undefined),
      getLinksFromNote: jest.fn().mockResolvedValue([]),
      addLink: jest.fn().mockResolvedValue(false),
      removeLink: jest.fn().mockResolvedValue(undefined),
      getTaskLinksFromNote: jest.fn().mockResolvedValue([]),
      addTaskLink: jest.fn().mockResolvedValue(false),
      removeTaskLink: jest.fn().mockResolvedValue(undefined),
      getFolderLinksFromNote: jest.fn().mockResolvedValue([]),
      addFolderLink: jest.fn().mockResolvedValue(false),
      removeFolderLink: jest.fn().mockResolvedValue(undefined),
    };

    const createMockDoc = (isTask: boolean) => {
      const doc = new Y.Doc();
      const content = doc.getXmlFragment('content');
      // Add some content so it's not empty
      const text = new Y.XmlText('Test content');
      content.insert(0, [text]);

      // Set metadata
      const metadata = doc.getMap('metadata');
      doc.transact(() => {
        metadata.set('sdId', 'test-sd');
        metadata.set('created', 1000);
        metadata.set('modified', 2000);
        metadata.set('deleted', false);
        metadata.set('pinned', false);
        metadata.set('folderId', null);
        if (isTask) {
          metadata.set('isTask', true);
          metadata.set('projectId', 'project-1');
          metadata.set('title', 'Test Task');
        }
      });

      return doc;
    };

    mockCrdtManager = {
      loadNoteForImport: jest
        .fn()
        .mockImplementation((_noteId: string, _sdId: string, isTask?: boolean) => {
          const doc = createMockDoc(isTask ?? false);
          return Promise.resolve({ doc, vectorClock: {}, isTask: isTask ?? false });
        }),
      loadFolderTree: jest.fn().mockResolvedValue({
        getActiveFolders: jest.fn().mockReturnValue([]),
      }),
      saveImportSnapshot: jest.fn().mockResolvedValue(undefined),
    };

    // Default: no directories exist
    mockFs.readdir.mockRejectedValue(new Error('ENOENT'));
    mockFs.stat.mockResolvedValue({ isDirectory: () => true } as any);
    mockFs.readFile.mockResolvedValue('');
    mockSdReadFile.mockResolvedValue(new Uint8Array());
  });

  it('should scan notes/ directory and discover notes', async () => {
    // Setup: sharded notes directory with one note
    mockFs.readdir.mockImplementation(async (path) => {
      const p = String(path).replace(/\\/g, '/');
      if (p.endsWith('/notes')) return ['a'] as any;
      if (p.endsWith('/notes/a')) return ['b'] as any;
      if (p.endsWith('/notes/a/b')) return ['abcdef123456'] as any;
      if (p.endsWith('/tasks')) throw new Error('ENOENT');
      if (p.endsWith('/deleted') || p.endsWith('/deletion')) throw new Error('ENOENT');
      return [] as any;
    });

    const discovered = await discoverNewItems(
      'test-sd',
      '/sd/path',
      mockDatabase as any,
      mockCrdtManager as any
    );

    expect(discovered.size).toBe(1);
    expect(discovered.has('abcdef123456')).toBe(true);
    expect(mockDatabase.upsertNote).toHaveBeenCalled();
  });

  it('should scan tasks/ directory and discover tasks', async () => {
    // Setup: sharded tasks directory with one task, no notes
    const taskDoc = new Y.Doc();
    const metadata = taskDoc.getMap('metadata');
    taskDoc.transact(() => {
      metadata.set('sdId', 'test-sd');
      metadata.set('created', 1000);
      metadata.set('modified', 2000);
      metadata.set('deleted', false);
      metadata.set('pinned', false);
      metadata.set('folderId', null);
      metadata.set('isTask', true);
      metadata.set('projectId', 'project-1');
      metadata.set('title', 'Discovered Task');
    });

    mockCrdtManager.loadNoteForImport.mockResolvedValue({
      doc: taskDoc,
      vectorClock: {},
      isTask: true,
    });

    mockFs.readdir.mockImplementation(async (path) => {
      const p = String(path).replace(/\\/g, '/');
      if (p.endsWith('/notes')) throw new Error('ENOENT');
      if (p.endsWith('/tasks')) return ['t'] as any;
      if (p.endsWith('/tasks/t')) return ['a'] as any;
      if (p.endsWith('/tasks/t/a')) return ['taskid123456'] as any;
      if (p.endsWith('/deleted') || p.endsWith('/deletion')) throw new Error('ENOENT');
      return [] as any;
    });

    const discovered = await discoverNewItems(
      'test-sd',
      '/sd/path',
      mockDatabase as any,
      mockCrdtManager as any
    );

    expect(discovered.size).toBe(1);
    expect(discovered.has('taskid123456')).toBe(true);
    // Should pass isTask=true hint so CRDT loads from tasks/ directory
    expect(mockCrdtManager.loadNoteForImport).toHaveBeenCalledWith('taskid123456', 'test-sd', true);
    // Should call task upsert, not note upsert (second arg is db for syncNoteIndexes)
    expect(mockTaskRepo.upsertTaskFromSync).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'taskid123456',
        title: 'Discovered Task',
        projectId: 'project-1',
      }),
      expect.anything()
    );
  });

  it('should pass isTask=false hint for notes from notes/ directory', async () => {
    mockFs.readdir.mockImplementation(async (path) => {
      const p = String(path).replace(/\\/g, '/');
      if (p.endsWith('/notes')) return ['a'] as any;
      if (p.endsWith('/notes/a')) return ['b'] as any;
      if (p.endsWith('/notes/a/b')) return ['noteid123456'] as any;
      if (p.endsWith('/tasks')) throw new Error('ENOENT');
      if (p.endsWith('/deleted') || p.endsWith('/deletion')) throw new Error('ENOENT');
      return [] as any;
    });

    await discoverNewItems('test-sd', '/sd/path', mockDatabase as any, mockCrdtManager as any);

    // Should pass isTask=false hint so CRDT loads from notes/ directory
    expect(mockCrdtManager.loadNoteForImport).toHaveBeenCalledWith(
      'noteid123456',
      'test-sd',
      false
    );
  });

  it('should skip items found in deletion logs', async () => {
    // Setup: one note on disk, but it's in the deletion log
    mockFs.readdir.mockImplementation(async (path) => {
      const p = String(path).replace(/\\/g, '/');
      if (p.endsWith('/notes')) return ['a'] as any;
      if (p.endsWith('/notes/a')) return ['b'] as any;
      if (p.endsWith('/notes/a/b')) return ['abcdef123456'] as any;
      if (p.endsWith('/tasks')) throw new Error('ENOENT');
      if (p.endsWith('/deleted')) return ['instance.log'] as any;
      if (p.endsWith('/deletion')) throw new Error('ENOENT');
      return [] as any;
    });
    mockSdReadFile.mockResolvedValue(new TextEncoder().encode('note|abcdef123456|1000|{}\n'));

    const discovered = await discoverNewItems(
      'test-sd',
      '/sd/path',
      mockDatabase as any,
      mockCrdtManager as any
    );

    expect(discovered.size).toBe(0);
    expect(mockCrdtManager.loadNoteForImport).not.toHaveBeenCalled();
  });

  it('should allow empty-content tasks (title-only) during discovery', async () => {
    // Setup: task with empty content but valid metadata
    const taskDoc = new Y.Doc();
    // No content added — empty XmlFragment
    const metadata = taskDoc.getMap('metadata');
    taskDoc.transact(() => {
      metadata.set('sdId', 'test-sd');
      metadata.set('created', 1000);
      metadata.set('modified', 2000);
      metadata.set('deleted', false);
      metadata.set('pinned', false);
      metadata.set('folderId', null);
      metadata.set('isTask', true);
      metadata.set('projectId', 'project-1');
      metadata.set('title', 'Title-Only Task');
    });

    mockCrdtManager.loadNoteForImport.mockResolvedValue({
      doc: taskDoc,
      vectorClock: {},
      isTask: true,
    });

    mockFs.readdir.mockImplementation(async (path) => {
      const p = String(path).replace(/\\/g, '/');
      if (p.endsWith('/notes')) throw new Error('ENOENT');
      if (p.endsWith('/tasks')) return ['t'] as any;
      if (p.endsWith('/tasks/t')) return ['a'] as any;
      if (p.endsWith('/tasks/t/a')) return ['taskempty12345'] as any;
      if (p.endsWith('/deleted') || p.endsWith('/deletion')) throw new Error('ENOENT');
      return [] as any;
    });

    const discovered = await discoverNewItems(
      'test-sd',
      '/sd/path',
      mockDatabase as any,
      mockCrdtManager as any
    );

    expect(discovered.size).toBe(1);
    expect(mockTaskRepo.upsertTaskFromSync).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'taskempty12345',
        title: 'Title-Only Task',
      }),
      expect.anything()
    );
  });

  it('should upgrade orphan note to task when task exists on disk but was mis-imported as note', async () => {
    // Setup: task exists in tasks/ directory on disk, but was previously imported as a note
    const taskDoc = new Y.Doc();
    const metadata = taskDoc.getMap('metadata');
    taskDoc.transact(() => {
      metadata.set('sdId', 'test-sd');
      metadata.set('created', 1000);
      metadata.set('modified', 2000);
      metadata.set('deleted', false);
      metadata.set('pinned', false);
      metadata.set('folderId', null);
      metadata.set('isTask', true);
      metadata.set('projectId', 'project-1');
      metadata.set('title', 'Orphan Task');
    });

    mockCrdtManager.loadNoteForImport.mockResolvedValue({
      doc: taskDoc,
      vectorClock: {},
      isTask: true,
    });

    // Task is NOT in tasks table (getTask returns null)
    mockTaskRepo.getTask.mockResolvedValue(null);

    // BUT task IS in notes table as an orphan (getNote returns a record)
    mockDatabase.getNote.mockResolvedValue({
      id: 'orphantask12345',
      title: 'Untitled',
      sdId: 'test-sd',
    });

    mockFs.readdir.mockImplementation(async (path) => {
      const p = String(path).replace(/\\/g, '/');
      if (p.endsWith('/notes')) throw new Error('ENOENT');
      if (p.endsWith('/tasks')) return ['o'] as any;
      if (p.endsWith('/tasks/o')) return ['r'] as any;
      if (p.endsWith('/tasks/o/r')) return ['orphantask12345'] as any;
      if (p.endsWith('/deleted') || p.endsWith('/deletion')) throw new Error('ENOENT');
      return [] as any;
    });

    const discovered = await discoverNewItems(
      'test-sd',
      '/sd/path',
      mockDatabase as any,
      mockCrdtManager as any
    );

    expect(discovered.size).toBe(1);
    // Should update existing note record with correct metadata
    expect(mockDatabase.upsertNote).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'orphantask12345',
        title: 'Orphan Task',
      })
    );
    // Should also create the task record
    expect(mockTaskRepo.upsertTaskFromSync).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'orphantask12345',
        title: 'Orphan Task',
        projectId: 'project-1',
      }),
      expect.anything()
    );
  });

  it('should populate note_tags when importing a note (bug: importNote skips tag indexing)', async () => {
    // Bug: importNote calls upsertNote but does NOT call syncNoteIndexes, so note_tags
    // entries are never created for discovered notes. This means tag-filtered smart
    // folder queries return 0 results for notes imported via discovery.
    //
    // Note content contains "#ios" tag — after fix, getTagByName/createTag/addTagToNote
    // must be called so the note appears in tag-filtered queries.

    const noteDoc = new Y.Doc();
    const content = noteDoc.getXmlFragment('content');
    const text = new Y.XmlText('#ios tagged note content');
    content.insert(0, [text]);
    const metadata = noteDoc.getMap('metadata');
    noteDoc.transact(() => {
      metadata.set('sdId', 'test-sd');
      metadata.set('created', 1000);
      metadata.set('modified', 2000);
      metadata.set('deleted', false);
      metadata.set('pinned', false);
      metadata.set('folderId', null);
    });

    mockCrdtManager.loadNoteForImport.mockResolvedValue({
      doc: noteDoc,
      vectorClock: {},
      isTask: false,
    });

    mockFs.readdir.mockImplementation(async (path) => {
      const p = String(path).replace(/\\/g, '/');
      if (p.endsWith('/notes')) return ['a'] as any;
      if (p.endsWith('/notes/a')) return ['b'] as any;
      if (p.endsWith('/notes/a/b')) return ['taggednoteid12'] as any;
      if (p.endsWith('/tasks')) throw new Error('ENOENT');
      if (p.endsWith('/deleted') || p.endsWith('/deletion')) throw new Error('ENOENT');
      return [] as any;
    });

    // Add tag-related mocks to the database (needed by syncNoteIndexes after fix)
    mockDatabase.getTagsForNote = jest.fn().mockResolvedValue([]);
    mockDatabase.getTagByName = jest.fn().mockResolvedValue(null);
    mockDatabase.createTag = jest.fn().mockResolvedValue({ id: 'new-tag-id', name: 'ios' });
    mockDatabase.addTagToNote = jest.fn().mockResolvedValue(undefined);
    mockDatabase.removeTagFromNote = jest.fn().mockResolvedValue(undefined);
    mockDatabase.getLinksFromNote = jest.fn().mockResolvedValue([]);
    mockDatabase.addLink = jest.fn().mockResolvedValue(false);
    mockDatabase.removeLink = jest.fn().mockResolvedValue(undefined);
    mockDatabase.getTaskLinksFromNote = jest.fn().mockResolvedValue([]);
    mockDatabase.addTaskLink = jest.fn().mockResolvedValue(false);
    mockDatabase.removeTaskLink = jest.fn().mockResolvedValue(undefined);
    mockDatabase.getFolderLinksFromNote = jest.fn().mockResolvedValue([]);
    mockDatabase.addFolderLink = jest.fn().mockResolvedValue(false);
    mockDatabase.removeFolderLink = jest.fn().mockResolvedValue(undefined);

    await discoverNewItems('test-sd', '/sd/path', mockDatabase as any, mockCrdtManager as any);

    // After fix: importNote must call syncNoteIndexes which populates note_tags
    expect(mockDatabase.getTagsForNote).toHaveBeenCalledWith('taggednoteid12');
    expect(mockDatabase.addTagToNote).toHaveBeenCalledWith('taggednoteid12', 'new-tag-id');
  });

  it('should defer tasks that fail with FOREIGN KEY constraint to the post-sync pass', async () => {
    // Bug: when a new profile connects to an existing SD, tasks may be discovered before
    // their parent project is imported into the database. The tasks table has a FK constraint
    // on project_id → projects(id). Without special handling, these errors are logged as
    // errors and the tasks are permanently dropped.
    //
    // Fix: FK-failed tasks are logged (not error-logged) and deferred. index.ts runs a
    // second discoverAllSDs pass after all initial syncs complete, at which point the
    // project is available and the task imports successfully.

    const taskDoc = new Y.Doc();
    const metadata = taskDoc.getMap('metadata');
    taskDoc.transact(() => {
      metadata.set('sdId', 'test-sd');
      metadata.set('created', 1000);
      metadata.set('modified', 2000);
      metadata.set('deleted', false);
      metadata.set('pinned', false);
      metadata.set('folderId', null);
      metadata.set('isTask', true);
      metadata.set('projectId', 'project-1');
      metadata.set('title', 'FK Deferred Task');
    });

    mockCrdtManager.loadNoteForImport.mockResolvedValue({
      doc: taskDoc,
      vectorClock: {},
      isTask: true,
    });

    // Task fails with FK constraint (project not yet in DB)
    const err = new Error('FOREIGN KEY constraint failed');
    err.name = 'SqliteError';
    mockTaskRepo.upsertTaskFromSync.mockRejectedValue(err);

    mockFs.readdir.mockImplementation(async (path) => {
      const p = String(path).replace(/\\/g, '/');
      if (p.endsWith('/notes')) throw new Error('ENOENT');
      if (p.endsWith('/tasks')) return ['f'] as any;
      if (p.endsWith('/tasks/f')) return ['k'] as any;
      if (p.endsWith('/tasks/f/k')) return ['fkdefer-task-1'] as any;
      if (p.endsWith('/deleted') || p.endsWith('/deletion')) throw new Error('ENOENT');
      return [] as any;
    });

    const { mainLogger } = await import('../logger.js');

    const discovered = await discoverNewItems(
      'test-sd',
      '/sd/path',
      mockDatabase as any,
      mockCrdtManager as any
    );

    // Task is NOT discovered in this pass (project not ready)
    expect(discovered.has('fkdefer-task-1')).toBe(false);

    // Should log a deferred debug message (not an error)
    expect(mainLogger.debug).toHaveBeenCalledWith(
      expect.stringContaining('deferred to post-sync pass')
    );
    // Should NOT log an error for FK failures — that would be confusing/misleading
    expect(mainLogger.error).not.toHaveBeenCalledWith(
      expect.stringContaining('Failed to import'),
      expect.anything()
    );

    // Simulate the post-sync pass: project is now available, task imports successfully
    mockTaskRepo.upsertTaskFromSync.mockResolvedValue({ id: 'fkdefer-task-1' });
    // Reset getTask to return null (task not in DB yet)
    mockTaskRepo.getTask.mockResolvedValue(null);

    const discovered2 = await discoverNewItems(
      'test-sd',
      '/sd/path',
      mockDatabase as any,
      mockCrdtManager as any
    );

    // Task should be discovered in the second pass
    expect(discovered2.has('fkdefer-task-1')).toBe(true);
  });
});

describe('discoverAllSDs', () => {
  let mockDatabase: any; // NOSONAR - test mock
  let mockCrdtManager: any; // NOSONAR - test mock

  beforeEach(() => {
    jest.clearAllMocks();

    const mockTaskRepo = {
      getTask: jest.fn().mockResolvedValue(null),
      upsertTaskFromSync: jest.fn().mockResolvedValue({ id: 'test-task' }),
      syncRelationshipsFromCRDT: jest.fn().mockResolvedValue(undefined),
    };

    mockDatabase = {
      getNote: jest.fn().mockResolvedValue(null),
      upsertNote: jest.fn().mockResolvedValue(undefined),
      upsertFolder: jest.fn().mockResolvedValue(undefined),
      getTaskRepository: jest.fn().mockReturnValue(mockTaskRepo),
    };

    mockCrdtManager = {
      loadNoteForImport: jest
        .fn()
        .mockResolvedValue({ doc: new Y.Doc(), vectorClock: {}, isTask: false }),
      loadFolderTree: jest
        .fn()
        .mockResolvedValue({ getActiveFolders: jest.fn().mockReturnValue([]) }),
      saveImportSnapshot: jest.fn().mockResolvedValue(undefined),
    };

    // Default: no directories exist (nothing to discover)
    (fs.readdir as jest.Mock).mockRejectedValue(new Error('ENOENT'));
    (fs.stat as jest.Mock).mockResolvedValue({ isDirectory: () => true } as any);
    (fs.readFile as jest.Mock).mockResolvedValue('');
  });

  it('should call discoverNewItems for each SD and return total count', async () => {
    const sds = [
      { id: 'sd-1', path: '/sd1' },
      { id: 'sd-2', path: '/sd2' },
    ];

    const totalDiscovered = await discoverAllSDs(sds, mockDatabase, mockCrdtManager);

    // Both SDs processed (nothing to discover, so 0 total)
    expect(totalDiscovered).toBe(0);
  });

  it('should continue processing remaining SDs if one fails', async () => {
    const sds = [
      { id: 'sd-fail', path: '/sd-fail' },
      { id: 'sd-ok', path: '/sd-ok' },
    ];

    // First SD: setup a note so discoverNewItems succeeds but then throws
    // We simulate the error by making loadNoteForImport throw for one SD
    (fs.readdir as jest.Mock).mockImplementation(async (path: unknown) => {
      const p = String(path).replace(/\\/g, '/');
      if (p.includes('sd-fail') && p.endsWith('/notes')) throw new Error('Permission denied');
      if (p.includes('sd-ok') && p.endsWith('/notes')) return ['a'] as any;
      if (p.includes('sd-ok') && p.endsWith('/notes/a')) return ['b'] as any;
      if (p.includes('sd-ok') && p.endsWith('/notes/a/b')) return ['noteid-ok'] as any;
      throw new Error('ENOENT');
    });

    // sd-ok: note already in db (no upsert needed), but it's discovered
    mockDatabase.getNote.mockResolvedValue({ id: 'noteid-ok' }); // already exists → skip import

    const totalDiscovered = await discoverAllSDs(sds, mockDatabase, mockCrdtManager);

    // sd-fail threw during readdir, sd-ok found 0 new items (already in db)
    expect(totalDiscovered).toBe(0);
    // Should NOT throw — errors are caught per-SD
  });
});
