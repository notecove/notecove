#!/usr/bin/env npx tsx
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
  console.log(`SD ID: ${sdId}`);
  console.log(`SD Path: ${sdPath}`);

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

  // Load projects
  console.log('\n=== Loading Projects CRDT ===');
  try {
    const loadResult = await storageManager.loadProjects(sdId);

    // Inspect the raw Y.Doc
    const doc = loadResult.doc;
    const projectsMap = doc.getMap('projects') as Y.Map<Y.Map<unknown>>;
    console.log(`Total projects in CRDT: ${projectsMap.size}`);

    projectsMap.forEach((projectMap, projectId) => {
      // Project data is nested: projectMap -> metadata (Y.Map) -> name, deleted, etc.
      const metadataMap = projectMap.get('metadata') as Y.Map<unknown> | undefined;
      const name = metadataMap ? (metadataMap.get('name') as string) : '<no metadata>';
      const deleted = metadataMap ? (metadataMap.get('deleted') as boolean) : false;
      const slugPrefix = metadataMap ? (metadataMap.get('slugPrefix') as string) : '??';
      const purged = metadataMap ? (metadataMap.get('purged') as boolean) : false;
      console.log(
        `  - "${name}" (id: ${projectId}, slug: ${slugPrefix}, deleted: ${deleted ?? false}, purged: ${purged ?? false})`
      );
    });

    // Search for Pre-release
    let found = false;
    projectsMap.forEach((projectMap, projectId) => {
      const metadataMap = projectMap.get('metadata') as Y.Map<unknown> | undefined;
      const name = metadataMap ? ((metadataMap.get('name') as string) ?? '') : '';
      if (name.toLowerCase().includes('pre-release')) {
        found = true;
        console.log(`\nFound "Pre-release" project:`);
        console.log(`  id: ${projectId}`);
        if (metadataMap) {
          metadataMap.forEach((value, key) => {
            console.log(`  metadata.${key}: ${JSON.stringify(value)}`);
          });
        }
        // Also dump top-level keys
        projectMap.forEach((_value, key) => {
          if (key !== 'metadata') {
            console.log(`  ${key}: [${typeof _value}]`);
          }
        });
      }
    });
    if (!found) {
      console.log(`\n"Pre-release Notecove" project NOT FOUND in CRDT`);
    }

    doc.destroy();
  } catch (error) {
    console.error('Failed to load projects:', error);
  }

  // Load JUST the specific log file that contains "Pre-release"
  console.log('\n=== Inspecting specific log file with "Pre-release" ===');
  try {
    const targetFile =
      'aqqnyk7661b04vc3mgw8qv0ve0.yfrv4pd6mawybcpqe36cnq7rbq.1772910505125.crdtlog';
    const logsDir2 = path.join(sdPath, 'projects', 'logs');
    const filePath = path.join(logsDir2, targetFile);
    const fileData = await fs.readFile(filePath);
    console.log(`File size: ${fileData.length} bytes`);

    // Try to apply just this one update to a fresh doc
    const singleDoc = new Y.Doc();
    try {
      Y.applyUpdate(singleDoc, new Uint8Array(fileData));
      const singleProjects = singleDoc.getMap('projects') as Y.Map<Y.Map<unknown>>;
      console.log(`Projects in this single file: ${singleProjects.size}`);
      singleProjects.forEach((projectMap, projectId) => {
        const metadataMap = projectMap.get('metadata') as Y.Map<unknown> | undefined;
        const name = metadataMap ? (metadataMap.get('name') as string) : '<no metadata>';
        const deleted = metadataMap ? (metadataMap.get('deleted') as boolean) : false;
        const purged = metadataMap ? (metadataMap.get('purged') as boolean) : false;
        console.log(
          `  - "${name}" (id: ${projectId}, deleted: ${deleted ?? false}, purged: ${purged ?? false})`
        );
      });
    } catch (err) {
      console.log(`Failed to parse as single update: ${err}`);
    }
    singleDoc.destroy();

    // Also try loading all files for this profile/instance combo incrementally
    console.log('\n=== Loading all aqqnyk... files incrementally ===');
    const allFiles = await fs.readdir(logsDir2);
    const aqqFiles = allFiles
      .filter((f) => f.startsWith('aqqnyk7661b04vc3mgw8qv0ve0.yfrv4pd6mawybcpqe36cnq7rbq'))
      .sort();
    console.log(`Found ${aqqFiles.length} files for this profile/instance`);
    const incrementalDoc = new Y.Doc();
    for (const file of aqqFiles) {
      const data = await fs.readFile(path.join(logsDir2, file));
      Y.applyUpdate(incrementalDoc, new Uint8Array(data));
      const projects = incrementalDoc.getMap('projects') as Y.Map<Y.Map<unknown>>;
      // Check if Pre-release exists after this file
      let hasPreRelease = false;
      projects.forEach((pm) => {
        const md = pm.get('metadata') as Y.Map<unknown> | undefined;
        if (md) {
          const n = md.get('name') as string;
          if (n && n.toLowerCase().includes('pre-release')) hasPreRelease = true;
        }
      });
      console.log(`  After ${file}: ${projects.size} projects, Pre-release: ${hasPreRelease}`);
    }
    // Final state
    const finalProjects = incrementalDoc.getMap('projects') as Y.Map<Y.Map<unknown>>;
    console.log(`\nFinal state from aqqnyk files only:`);
    finalProjects.forEach((projectMap, projectId) => {
      const metadataMap = projectMap.get('metadata') as Y.Map<unknown> | undefined;
      const name = metadataMap ? (metadataMap.get('name') as string) : '<no metadata>';
      const deleted = metadataMap ? (metadataMap.get('deleted') as boolean) : false;
      const purged = metadataMap ? (metadataMap.get('purged') as boolean) : false;
      console.log(`  - "${name}" (id: ${projectId}, deleted: ${deleted}, purged: ${purged})`);
    });
    incrementalDoc.destroy();
  } catch (error) {
    console.error('Failed to inspect specific file:', error);
  }

  // Also list the log files
  console.log('\n=== Project Log Files ===');
  const logsDir = path.join(sdPath, 'projects', 'logs');
  const files = await fs.readdir(logsDir);
  console.log(`Total files: ${files.length}`);
  for (const file of files) {
    const stat = await fs.stat(path.join(logsDir, file));
    console.log(`  ${file} (${stat.size} bytes)`);
  }
}

main().catch(console.error);
