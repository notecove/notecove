/**
 * External SD Test Harness
 *
 * This module provides utilities for manipulating Storage Directory files
 * from outside the running app. Use this to test sync/discovery mechanisms
 * by creating, modifying, or deleting files while the app is running.
 *
 * Usage:
 *   1. Start the app (desktop or iOS simulator)
 *   2. Run these tests to manipulate SD files
 *   3. Observe that the app detects and handles the changes
 *
 * This approach separates data manipulation from UI observation,
 * making it easier to test sync mechanisms reliably.
 */

import * as fs from 'fs/promises';
import * as path from 'path';

// Types
interface TaskCRDTData {
  id: string;
  title: string;
  projectId: string;
  stateId: string;
  priority?: number;
  created: number;
  modified: number;
}

interface DeletionLogEntry {
  itemType: 'note' | 'task' | 'folder' | 'project';
  itemId: string;
  timestamp: number;
  vectorClock: string;
}

/**
 * External SD Test Harness
 * Manipulates SD files from outside the app to test sync/discovery
 */
export class ExternalSDTestHarness {
  private sdPath: string;
  private instanceId: string;
  private profileId: string;

  constructor(sdPath: string, instanceId?: string, profileId?: string) {
    this.sdPath = sdPath;
    this.instanceId = instanceId ?? `test-${Date.now()}`;
    this.profileId = profileId ?? 'test-profile';
  }

  // ============================================
  // SD Path Utilities
  // ============================================

  /**
   * Get sharded path for a note/task
   * Uses 2-level sharding: {type}/{first}/{second}/{id}/
   */
  private getShardedPath(type: 'notes' | 'tasks', id: string): string {
    const first = id.charAt(0).toLowerCase();
    const second = id.charAt(1).toLowerCase();
    return path.join(this.sdPath, type, first, second, id);
  }

  /**
   * Get the logs directory for a note/task
   */
  private getLogsPath(type: 'notes' | 'tasks', id: string): string {
    return path.join(this.getShardedPath(type, id), 'logs');
  }

  /**
   * Get the deletion log path
   */
  private getDeletionLogPath(): string {
    return path.join(
      this.sdPath,
      'deleted',
      `${this.profileId}.${this.instanceId}.log`
    );
  }

  // ============================================
  // Task Operations
  // ============================================

  /**
   * Create a minimal task on disk (simulating another instance creating it)
   * This creates the CRDT files that iOS/desktop would sync
   */
  async createTask(data: TaskCRDTData): Promise<string> {
    const taskId = data.id;
    const logsDir = this.getLogsPath('tasks', taskId);

    // Create directory structure
    await fs.mkdir(logsDir, { recursive: true });

    // Create a minimal CRDT log file
    // Format: {profileId}.{instanceId}.{timestamp}.crdtlog
    const timestamp = Date.now();
    const logFileName = `${this.profileId}.${this.instanceId}.${timestamp}.crdtlog`;
    const logPath = path.join(logsDir, logFileName);

    // Write minimal CRDT data (just enough for the app to discover it)
    // In reality, this would be proper Yjs binary data, but for testing
    // we just need files to exist so the app knows something is there
    const crdtContent = JSON.stringify({
      _testHarness: true,
      taskId,
      title: data.title,
      projectId: data.projectId,
      stateId: data.stateId,
      priority: data.priority,
      created: data.created,
      modified: data.modified,
    });

    await fs.writeFile(logPath, crdtContent, 'utf-8');

    console.log(`[ExternalSDTestHarness] Created task ${taskId} at ${logsDir}`);
    return taskId;
  }

  /**
   * Delete task files from disk (simulating permanent deletion)
   */
  async deleteTaskFiles(taskId: string): Promise<void> {
    const taskDir = this.getShardedPath('tasks', taskId);

    try {
      await fs.rm(taskDir, { recursive: true, force: true });
      console.log(`[ExternalSDTestHarness] Deleted task files: ${taskDir}`);
    } catch {
      // Directory might not exist, that's ok
      console.log(`[ExternalSDTestHarness] Task directory not found: ${taskDir}`);
    }
  }

