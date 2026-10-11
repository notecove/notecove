/**
 * Sync Directory structure management
 * Handles creation and path management for SD directories
 */

import type {
  FileSystemAdapter,
  SyncDirectoryPaths,
  NotePaths,
  TaskPaths,
  ProjectPaths,
  SyncDirectoryConfig,
} from './types.js';
import type { EntityId } from '../types.js';
import { getShardedPath } from '../utils/sharding.js';
import { CURRENT_SD_VERSION, ENCRYPTED_SD_VERSION, VERSION_FILE } from './versioning/types.js';

/** Directory name for Smart Folders singleton CRDT storage */
export const VIRTUAL_FOLDERS_DIR_NAME = 'virtual-folders';

/** Directory name for deletion log files */
export const DELETED_DIR_NAME = 'deleted';

/**
 * Sync Directory structure manager
 */
export class SyncDirectoryStructure {
  constructor(
    private readonly fs: FileSystemAdapter,
    private readonly config: SyncDirectoryConfig
  ) {}

  /**
   * Get paths for the sync directory
   */
  getPaths(): SyncDirectoryPaths {
    return {
      root: this.config.path,
      notes: this.fs.joinPath(this.config.path, 'notes'),
      tasks: this.fs.joinPath(this.config.path, 'tasks'),
      folders: this.fs.joinPath(this.config.path, 'folders'),
      activity: this.fs.joinPath(this.config.path, 'activity'),
      profiles: this.fs.joinPath(this.config.path, 'profiles'),
      projects: this.fs.joinPath(this.config.path, 'projects'),
      virtualFolders: this.fs.joinPath(this.config.path, VIRTUAL_FOLDERS_DIR_NAME),
      deleted: this.fs.joinPath(this.config.path, DELETED_DIR_NAME),
    };
  }

  /**
   * Get paths for a specific note
   * Uses sharding: {SD}/notes/{first}/{second}/{noteId}/
   */
  getNotePaths(noteId: EntityId): NotePaths {
    const paths = this.getPaths();
    // Generate sharded path: notes/a/b/abc123/ (with trailing slash)
    const shardedRelativePath = getShardedPath('notes', noteId);
    // Remove trailing slash for joining with subdirectories
    const noteRoot = this.fs.joinPath(paths.root, shardedRelativePath.slice(0, -1));
    return {
      root: noteRoot,
      updates: this.fs.joinPath(noteRoot, 'updates'),
      snapshots: this.fs.joinPath(noteRoot, 'snapshots'),
      logs: this.fs.joinPath(noteRoot, 'logs'),
      attachments: this.fs.joinPath(noteRoot, 'attachments'),
    };
  }

  /**
   * Get paths for a specific task
   * Uses sharding: {SD}/tasks/{first}/{second}/{taskId}/
   */
  getTaskPaths(taskId: EntityId): TaskPaths {
    const paths = this.getPaths();
    // Generate sharded path: tasks/t/a/task-abc123/ (with trailing slash)
    const shardedRelativePath = getShardedPath('tasks', taskId);
    // Remove trailing slash for joining with subdirectories
    const taskRoot = this.fs.joinPath(paths.root, shardedRelativePath.slice(0, -1));
    return {
      root: taskRoot,
      updates: this.fs.joinPath(taskRoot, 'updates'),
      snapshots: this.fs.joinPath(taskRoot, 'snapshots'),
      logs: this.fs.joinPath(taskRoot, 'logs'),
      attachments: this.fs.joinPath(taskRoot, 'attachments'),
    };
  }

  /**
   * Get paths for folder tree
   */
  getFolderPaths() {
    const paths = this.getPaths();
    return {
      root: paths.folders,
      updates: this.fs.joinPath(paths.folders, 'updates'),
    };
  }

  /**
   * Get paths for a specific project
   */
  getProjectPaths(projectId: EntityId): ProjectPaths {
    const paths = this.getPaths();
    const projectRoot = this.fs.joinPath(paths.projects, projectId);
    return {
      root: projectRoot,
      updates: this.fs.joinPath(projectRoot, 'updates'), // @deprecated - use logs
      snapshots: this.fs.joinPath(projectRoot, 'snapshots'),
      logs: this.fs.joinPath(projectRoot, 'logs'),
    };
  }

  /**
   * Initialize SD structure (create directories if needed)
   */
  async initialize(options: { encrypted?: boolean } = {}): Promise<void> {
    const paths = this.getPaths();

    // Create root directories
    await this.fs.mkdir(paths.root);
    await this.fs.mkdir(paths.notes);
    await this.fs.mkdir(paths.tasks);
    await this.fs.mkdir(paths.folders);
    await this.fs.mkdir(paths.activity);
    await this.fs.mkdir(paths.profiles);
    await this.fs.mkdir(paths.projects);
    await this.fs.mkdir(paths.virtualFolders);
    await this.fs.mkdir(paths.deleted);

    // Write SD_VERSION file so health checks and version gating work
    // An existing version file is only replaced when asked to write the encrypted version, so
    // re-initializing an encrypted SD (every startup) never downgrades it to plaintext.
    const versionPath = this.fs.joinPath(paths.root, VERSION_FILE);
    if (options.encrypted || !(await this.fs.exists(versionPath))) {
      const encoder = new TextEncoder();
      await this.fs.writeFile(
        versionPath,
        encoder.encode(String(options.encrypted ? ENCRYPTED_SD_VERSION : CURRENT_SD_VERSION))
      );
    }

    // Note: folders/ directory is created but subdirectories (folder-tree/, projects/)
    // are created on-demand when first used
  }

