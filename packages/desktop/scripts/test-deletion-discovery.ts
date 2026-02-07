#!/usr/bin/env npx ts-node
/**
 * Test Deletion Discovery Script
 *
 * This script manipulates SD files to test the deletion discovery mechanism.
 * Run it while the app (desktop or iOS) is running to verify the app
 * correctly discovers and applies permanent deletions from other instances.
 *
 * Usage:
 *   npx ts-node scripts/test-deletion-discovery.ts <command> [args...]
 *
 * Commands:
 *   info <sd-path>                    Show SD information
 *   list-tasks <sd-path>              List task IDs on disk
 *   list-notes <sd-path>              List note IDs on disk
 *   list-deletions <sd-path>          List deletion log entries
 *   delete-task <sd-path> <task-id>   Delete a task and record in deletion log
 *   delete-note <sd-path> <note-id>   Delete a note and record in deletion log
 *
 * Examples:
 *   # Using iCloud SD
 *   SD=~/Library/Mobile\\ Documents/iCloud~com~notecove~app/Documents/sd-abc123
 *
 *   npx ts-node scripts/test-deletion-discovery.ts info "$SD"
 *   npx ts-node scripts/test-deletion-discovery.ts list-tasks "$SD"
 *   npx ts-node scripts/test-deletion-discovery.ts delete-task "$SD" abc123taskid
 */

import * as fs from 'fs/promises';
import * as path from 'path';

// ============================================
// Helpers
// ============================================

function getShardedPath(sdPath: string, type: 'notes' | 'tasks', id: string): string {
  const first = id.charAt(0).toLowerCase();
  const second = id.charAt(1).toLowerCase();
  return path.join(sdPath, type, first, second, id);
}

async function listItemsInShardedDir(dir: string): Promise<string[]> {
  const items: string[] = [];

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

        const itemDirs = await fs.readdir(secondPath);
        for (const item of itemDirs) {
          const itemPath = path.join(secondPath, item);
          const itemStat = await fs.stat(itemPath);
          if (itemStat.isDirectory()) {
            items.push(item);
          }
        }
      }
    }
  } catch {
    // Directory doesn't exist
  }

  return items;
}

async function listDeletionEntries(
  sdPath: string
): Promise<{ itemType: string; itemId: string; timestamp: number }[]> {
  const deletedDir = path.join(sdPath, 'deleted');
  const entries: { itemType: string; itemId: string; timestamp: number }[] = [];

  try {
    const files = await fs.readdir(deletedDir);

    for (const file of files) {
      if (!file.endsWith('.log') && !file.endsWith('.deletions')) continue;

      const content = await fs.readFile(path.join(deletedDir, file), 'utf-8');
      const lines = content.split('\n').filter((l) => l.length > 0);

      for (const line of lines) {
        const parts = line.split('|');
        if (parts.length >= 3) {
          // New format: itemType|itemId|timestamp|vectorClock
          // Old format: itemId|timestamp
          if (['note', 'task', 'folder', 'project'].includes(parts[0]!)) {
            entries.push({
              itemType: parts[0]!,
              itemId: parts[1]!,
              timestamp: parseInt(parts[2]!, 10),
            });
          } else {
            // Old format - assume note
            entries.push({
              itemType: 'note',
              itemId: parts[0]!,
              timestamp: parseInt(parts[1]!, 10),
            });
          }
        }
      }
    }
  } catch {
    // Directory doesn't exist
  }

  return entries;
}

