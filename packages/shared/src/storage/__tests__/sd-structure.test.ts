import { SyncDirectoryStructure } from '../sd-structure.js';
import type { FileSystemAdapter, SyncDirectoryConfig } from '../types.js';
import type { EntityId } from '../../types.js';

/**
 * Mock file system adapter for testing
 */
class MockFileSystemAdapter implements FileSystemAdapter {
  private files = new Map<string, Uint8Array>();
  private dirs = new Set<string>();

  /* eslint-disable @typescript-eslint/require-await */
  async exists(path: string): Promise<boolean> {
    return this.dirs.has(path) || this.files.has(path);
  }

  async mkdir(path: string): Promise<void> {
    // Add all parent directories too (like mkdir -p)
    const parts = path.split('/').filter((p) => p.length > 0);
    let currentPath = '';
    for (const part of parts) {
      currentPath += '/' + part;
      this.dirs.add(currentPath);
    }
  }

  async readFile(path: string): Promise<Uint8Array> {
    const storedData = this.files.get(path);
    if (!storedData) {
      throw new Error(`File not found: ${path}`);
    }

    // Check for empty file
    if (storedData.length === 0) {
      throw new Error(`File is empty: ${path}`);
    }

    // Check flag byte (first byte of file)
    const flagByte = storedData[0];

    if (flagByte === 0x00) {
      // File is still being written
      throw new Error(`File is incomplete (still being written): ${path}`);
    }

    if (flagByte !== 0x01) {
      // Invalid flag byte - file may be corrupted or from old version
      throw new Error(`Invalid file format (flag byte: 0x${flagByte.toString(16)}): ${path}`);
    }

    // Return actual data (strip flag byte)
    return storedData.subarray(1);
  }

  async writeFile(path: string, data: Uint8Array): Promise<void> {
    // Prepend 0x01 flag byte (ready) to simulate the flag byte protocol
    const flaggedData = new Uint8Array(1 + data.length);
    flaggedData[0] = 0x01; // Ready flag
    flaggedData.set(data, 1);
    this.files.set(path, flaggedData);
  }

  async deleteFile(path: string): Promise<void> {
    this.files.delete(path);
  }

  async listFiles(path: string): Promise<string[]> {
    const result: string[] = [];
    const prefix = path + '/';

    // List directories
    for (const dir of this.dirs) {
      if (dir.startsWith(prefix) && !dir.slice(prefix.length).includes('/')) {
        result.push(dir.slice(prefix.length));
      }
    }

    // List files
    for (const file of this.files.keys()) {
      if (file.startsWith(prefix) && !file.slice(prefix.length).includes('/')) {
        result.push(file.slice(prefix.length));
      }
    }

    return result;
  }

  joinPath(...segments: string[]): string {
    return segments.join('/');
  }

  basename(path: string): string {
    const parts = path.split('/');
    return parts[parts.length - 1] || '';
  }
  /* eslint-enable @typescript-eslint/require-await */

  // Test helpers
  reset() {
    this.files.clear();
    this.dirs.clear();
  }

  getDir(path: string): boolean {
    return this.dirs.has(path);
  }
}

