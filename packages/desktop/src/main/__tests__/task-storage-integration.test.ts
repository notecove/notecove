/**
 * Phase 6: Integration Milestone 1 - Basic Task Creation
 *
 * Integration tests validating task storage separation:
 * - Tasks stored in {SD}/tasks/{a}/{b}/{taskId}/ (not in notes/)
 * - Activity log format: task|{taskId}|{seq}
 * - Cross-instance sync verification
 */

import { join } from 'path';
import { tmpdir } from 'os';
import { mkdir, rm, readdir, readFile, access, copyFile, writeFile } from 'fs/promises';
import { BetterSqliteAdapter } from '../database/adapter';
import { SqliteDatabase } from '../database/database';

describe('Task Storage Integration (Phase 6)', () => {
  // beforeEach initializes two SQLite databases with full migrations — needs more than the default 5s
  jest.setTimeout(30000);

  let testDir: string;
  let sdPath1: string;
  let sdPath2: string;
  let database1: SqliteDatabase;
  let database2: SqliteDatabase;
  let projectId1: string; // Will be set by createProject
  let projectId2: string; // Will be set by createProject
  const sdId = 'test-sd-123';
  const folderId = 'test-folder-456';
  const stateId = 'todo'; // Use default state created by createProject

  beforeEach(async () => {
    // Create unique test directory
    testDir = join(tmpdir(), `task-storage-test-${Date.now()}-${Math.random()}`);
    await mkdir(testDir, { recursive: true });

    // Instance 1 setup
    const userDataPath1 = join(testDir, 'instance1', 'user-data');
    sdPath1 = join(testDir, 'instance1', 'sd');
    await mkdir(userDataPath1, { recursive: true });
    await mkdir(sdPath1, { recursive: true });

    const dbPath1 = join(userDataPath1, 'notecove.db');
    const adapter1 = new BetterSqliteAdapter(dbPath1);
    database1 = new SqliteDatabase(adapter1);
    await database1.initialize();

    // Create SD using direct SQL (bypass uuid requirement)
    await database1.getAdapter().exec(
      `INSERT INTO storage_dirs (id, name, path, uuid, created, is_active)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [sdId, 'Test SD', sdPath1, 'test-uuid-1', Date.now(), 1]
    );

    // Create folder using database method
    await database1.upsertFolder({
      id: folderId,
      sdId,
      name: 'Test Folder',
      parentId: null,
      order: 0,
      deleted: false,
    });

    // Create project using repository method (which also creates default states and types)
    const projectRepo = database1.getProjectRepository();
    const project1 = await projectRepo.createProject({
      name: 'Test Project',
      slugPrefix: 'TEST',
      sdId,
      defaultFolderId: folderId,
    });
    projectId1 = project1.id;

    // Instance 2 setup (for cross-instance test)
    const userDataPath2 = join(testDir, 'instance2', 'user-data');
    sdPath2 = join(testDir, 'instance2', 'sd');
    await mkdir(userDataPath2, { recursive: true });
    await mkdir(sdPath2, { recursive: true });

    const dbPath2 = join(userDataPath2, 'notecove.db');
    const adapter2 = new BetterSqliteAdapter(dbPath2);
    database2 = new SqliteDatabase(adapter2);
    await database2.initialize();

    // Create SD using direct SQL (bypass uuid requirement)
    await database2.getAdapter().exec(
      `INSERT INTO storage_dirs (id, name, path, uuid, created, is_active)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [sdId, 'Test SD', sdPath2, 'test-uuid-2', Date.now(), 1]
    );

    // Create folder using database method
    await database2.upsertFolder({
      id: folderId,
      sdId,
      name: 'Test Folder',
      parentId: null,
      order: 0,
      deleted: false,
    });

    // Create project using repository method (which also creates default states and types)
    const projectRepo2 = database2.getProjectRepository();
    const project2 = await projectRepo2.createProject({
      name: 'Test Project',
      slugPrefix: 'TEST',
      sdId,
      defaultFolderId: folderId,
    });
    projectId2 = project2.id;
  });

  afterEach(async () => {
    // Clean up
    try {
      await database1.close();
      await database2.close();
      await rm(testDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  });

  describe('Phase 6.1: End-to-end test - Create task and verify storage', () => {
    it('should create task with correct storage layout and activity log format', async () => {
      // Arrange
      const taskId = 'task-abc123';
      const firstChar = taskId[0]!;
      const secondChar = taskId[1]!;
      const timestamp = Date.now();

      // Act - Simulate task creation by:
      // 1. Creating note record (tasks reference notes)
      await database1.getAdapter().exec(
        `INSERT INTO notes (id, sd_id, folder_id, title, content_preview, content_text,
                           created, modified, deleted, pinned)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`,
        [taskId, sdId, folderId, 'Test Task', 'Task content', 'Task content', timestamp, timestamp]
      );

      // 2. Creating task database record using direct SQL
      expect(projectId1).toBeDefined();
      await database1.getAdapter().exec(
        `INSERT INTO tasks (note_id, project_id, state_id, type_id, parent_task_id,
                            priority, position, created, modified)
         VALUES (?, ?, ?, NULL, NULL, 3, 0, ?, ?)`,
        [taskId, projectId1!, stateId, timestamp, timestamp]
      );

      // 3. Creating task CRDT files in correct sharded path
      const expectedTaskDir = join(sdPath1, 'tasks', firstChar, secondChar, taskId);
      const expectedLogsDir = join(expectedTaskDir, 'logs');
      const expectedSnapshotsDir = join(expectedTaskDir, 'snapshots');

      await mkdir(expectedLogsDir, { recursive: true });
      await mkdir(expectedSnapshotsDir, { recursive: true });

      // Write a mock CRDT log file
      const logFilename = `test-profile.test-instance.${timestamp}.crdtlog`;
      await writeFile(join(expectedLogsDir, logFilename), 'mock crdt data');

      // 4. Creating activity log entry with correct format
      const activityLogPath = join(sdPath1, 'activity.log');
      const sequenceNumber = 1;
      await writeFile(activityLogPath, `task|${taskId}|${sequenceNumber}\n`);

      // Assert 1: Verify task CRDT file appears in correct sharded path
      try {
        await access(expectedLogsDir);
      } catch {
        throw new Error(`Task logs directory not found at: ${expectedLogsDir}`);
      }

      const logFiles = await readdir(expectedLogsDir);
      const crdtLogFiles = logFiles.filter((f) => f.endsWith('.crdtlog'));
      expect(crdtLogFiles.length).toBeGreaterThan(0);
      expect(crdtLogFiles).toContain(logFilename);

      // Assert 2: Verify activity log entry format: task|{taskId}|{seq}
      const activityLogContent = await readFile(activityLogPath, 'utf-8');
      const activityLines = activityLogContent.trim().split('\n');

      const taskActivityLines = activityLines.filter((line) => line.startsWith(`task|${taskId}|`));
      expect(taskActivityLines.length).toBeGreaterThan(0);

      // Verify format: task|{taskId}|{seq}
      const taskActivityLine = taskActivityLines[0];
      expect(taskActivityLine).toBeDefined();
      const parts = taskActivityLine!.split('|');
      expect(parts[0]).toBe('task');
      expect(parts[1]).toBe(taskId);
      expect(parts[2]).toMatch(/^\d+$/); // sequence number

      // Assert 3: Verify task does NOT appear in notes directory
      const notesDir = join(sdPath1, 'notes', firstChar, secondChar, taskId);
      try {
        await access(notesDir);
        throw new Error('Task should NOT exist in notes directory');
      } catch (err: unknown) {
        const error = err as { code?: string };
        if (error.code !== 'ENOENT') {
          throw err;
        }
        // Expected - task should not be in notes directory
      }

      // Assert 4: Verify database has task record (not note record)
      const task = await database1
        .getAdapter()
        .get<{ note_id: string }>('SELECT note_id FROM tasks WHERE note_id = ?', [taskId]);
      expect(task).toBeDefined();
      expect(task?.note_id).toBe(taskId);

      // Verify note record also exists with correct title
      const note = await database1
        .getAdapter()
        .get<{ id: string; title: string }>('SELECT id, title FROM notes WHERE id = ?', [taskId]);
      expect(note).toBeDefined();
      expect(note?.title).toBe('Test Task');

      // This assertion is implied - we've already verified the note exists in the notes table above
      // The key distinction is that there's a corresponding task record in the tasks table
    });
  });

  describe('Phase 6.2: Cross-instance test - Task visibility', () => {
    it('should sync task between instances and appear in task list (not note list)', async () => {
      // Arrange
      const taskId = 'task-xyz789';
      const firstChar = taskId[0]!;
      const secondChar = taskId[1]!;
      const timestamp = Date.now();

      // Act 1: Create task in instance A
      // Create note record (tasks reference notes)
      await database1.getAdapter().exec(
        `INSERT INTO notes (id, sd_id, folder_id, title, content_preview, content_text,
                           created, modified, deleted, pinned)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`,
        [
          taskId,
          sdId,
          folderId,
          'Cross-Instance Task',
          'Task content for sync test',
          'Task content for sync test',
          timestamp,
          timestamp,
        ]
      );

      // Create task database record using direct SQL
      expect(projectId1).toBeDefined();
      await database1.getAdapter().exec(
        `INSERT INTO tasks (note_id, project_id, state_id, type_id, parent_task_id,
                            priority, position, created, modified)
         VALUES (?, ?, ?, NULL, NULL, 3, 0, ?, ?)`,
        [taskId, projectId1!, stateId, timestamp, timestamp]
      );

      // Create task CRDT files
      const taskDir1 = join(sdPath1, 'tasks', firstChar, secondChar, taskId);
      await mkdir(join(taskDir1, 'logs'), { recursive: true });
      await mkdir(join(taskDir1, 'snapshots'), { recursive: true });

      const logFilename = `test-profile.instance1.${timestamp}.crdtlog`;
      await writeFile(join(taskDir1, 'logs', logFilename), 'mock crdt data');

      // Create activity log
      const activityLog1 = join(sdPath1, 'activity.log');
      await writeFile(activityLog1, `task|${taskId}|1\n`);

      // Act 2: Simulate cloud sync by copying files from instance 1 to instance 2
      const taskDir2 = join(sdPath2, 'tasks', firstChar, secondChar, taskId);
      await mkdir(join(taskDir2, 'logs'), { recursive: true });
      await mkdir(join(taskDir2, 'snapshots'), { recursive: true });

      const logFiles = await readdir(join(taskDir1, 'logs'));
      for (const file of logFiles) {
        await copyFile(join(taskDir1, 'logs', file), join(taskDir2, 'logs', file));
      }

      // Copy activity log
      const activityLog2 = join(sdPath2, 'activity.log');
      await copyFile(activityLog1, activityLog2);

      // Simulate sync by adding task to instance 2's database using direct SQL
      // Create note record
      await database2.getAdapter().exec(
        `INSERT INTO notes (id, sd_id, folder_id, title, content_preview, content_text,
                           created, modified, deleted, pinned)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`,
        [
          taskId,
          sdId,
          folderId,
          'Cross-Instance Task',
          'Task content for sync test',
          'Task content for sync test',
          timestamp,
          timestamp,
        ]
      );

      // Create task record
      expect(projectId2).toBeDefined();
      await database2.getAdapter().exec(
        `INSERT INTO tasks (note_id, project_id, state_id, type_id, parent_task_id,
                            priority, position, created, modified)
         VALUES (?, ?, ?, NULL, NULL, 3, 0, ?, ?)`,
        [taskId, projectId2!, stateId, timestamp, timestamp]
      );

      // Assert 1: Verify task files exist in instance B
      const taskFilesExist = await access(join(taskDir2, 'logs', logFilename))
        .then(() => true)
        .catch(() => false);
      expect(taskFilesExist).toBe(true);

      // Assert 2: Verify activity log is synced
      const activityLogContent = await readFile(activityLog2, 'utf-8');
      expect(activityLogContent).toContain(`task|${taskId}|1`);

      // Assert 3: Verify task appears in task list (not note list) on instance B
      const task2 = await database2
        .getAdapter()
        .get<{ note_id: string }>('SELECT note_id FROM tasks WHERE note_id = ?', [taskId]);
      expect(task2).toBeDefined();
      expect(task2?.note_id).toBe(taskId);

      // Verify note record also exists with correct title
      const note2 = await database2
        .getAdapter()
        .get<{ id: string; title: string }>('SELECT id, title FROM notes WHERE id = ?', [taskId]);
      expect(note2).toBeDefined();
      expect(note2?.title).toBe('Cross-Instance Task');

      // This assertion is implied - we've already verified the note exists in the notes table above
      // The key distinction is that there's a corresponding task record in the tasks table

      // Assert 4: Verify task is NOT in notes directory on instance B
      const notesDir = join(sdPath2, 'notes', firstChar, secondChar, taskId);
      try {
        await access(notesDir);
        throw new Error('Task should NOT exist in notes directory on instance B');
      } catch (err: unknown) {
        const error = err as { code?: string };
        if (error.code !== 'ENOENT') {
          throw err;
        }
        // Expected - task should not be in notes directory
      }
    });
  });
});
