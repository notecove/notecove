#!/usr/bin/env npx tsx
/**
 * Scan all task CRDT files and find tasks that reference project IDs
 * not present in the project CRDT.
 */
import * as Y from 'yjs';
import { NodeFileSystemAdapter } from '../src/main/storage/node-fs-adapter';
import { AppendLogManager } from '@notecove/shared';

async function main() {
  const sdPath =
    process.argv[2] ??
    '/Users/drew/Library/Mobile Documents/com~apple~CloudDocs/notecove-prod-0.3.x';

  const fs = await import('fs/promises');
  const path = await import('path');
  const sdIdContent = await fs.readFile(path.join(sdPath, 'SD_ID'), 'utf-8');
  const sdId = sdIdContent.trim();

  const fsAdapter = new NodeFileSystemAdapter();

  const mockDb = {
    getFolderSyncState: async () => null,
    upsertFolderSyncState: async () => {},
    getNoteSyncState: async () => null,
    upsertNoteSyncState: async () => {},
    getTaskSyncState: async () => null,
    upsertTaskSyncState: async () => {},
    getProjectsSyncState: async () => null,
    upsertProjectsSyncState: async () => {},
    getSmartFolderSyncState: async () => null,
    upsertSmartFolderSyncState: async () => {},
  };

  const storageManager = new AppendLogManager(
    fsAdapter,
    mockDb,
    'diag-profile',
    'diag-instance',
    undefined
  );

  storageManager.registerSD(sdId, sdPath);

  // Load projects to get known project IDs
  const loadResult = await storageManager.loadProjects(sdId);
  const doc = loadResult.doc;
  const projectsMap = doc.getMap('projects') as Y.Map<Y.Map<unknown>>;
  const knownProjectIds = new Set<string>();
  projectsMap.forEach((_pm, projectId) => {
    knownProjectIds.add(projectId);
  });
  console.log(`Known project IDs: ${[...knownProjectIds].join(', ')}`);
  doc.destroy();

  // Scan task directories for project references
  const tasksDir = path.join(sdPath, 'tasks');
  const shards1 = await fs.readdir(tasksDir);

  const orphanedProjects = new Map<string, string[]>(); // projectId -> [taskId, ...]
  let totalTasks = 0;
  let tasksWithProject = 0;

  for (const shard1 of shards1) {
    if (shard1 === 'logs' || shard1.startsWith('.')) continue;
    const shard1Path = path.join(tasksDir, shard1);
    const stat1 = await fs.stat(shard1Path);
    if (!stat1.isDirectory()) continue;

    const shards2 = await fs.readdir(shard1Path);
    for (const shard2 of shards2) {
      if (shard2.startsWith('.')) continue;
      const shard2Path = path.join(shard1Path, shard2);
      const stat2 = await fs.stat(shard2Path);
      if (!stat2.isDirectory()) continue;

      const taskDirs = await fs.readdir(shard2Path);
      for (const taskId of taskDirs) {
        if (taskId.startsWith('.')) continue;
        const taskDir = path.join(shard2Path, taskId);
        const taskStat = await fs.stat(taskDir);
        if (!taskStat.isDirectory()) continue;

        totalTasks++;

        // Load this task's CRDT
        try {
          const taskLoadResult = await storageManager.loadTask(sdId, taskId);
          const taskDoc = taskLoadResult.doc;

          // Task fields are in the 'metadata' map
          const metadataMap = taskDoc.getMap('metadata') as Y.Map<unknown>;
          const projectId = metadataMap.get('projectId') as string | null;
          if (projectId) {
            tasksWithProject++;
            if (!knownProjectIds.has(projectId)) {
              if (!orphanedProjects.has(projectId)) {
                orphanedProjects.set(projectId, []);
              }
              orphanedProjects.get(projectId)!.push(taskId);
            }
          }

          const title = metadataMap.get('title') as string | null;
          const slug = metadataMap.get('slug') as string | null;

          if (projectId && !knownProjectIds.has(projectId)) {
            if (orphanedProjects.get(projectId)!.length <= 5) {
              console.log(`  Orphan task: "${title}" (slug: ${slug}, projectId: ${projectId})`);
            }
          }

          taskDoc.destroy();
        } catch (err) {
          // Skip tasks that fail to load
        }
      }
    }
  }

  console.log(`\n=== Summary ===`);
  console.log(`Total tasks scanned: ${totalTasks}`);
  console.log(`Tasks with projectId: ${tasksWithProject}`);
  console.log(`Orphaned project IDs (not in CRDT): ${orphanedProjects.size}`);
  for (const [projectId, taskIds] of orphanedProjects) {
    console.log(`  Project ${projectId}: ${taskIds.length} tasks`);
    if (taskIds.length > 5) {
      console.log(`    (showing first 5 of ${taskIds.length})`);
    }
  }
}

main().catch(console.error);