describe('SyncDirectoryStructure', () => {
  let fs: MockFileSystemAdapter;
  let config: SyncDirectoryConfig;
  let sdStructure: SyncDirectoryStructure;

  beforeEach(() => {
    fs = new MockFileSystemAdapter();
    config = {
      id: 'sd-test',
      path: '/test/sd',
      label: 'Test SD',
    };
    sdStructure = new SyncDirectoryStructure(fs, config);
  });

  describe('getPaths', () => {
    it('should return correct SD paths', () => {
      const paths = sdStructure.getPaths();

      expect(paths.root).toBe('/test/sd');
      expect(paths.notes).toBe('/test/sd/notes');
      expect(paths.tasks).toBe('/test/sd/tasks');
      expect(paths.folders).toBe('/test/sd/folders');
      expect(paths.activity).toBe('/test/sd/activity');
      expect(paths.profiles).toBe('/test/sd/profiles');
      expect(paths.projects).toBe('/test/sd/projects');
      expect(paths.virtualFolders).toBe('/test/sd/virtual-folders');
      expect(paths.deleted).toBe('/test/sd/deleted');
    });
  });

  describe('getNotePaths', () => {
    it('should return correct sharded note paths', () => {
      const noteId = 'note-123' as EntityId;
      const paths = sdStructure.getNotePaths(noteId);

      // Should use sharding: notes/n/o/note-123
      expect(paths.root).toBe('/test/sd/notes/n/o/note-123');
      expect(paths.updates).toBe('/test/sd/notes/n/o/note-123/updates');
      expect(paths.snapshots).toBe('/test/sd/notes/n/o/note-123/snapshots');
      expect(paths.logs).toBe('/test/sd/notes/n/o/note-123/logs');
    });

    it('should shard based on first two characters', () => {
      const noteId1 = 'abc123' as EntityId;
      const paths1 = sdStructure.getNotePaths(noteId1);
      expect(paths1.root).toBe('/test/sd/notes/a/b/abc123');

      const noteId2 = 'xyz789' as EntityId;
      const paths2 = sdStructure.getNotePaths(noteId2);
      expect(paths2.root).toBe('/test/sd/notes/x/y/xyz789');
    });
  });

  describe('getFolderPaths', () => {
    it('should return correct folder paths', () => {
      const paths = sdStructure.getFolderPaths();

      expect(paths.root).toBe('/test/sd/folders');
      expect(paths.updates).toBe('/test/sd/folders/updates');
    });
  });

  describe('initialize', () => {
    it('should create all necessary directories', async () => {
      await sdStructure.initialize();

      expect(fs.getDir('/test/sd')).toBe(true);
      expect(fs.getDir('/test/sd/notes')).toBe(true);
      expect(fs.getDir('/test/sd/tasks')).toBe(true);
      expect(fs.getDir('/test/sd/folders')).toBe(true);
      expect(fs.getDir('/test/sd/activity')).toBe(true);
      expect(fs.getDir('/test/sd/profiles')).toBe(true);
      expect(fs.getDir('/test/sd/projects')).toBe(true);
      expect(fs.getDir('/test/sd/virtual-folders')).toBe(true);
      expect(fs.getDir('/test/sd/deleted')).toBe(true);
      // Note: folders/ subdirectories (folder-tree/, projects/) are created on-demand

      // Should write SD_VERSION file
      const versionData = await fs.readFile('/test/sd/SD_VERSION');
      const version = new TextDecoder().decode(versionData);
      expect(version).toBe('1');
    });

    it('should write SD_VERSION 2 for an encrypted SD', async () => {
      await sdStructure.initialize({ encrypted: true });

      const version = new TextDecoder().decode(await fs.readFile('/test/sd/SD_VERSION'));
      expect(version).toBe('2');
    });

    it('does not downgrade an existing encrypted SD_VERSION when initialized without options', async () => {
      await sdStructure.initialize({ encrypted: true });
      await sdStructure.initialize();

      const version = new TextDecoder().decode(await fs.readFile('/test/sd/SD_VERSION'));
      expect(version).toBe('2');
    });
  });

  describe('initializeNote', () => {
    it('should create sharded note directories', async () => {
      const noteId = 'note-123' as EntityId;
      await sdStructure.initializeNote(noteId);

      // Should create sharded structure: notes/n/o/note-123
      expect(fs.getDir('/test/sd/notes/n/o/note-123')).toBe(true);
      // Phase 11: updates/ is legacy, logs/ is the new format
      expect(fs.getDir('/test/sd/notes/n/o/note-123/logs')).toBe(true);
      expect(fs.getDir('/test/sd/notes/n/o/note-123/snapshots')).toBe(true);
    });
  });

  describe('exists', () => {
    it('should return false when SD structure does not exist', async () => {
      const exists = await sdStructure.exists();
      expect(exists).toBe(false);
    });

    it('should return true when SD structure exists', async () => {
      await sdStructure.initialize();
      const exists = await sdStructure.exists();
      expect(exists).toBe(true);
    });

    it('should return false when partially initialized', async () => {
      await fs.mkdir('/test/sd');
      await fs.mkdir('/test/sd/notes');
      // Missing folders directory

      const exists = await sdStructure.exists();
      expect(exists).toBe(false);
    });
  });

  describe('noteExists', () => {
    it('should return false when note does not exist', async () => {
      const noteId = 'note-123' as EntityId;
      const exists = await sdStructure.noteExists(noteId);
      expect(exists).toBe(false);
    });

    it('should return true when note exists', async () => {
      const noteId = 'note-123' as EntityId;
      await sdStructure.initializeNote(noteId);
      const exists = await sdStructure.noteExists(noteId);
      expect(exists).toBe(true);
    });
  });

  describe('listNotes', () => {
    it('should return empty array when no notes exist', async () => {
      const notes = await sdStructure.listNotes();
      expect(notes).toEqual([]);
    });

    it('should return empty array when notes directory does not exist', async () => {
      const notes = await sdStructure.listNotes();
      expect(notes).toEqual([]);
    });

    it('should list all note IDs', async () => {
      await sdStructure.initialize();
      await sdStructure.initializeNote('note-1' as EntityId);
      await sdStructure.initializeNote('note-2' as EntityId);
      await sdStructure.initializeNote('note-3' as EntityId);

      const notes = await sdStructure.listNotes();
      expect(notes).toHaveLength(3);
      expect(notes).toContain('note-1');
      expect(notes).toContain('note-2');
      expect(notes).toContain('note-3');
    });
  });

  describe('getNoteUpdateFilePath', () => {
    it('should return correct sharded update file path', () => {
      const noteId = 'note-123' as EntityId;
      const filename = 'inst-1_note-123_1234567890.yjson';

      const filePath = sdStructure.getNoteUpdateFilePath(noteId, filename);
      expect(filePath).toBe('/test/sd/notes/n/o/note-123/updates/inst-1_note-123_1234567890.yjson');
    });
  });

  describe('getFolderUpdateFilePath', () => {
    it('should return correct folder update file path', () => {
      const filename = 'inst-1_folder-tree_sd-test_1234567890.yjson';

      const filePath = sdStructure.getFolderUpdateFilePath(filename);
      expect(filePath).toBe('/test/sd/folders/updates/inst-1_folder-tree_sd-test_1234567890.yjson');
    });
  });

  describe('getProfilesPath', () => {
    it('should return correct profiles directory path', () => {
      const profilesPath = sdStructure.getProfilesPath();
      expect(profilesPath).toBe('/test/sd/profiles');
    });
  });

  describe('getMediaPath', () => {
    it('should return correct media directory path', () => {
      const mediaPath = sdStructure.getMediaPath();
      expect(mediaPath).toBe('/test/sd/media');
    });
  });

  describe('getProfilePresenceFilePath', () => {
    it('should return correct profile presence file path', () => {
      const profileId = '2379a4cf-1234-5678-9abc-def012345678';
      const filePath = sdStructure.getProfilePresenceFilePath(profileId);
      expect(filePath).toBe('/test/sd/profiles/2379a4cf-1234-5678-9abc-def012345678.json');
    });
  });

  describe('getTaskPaths', () => {
    it('should return correct sharded task paths', () => {
      const taskId = 'task-abc123' as EntityId;
      const paths = sdStructure.getTaskPaths(taskId);

      // Should use sharding: tasks/t/a/task-abc123
      expect(paths.root).toBe('/test/sd/tasks/t/a/task-abc123');
      expect(paths.updates).toBe('/test/sd/tasks/t/a/task-abc123/updates');
      expect(paths.snapshots).toBe('/test/sd/tasks/t/a/task-abc123/snapshots');
      expect(paths.logs).toBe('/test/sd/tasks/t/a/task-abc123/logs');
    });

    it('should shard based on first two characters', () => {
      const taskId1 = 'abc123' as EntityId;
      const paths1 = sdStructure.getTaskPaths(taskId1);
      expect(paths1.root).toBe('/test/sd/tasks/a/b/abc123');

      const taskId2 = 'xyz789' as EntityId;
      const paths2 = sdStructure.getTaskPaths(taskId2);
      expect(paths2.root).toBe('/test/sd/tasks/x/y/xyz789');
    });
  });

  describe('initializeTask', () => {
    it('should create sharded task directories', async () => {
      const taskId = 'task-abc' as EntityId;
      await sdStructure.initializeTask(taskId);

      // Should create sharded structure: tasks/t/a/task-abc
      expect(fs.getDir('/test/sd/tasks/t/a/task-abc')).toBe(true);
      // Phase 11: updates/ is legacy, logs/ is the new format
      expect(fs.getDir('/test/sd/tasks/t/a/task-abc/logs')).toBe(true);
      expect(fs.getDir('/test/sd/tasks/t/a/task-abc/snapshots')).toBe(true);
    });
  });

  describe('taskExists', () => {
    it('should return false when task does not exist', async () => {
      const taskId = 'task-123' as EntityId;
      const exists = await sdStructure.taskExists(taskId);
      expect(exists).toBe(false);
    });

    it('should return true when task exists', async () => {
      const taskId = 'task-123' as EntityId;
      await sdStructure.initializeTask(taskId);
      const exists = await sdStructure.taskExists(taskId);
      expect(exists).toBe(true);
    });
  });

  describe('listTasks', () => {
    it('should return empty array when no tasks exist', async () => {
      const tasks = await sdStructure.listTasks();
      expect(tasks).toEqual([]);
    });

    it('should return empty array when tasks directory does not exist', async () => {
      const tasks = await sdStructure.listTasks();
      expect(tasks).toEqual([]);
    });

    it('should list all sharded task IDs', async () => {
      await sdStructure.initialize();
      await sdStructure.initializeTask('task-1' as EntityId);
      await sdStructure.initializeTask('task-2' as EntityId);
      await sdStructure.initializeTask('abc-123' as EntityId);

      const tasks = await sdStructure.listTasks();
      expect(tasks).toHaveLength(3);
      expect(tasks).toContain('task-1');
      expect(tasks).toContain('task-2');
      expect(tasks).toContain('abc-123');
    });

    it('should handle mixed sharded and legacy tasks', async () => {
      await sdStructure.initialize();

      // Create sharded tasks
      await sdStructure.initializeTask('task-1' as EntityId);
      await sdStructure.initializeTask('abc-123' as EntityId);

      // Manually create legacy un-sharded task (directly under tasks/)
      await fs.mkdir('/test/sd/tasks');
      await fs.mkdir('/test/sd/tasks/legacy-task');

      const tasks = await sdStructure.listTasks();
      expect(tasks).toHaveLength(3);
      expect(tasks).toContain('task-1');
      expect(tasks).toContain('abc-123');
      expect(tasks).toContain('legacy-task');
    });
  });

  describe('getTaskUpdateFilePath', () => {
    it('should return correct sharded task update file path', () => {
      const taskId = 'task-123' as EntityId;
      const filename = 'inst-1_task-123_1234567890.yjson';

      const filePath = sdStructure.getTaskUpdateFilePath(taskId, filename);
      expect(filePath).toBe('/test/sd/tasks/t/a/task-123/updates/inst-1_task-123_1234567890.yjson');
    });
  });

  describe('getVirtualFoldersPath', () => {
    it('should return correct virtual-folders directory path', () => {
      const path = sdStructure.getVirtualFoldersPath();
      expect(path).toBe('/test/sd/virtual-folders');
    });
  });

  describe('getDeletedPath', () => {
    it('should return correct deleted directory path', () => {
      const path = sdStructure.getDeletedPath();
      expect(path).toBe('/test/sd/deleted');
    });
  });

  describe('sharding integration', () => {
    it('should distribute notes across different shard directories', async () => {
      await sdStructure.initialize();

      // Create notes with different first chars
      await sdStructure.initializeNote('abc-1' as EntityId);
      await sdStructure.initializeNote('bcd-2' as EntityId);
      await sdStructure.initializeNote('xyz-3' as EntityId);

      // Check that they're in different shard directories
      expect(fs.getDir('/test/sd/notes/a/b/abc-1')).toBe(true);
      expect(fs.getDir('/test/sd/notes/b/c/bcd-2')).toBe(true);
      expect(fs.getDir('/test/sd/notes/x/y/xyz-3')).toBe(true);

      // List should find all of them
      const notes = await sdStructure.listNotes();
      expect(notes).toHaveLength(3);
      expect(notes).toContain('abc-1');
      expect(notes).toContain('bcd-2');
      expect(notes).toContain('xyz-3');
    });

    it('should support legacy un-sharded notes alongside sharded notes', async () => {
      await sdStructure.initialize();

      // Create sharded note
      await sdStructure.initializeNote('note-1' as EntityId);

      // Manually create legacy un-sharded note
      await fs.mkdir('/test/sd/notes/legacy-note');

      // List should find both
      const notes = await sdStructure.listNotes();
      expect(notes).toHaveLength(2);
      expect(notes).toContain('note-1');
      expect(notes).toContain('legacy-note');
    });
  });
});