  /**
   * Initialize structure for a specific note
   * Note: `updates/` directory is legacy and no longer created (Phase 11)
   */
  async initializeNote(noteId: EntityId): Promise<void> {
    const notePaths = this.getNotePaths(noteId);
    await this.fs.mkdir(notePaths.root);
    // updates/ directory is legacy - new writes go to logs/
    await this.fs.mkdir(notePaths.logs);
    await this.fs.mkdir(notePaths.snapshots);
    await this.fs.mkdir(notePaths.attachments);
  }

  /**
   * Initialize structure for a specific task
   * Note: `updates/` directory is legacy and no longer created (Phase 11)
   */
  async initializeTask(taskId: EntityId): Promise<void> {
    const taskPaths = this.getTaskPaths(taskId);
    await this.fs.mkdir(taskPaths.root);
    // updates/ directory is legacy - new writes go to logs/
    await this.fs.mkdir(taskPaths.logs);
    await this.fs.mkdir(taskPaths.snapshots);
    await this.fs.mkdir(taskPaths.attachments);
  }

  /**
   * Initialize structure for a specific project
   * Note: `updates/` directory is legacy and no longer created (Phase 11)
   */
  async initializeProject(projectId: EntityId): Promise<void> {
    const projectPaths = this.getProjectPaths(projectId);
    await this.fs.mkdir(projectPaths.root);
    // updates/ directory is legacy - new writes go to logs/
    await this.fs.mkdir(projectPaths.logs);
    await this.fs.mkdir(projectPaths.snapshots);
  }

  /**
   * Check if SD structure exists
   */
  async exists(): Promise<boolean> {
    const paths = this.getPaths();
    // Note: activity directory is optional for backwards compatibility
    return (
      (await this.fs.exists(paths.root)) &&
      (await this.fs.exists(paths.notes)) &&
      (await this.fs.exists(paths.folders))
    );
  }

  /**
   * Get activity directory path
   */
  getActivityPath(): string {
    return this.getPaths().activity;
  }

  /**
   * Get virtual-folders directory path (Smart Folders singleton CRDT)
   */
  getVirtualFoldersPath(): string {
    return this.getPaths().virtualFolders;
  }

  /**
   * Get deleted directory path (deletion log files)
   */
  getDeletedPath(): string {
    return this.getPaths().deleted;
  }

  /**
   * Get legacy media directory path.
   * @deprecated Media is now stored as attachments within note/task directories.
   * This path is only needed for reading old-format images in {SD}/media/.
   */
  getMediaPath(): string {
    return this.fs.joinPath(this.config.path, 'media');
  }

  /**
   * Check if note structure exists
   */
  async noteExists(noteId: EntityId): Promise<boolean> {
    const notePaths = this.getNotePaths(noteId);
    return await this.fs.exists(notePaths.root);
  }

  /**
   * List all note IDs in the SD
   * Traverses sharded directory structure: {SD}/notes/{first}/{second}/{noteId}/
   */
  async listNotes(): Promise<EntityId[]> {
    const paths = this.getPaths();
    const notesDir = paths.notes;
    const noteExists = await this.fs.exists(notesDir);
    if (!noteExists) {
      return [];
    }

    const noteIds: EntityId[] = [];

    // Traverse first-level directories (a-z, 0-9)
    const firstLevelDirs = await this.fs.listFiles(notesDir);
    for (const firstDir of firstLevelDirs) {
      const firstDirPath = this.fs.joinPath(notesDir, firstDir);

      // Check if this is a directory (should be single char for sharded structure)
      // But also handle legacy un-sharded notes that are directly under notes/
      if (firstDir.length === 1) {
        // Sharded: traverse second level
        const secondLevelDirs = await this.fs.listFiles(firstDirPath);
        for (const secondDir of secondLevelDirs) {
          const secondDirPath = this.fs.joinPath(firstDirPath, secondDir);

          // List note directories at third level
          const noteDirs = await this.fs.listFiles(secondDirPath);
          noteIds.push(...noteDirs);
        }
      } else {
        // Legacy un-sharded note directory - add it directly
        noteIds.push(firstDir);
      }
    }

    return noteIds;
  }

  /**
   * Check if task structure exists
   */
  async taskExists(taskId: EntityId): Promise<boolean> {
    const taskPaths = this.getTaskPaths(taskId);
    return await this.fs.exists(taskPaths.root);
  }