  /**
   * Delete note files from disk (simulating permanent deletion)
   */
  async deleteNoteFiles(noteId: string): Promise<void> {
    const noteDir = this.getShardedPath('notes', noteId);

    try {
      await fs.rm(noteDir, { recursive: true, force: true });
      console.log(`[ExternalSDTestHarness] Deleted note files: ${noteDir}`);
    } catch {
      console.log(`[ExternalSDTestHarness] Note directory not found: ${noteDir}`);
    }
  }

  // ============================================
  // Deletion Log Operations
  // ============================================

  /**
   * Write an entry to the deletion log
   * This is what triggers deletion discovery on other instances
   */
  async writeDeletionLogEntry(entry: DeletionLogEntry): Promise<void> {
    const deletedDir = path.join(this.sdPath, 'deleted');
    await fs.mkdir(deletedDir, { recursive: true });

    const logPath = this.getDeletionLogPath();

    // Format: itemType|itemId|timestamp|vectorClock
    const line = `${entry.itemType}|${entry.itemId}|${entry.timestamp}|${entry.vectorClock}\n`;

    await fs.appendFile(logPath, line, 'utf-8');
    console.log(`[ExternalSDTestHarness] Wrote deletion entry: ${entry.itemType}:${entry.itemId}`);
  }

  /**
   * Record a task deletion (convenience method)
   */
  async recordTaskDeletion(taskId: string): Promise<void> {
    await this.writeDeletionLogEntry({
      itemType: 'task',
      itemId: taskId,
      timestamp: Date.now(),
      vectorClock: JSON.stringify({ [this.instanceId]: 1 }),
    });
  }

  /**
   * Record a note deletion (convenience method)
   */
  async recordNoteDeletion(noteId: string): Promise<void> {
    await this.writeDeletionLogEntry({
      itemType: 'note',
      itemId: noteId,
      timestamp: Date.now(),
      vectorClock: JSON.stringify({ [this.instanceId]: 1 }),
    });
  }

  // ============================================
  // Activity Log Operations
  // ============================================

  /**
   * Write an activity log entry (triggers activity-based sync)
   */
  async writeActivityLogEntry(
    itemType: 'note' | 'task' | 'folder' | 'project',
    itemId: string,
    action: 'create' | 'update' | 'delete'
  ): Promise<void> {
    const activityDir = path.join(this.sdPath, 'activity');
    await fs.mkdir(activityDir, { recursive: true });

    const logPath = path.join(
      activityDir,
      `${this.profileId}.${this.instanceId}.log`
    );

    const sequence = Date.now();
    // Format: sequence|timestamp|itemType|itemId|action
    const line = `${sequence}|${Date.now()}|${itemType}|${itemId}|${action}\n`;

    await fs.appendFile(logPath, line, 'utf-8');
    console.log(`[ExternalSDTestHarness] Wrote activity: ${action} ${itemType}:${itemId}`);
  }

  // ============================================
  // Verification Helpers
  // ============================================