async function deleteItem(
  sdPath: string,
  type: 'notes' | 'tasks',
  itemId: string
): Promise<boolean> {
  const itemDir = getShardedPath(sdPath, type, itemId);

  try {
    await fs.rm(itemDir, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
}

async function recordDeletion(
  sdPath: string,
  itemType: 'note' | 'task',
  itemId: string
): Promise<void> {
  const deletedDir = path.join(sdPath, 'deleted');
  await fs.mkdir(deletedDir, { recursive: true });

  const instanceId = `test-${Date.now()}`;
  const profileId = 'test-profile';
  const logPath = path.join(deletedDir, `${profileId}.${instanceId}.log`);

  const timestamp = Date.now();
  const vectorClock = JSON.stringify({ [instanceId]: 1 });
  const line = `${itemType}|${itemId}|${timestamp}|${vectorClock}\n`;

  await fs.appendFile(logPath, line, 'utf-8');
}

// ============================================
// Commands
// ============================================

async function cmdInfo(sdPath: string): Promise<void> {
  console.log('\n=== Storage Directory Info ===\n');
  console.log(`Path: ${sdPath}`);

  try {
    await fs.access(sdPath);
    console.log('Status: EXISTS');
  } catch {
    console.log('Status: NOT FOUND');
    return;
  }

  const notes = await listItemsInShardedDir(path.join(sdPath, 'notes'));
  const tasks = await listItemsInShardedDir(path.join(sdPath, 'tasks'));
  const deletions = await listDeletionEntries(sdPath);

  console.log(`Notes: ${notes.length}`);
  console.log(`Tasks: ${tasks.length}`);
  console.log(`Deletion entries: ${deletions.length}`);
}

async function cmdListTasks(sdPath: string): Promise<void> {
  console.log('\n=== Tasks on Disk ===\n');

  const tasks = await listItemsInShardedDir(path.join(sdPath, 'tasks'));

  if (tasks.length === 0) {
    console.log('No tasks found.');
    return;
  }

  for (const taskId of tasks) {
    console.log(taskId);
  }

  console.log(`\nTotal: ${tasks.length} tasks`);
}

async function cmdListNotes(sdPath: string): Promise<void> {
  console.log('\n=== Notes on Disk ===\n');

  const notes = await listItemsInShardedDir(path.join(sdPath, 'notes'));

  if (notes.length === 0) {
    console.log('No notes found.');
    return;
  }

  for (const noteId of notes) {
    console.log(noteId);
  }

  console.log(`\nTotal: ${notes.length} notes`);
}

async function cmdListDeletions(sdPath: string): Promise<void> {
  console.log('\n=== Deletion Log Entries ===\n');

  const entries = await listDeletionEntries(sdPath);

  if (entries.length === 0) {
    console.log('No deletion entries found.');
    return;
  }

  for (const entry of entries) {
    const date = new Date(entry.timestamp).toISOString();
    console.log(`${entry.itemType.padEnd(8)} ${entry.itemId} (${date})`);
  }

  console.log(`\nTotal: ${entries.length} entries`);
}

async function cmdDeleteTask(sdPath: string, taskId: string): Promise<void> {
  console.log('\n=== Delete Task ===\n');
  console.log(`Task ID: ${taskId}`);

  const taskDir = getShardedPath(sdPath, 'tasks', taskId);
  console.log(`Task path: ${taskDir}`);

  try {
    await fs.access(taskDir);
    console.log('Status: EXISTS');
  } catch {
    console.log('Status: NOT FOUND - nothing to delete');
    return;
  }

  console.log('\nDeleting task files...');
  const deleted = await deleteItem(sdPath, 'tasks', taskId);

  if (deleted) {
    console.log('Files deleted.');
  } else {
    console.log('Failed to delete files.');
    return;
  }

  console.log('Recording deletion in log...');
  await recordDeletion(sdPath, 'task', taskId);
  console.log('Deletion recorded.');

  console.log('\n=== Done ===');
  console.log('The running app should discover this deletion on next sync.');
  console.log('Trigger a sync (e.g., pull to refresh, or wait for timer) to verify.');
}

async function cmdDeleteNote(sdPath: string, noteId: string): Promise<void> {
  console.log('\n=== Delete Note ===\n');
  console.log(`Note ID: ${noteId}`);

  const noteDir = getShardedPath(sdPath, 'notes', noteId);
  console.log(`Note path: ${noteDir}`);

  try {
    await fs.access(noteDir);
    console.log('Status: EXISTS');
  } catch {
    console.log('Status: NOT FOUND - nothing to delete');
    return;
  }

  console.log('\nDeleting note files...');
  const deleted = await deleteItem(sdPath, 'notes', noteId);

  if (deleted) {
    console.log('Files deleted.');
  } else {
    console.log('Failed to delete files.');
    return;
  }

  console.log('Recording deletion in log...');
  await recordDeletion(sdPath, 'note', noteId);
  console.log('Deletion recorded.');

  console.log('\n=== Done ===');
  console.log('The running app should discover this deletion on next sync.');
}

// ============================================
// Main
// ============================================

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  if (args.length < 1) {
    console.log('Usage: npx ts-node scripts/test-deletion-discovery.ts <command> [args...]');
    console.log('');
    console.log('Commands:');
    console.log('  info <sd-path>                    Show SD information');
    console.log('  list-tasks <sd-path>              List task IDs on disk');
    console.log('  list-notes <sd-path>              List note IDs on disk');
    console.log('  list-deletions <sd-path>          List deletion log entries');
    console.log('  delete-task <sd-path> <task-id>   Delete a task and record in deletion log');
    console.log('  delete-note <sd-path> <note-id>   Delete a note and record in deletion log');
    process.exit(1);
  }

  const [command, ...rest] = args;

  switch (command) {
    case 'info':
      if (rest.length < 1) {
        console.error('Usage: info <sd-path>');
        process.exit(1);
      }
      await cmdInfo(rest[0]!);
      break;

    case 'list-tasks':
      if (rest.length < 1) {
        console.error('Usage: list-tasks <sd-path>');
        process.exit(1);
      }
      await cmdListTasks(rest[0]!);
      break;

    case 'list-notes':
      if (rest.length < 1) {
        console.error('Usage: list-notes <sd-path>');
        process.exit(1);
      }
      await cmdListNotes(rest[0]!);
      break;

    case 'list-deletions':
      if (rest.length < 1) {
        console.error('Usage: list-deletions <sd-path>');
        process.exit(1);
      }
      await cmdListDeletions(rest[0]!);
      break;

    case 'delete-task':
      if (rest.length < 2) {
        console.error('Usage: delete-task <sd-path> <task-id>');
        process.exit(1);
      }
      await cmdDeleteTask(rest[0]!, rest[1]!);
      break;

    case 'delete-note':
      if (rest.length < 2) {
        console.error('Usage: delete-note <sd-path> <note-id>');
        process.exit(1);
      }
      await cmdDeleteNote(rest[0]!, rest[1]!);
      break;

    default:
      console.error(`Unknown command: ${command}`);
      process.exit(1);
  }
}

main().catch((err) => {
  console.error('Error:', err);
  process.exit(1);
});