  /**
   * List all task IDs in the SD
   * Traverses sharded directory structure: {SD}/tasks/{first}/{second}/{taskId}/
   */
  async listTasks(): Promise<EntityId[]> {
    const paths = this.getPaths();
    const tasksDir = paths.tasks;
    const tasksExist = await this.fs.exists(tasksDir);
    if (!tasksExist) {
      return [];
    }

    const taskIds: EntityId[] = [];

    // Traverse first-level directories (a-z, 0-9)
    const firstLevelDirs = await this.fs.listFiles(tasksDir);
    for (const firstDir of firstLevelDirs) {
      const firstDirPath = this.fs.joinPath(tasksDir, firstDir);

      // Check if this is a directory (should be single char for sharded structure)
      // But also handle legacy un-sharded tasks that are directly under tasks/
      if (firstDir.length === 1) {
        // Sharded: traverse second level
        const secondLevelDirs = await this.fs.listFiles(firstDirPath);
        for (const secondDir of secondLevelDirs) {
          const secondDirPath = this.fs.joinPath(firstDirPath, secondDir);

          // List task directories at third level
          const taskDirs = await this.fs.listFiles(secondDirPath);
          taskIds.push(...taskDirs);
        }
      } else {
        // Legacy un-sharded task directory - add it directly
        taskIds.push(firstDir);
      }
    }

    return taskIds;
  }

  /**
   * Check if project structure exists
   */
  async projectExists(projectId: EntityId): Promise<boolean> {
    const projectPaths = this.getProjectPaths(projectId);
    return await this.fs.exists(projectPaths.root);
  }

  /**
   * List all project IDs in the SD
   */
  async listProjects(): Promise<EntityId[]> {
    const paths = this.getPaths();
    const projectsExist = await this.fs.exists(paths.projects);
    if (!projectsExist) {
      return [];
    }
    const files = await this.fs.listFiles(paths.projects);
    return files;
  }

  /**
   * Get update file path for a note
   */
  getNoteUpdateFilePath(noteId: EntityId, filename: string): string {
    const notePaths = this.getNotePaths(noteId);
    return this.fs.joinPath(notePaths.updates, filename);
  }

  /**
   * Get update file path for folder tree
   */
  getFolderUpdateFilePath(filename: string): string {
    const folderPaths = this.getFolderPaths();
    return this.fs.joinPath(folderPaths.updates, filename);
  }

  /**
   * Get snapshots directory path for a note
   */
  getSnapshotsPath(noteId: EntityId): string {
    const notePaths = this.getNotePaths(noteId);
    return notePaths.snapshots;
  }

  /**
   * Get snapshot file path for a note
   */
  getSnapshotFilePath(noteId: EntityId, filename: string): string {
    const snapshotsPath = this.getSnapshotsPath(noteId);
    return this.fs.joinPath(snapshotsPath, filename);
  }

  /**
   * Get update file path for a task
   */
  getTaskUpdateFilePath(taskId: EntityId, filename: string): string {
    const taskPaths = this.getTaskPaths(taskId);
    return this.fs.joinPath(taskPaths.updates, filename);
  }

  /**
   * Get snapshots directory path for a task
   */
  getTaskSnapshotsPath(taskId: EntityId): string {
    const taskPaths = this.getTaskPaths(taskId);
    return taskPaths.snapshots;
  }

  /**
   * Get snapshot file path for a task
   */
  getTaskSnapshotFilePath(taskId: EntityId, filename: string): string {
    const snapshotsPath = this.getTaskSnapshotsPath(taskId);
    return this.fs.joinPath(snapshotsPath, filename);
  }

  /**
   * Get update file path for a project
   */
  getProjectUpdateFilePath(projectId: EntityId, filename: string): string {
    const projectPaths = this.getProjectPaths(projectId);
    return this.fs.joinPath(projectPaths.updates, filename);
  }

  /**
   * Get snapshots directory path for a project
   */
  getProjectSnapshotsPath(projectId: EntityId): string {
    const projectPaths = this.getProjectPaths(projectId);
    return projectPaths.snapshots;
  }

  /**
   * Get snapshot file path for a project
   */
  getProjectSnapshotFilePath(projectId: EntityId, filename: string): string {
    const snapshotsPath = this.getProjectSnapshotsPath(projectId);
    return this.fs.joinPath(snapshotsPath, filename);
  }

  /**
   * Get projects directory path
   */
  getProjectsPath(): string {
    return this.getPaths().projects;
  }

  /**
   * Get profiles directory path
   */
  getProfilesPath(): string {
    return this.getPaths().profiles;
  }

  /**
   * Get profile presence file path for a specific profile
   * File format: {SD}/profiles/{profileId}.json
   */
  getProfilePresenceFilePath(profileId: string): string {
    const profilesPath = this.getProfilesPath();
    return this.fs.joinPath(profilesPath, `${profileId}.json`);
  }
}