  /**
   * Check if a task directory exists on disk
   */
  async taskExistsOnDisk(taskId: string): Promise<boolean> {
    const taskDir = this.getShardedPath('tasks', taskId);
    try {
      await fs.access(taskDir);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Check if a note directory exists on disk
   */
  async noteExistsOnDisk(noteId: string): Promise<boolean> {
    const noteDir = this.getShardedPath('notes', noteId);
    try {
      await fs.access(noteDir);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * List all deletion log entries
   */
  async listDeletionLogEntries(): Promise<DeletionLogEntry[]> {
    const deletedDir = path.join(this.sdPath, 'deleted');
    const entries: DeletionLogEntry[] = [];

    try {
      const files = await fs.readdir(deletedDir);

      for (const file of files) {
        if (!file.endsWith('.log')) continue;

        const content = await fs.readFile(path.join(deletedDir, file), 'utf-8');
        const lines = content.split('\n').filter((l) => l.length > 0);

        for (const line of lines) {
          const parts = line.split('|');
          if (parts.length >= 4) {
            entries.push({
              itemType: parts[0] as DeletionLogEntry['itemType'],
              itemId: parts[1]!,
              timestamp: parseInt(parts[2]!, 10),
              vectorClock: parts[3]!,
            });
          }
        }
      }
    } catch {
      // Directory might not exist
    }

    return entries;
  }

  /**
   * Get SD info for debugging
   */
  async getSDInfo(): Promise<{
    path: string;
    exists: boolean;
    notesCount: number;
    tasksCount: number;
    deletionEntries: number;
  }> {
    let exists = false;
    let notesCount = 0;
    let tasksCount = 0;

    try {
      await fs.access(this.sdPath);
      exists = true;

      // Count notes (recursively through shards)
      const notesDir = path.join(this.sdPath, 'notes');
      notesCount = await this.countItemsInShardedDir(notesDir);

      // Count tasks
      const tasksDir = path.join(this.sdPath, 'tasks');
      tasksCount = await this.countItemsInShardedDir(tasksDir);
    } catch {
      // SD doesn't exist
    }

    const deletionEntries = (await this.listDeletionLogEntries()).length;

    return {
      path: this.sdPath,
      exists,
      notesCount,
      tasksCount,
      deletionEntries,
    };
  }

  private async countItemsInShardedDir(dir: string): Promise<number> {
    let count = 0;

    try {
      const firstLevel = await fs.readdir(dir);

      for (const first of firstLevel) {
        const firstPath = path.join(dir, first);
        const stat = await fs.stat(firstPath);
        if (!stat.isDirectory() || first.length > 2) continue;

        const secondLevel = await fs.readdir(firstPath);
        for (const second of secondLevel) {
          const secondPath = path.join(firstPath, second);
          const stat2 = await fs.stat(secondPath);
          if (!stat2.isDirectory() || second.length > 2) continue;

          const items = await fs.readdir(secondPath);
          count += items.length;
        }
      }
    } catch {
      // Directory doesn't exist
    }

    return count;
  }
}

// ============================================
// Test Scenarios
// ============================================

/**
 * Test: Deletion Discovery
 *
 * This test simulates another instance permanently deleting a task,
 * and verifies that the running app discovers and applies the deletion.
 *
 * Steps:
 * 1. Find an existing task in the SD
 * 2. Delete its files from disk
 * 3. Write a deletion log entry
 * 4. Wait for the app to discover the deletion
 * 5. Verify the task is removed from the app's database
 */
export async function testDeletionDiscovery(
  sdPath: string,
  taskId: string
): Promise<void> {
  const harness = new ExternalSDTestHarness(sdPath, 'deletion-test-instance');

  console.log('\n=== Deletion Discovery Test ===\n');

  // Get initial state
  const initialInfo = await harness.getSDInfo();
  console.log('Initial SD state:', initialInfo);

  // Check if task exists
  const taskExists = await harness.taskExistsOnDisk(taskId);
  console.log(`Task ${taskId} exists on disk: ${taskExists}`);

  if (!taskExists) {
    console.log('Task does not exist on disk. Nothing to delete.');
    return;
  }

  // Delete task files
  console.log('\nDeleting task files...');
  await harness.deleteTaskFiles(taskId);

  // Write deletion log entry
  console.log('Writing deletion log entry...');
  await harness.recordTaskDeletion(taskId);

  // Verify deletion
  const taskStillExists = await harness.taskExistsOnDisk(taskId);
  console.log(`Task ${taskId} exists on disk after deletion: ${taskStillExists}`);

  const finalInfo = await harness.getSDInfo();
  console.log('Final SD state:', finalInfo);

  console.log('\n=== Test Complete ===');
  console.log('The running app should now discover this deletion.');
  console.log('Check the app logs for "[DeletionDiscovery]" messages.');
  console.log('Trigger a sync (fullSync, incrementalSync, or reconcile) to apply the deletion.');
}

// CLI entry point
if (require.main === module) {
  const args = process.argv.slice(2);

  if (args.length < 2) {
    console.log('Usage: ts-node external-sd-test-harness.ts <sd-path> <task-id>');
    console.log('');
    console.log('Example:');
    console.log('  ts-node external-sd-test-harness.ts ~/Library/Mobile\\ Documents/iCloud~com~notecove~app/Documents/sd-abc123 task-xyz789');
    process.exit(1);
  }

  const [sdPath, taskId] = args;
  testDeletionDiscovery(sdPath!, taskId!).catch(console.error);
}
