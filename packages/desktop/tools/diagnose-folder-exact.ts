#!/usr/bin/env npx tsx
/**
 * diagnose-folder-exact - Reproduce EXACT Electron app folder loading path
 *
 * Uses the same classes as the running app: NodeFileSystemAdapter,
 * AppendLogManager, FolderStorageManager, FolderTreeDoc
 */

import * as Y from 'yjs';
import { NodeFileSystemAdapter } from '../src/main/storage/node-fs-adapter';
import { FolderTreeDoc, AppendLogManager } from '@notecove/shared';

async function main() {
  const sdPath =
    process.argv[2] ??
    '/Users/drew/Library/Mobile Documents/com~apple~CloudDocs/notecove-prod-0.3.x';

  // Read the SD_ID file to get the sdId (same as migrateAndGetSdId)
  const fs = await import('fs/promises');
  const path = await import('path');
  const sdIdContent = await fs.readFile(path.join(sdPath, 'SD_ID'), 'utf-8');
  const sdId = sdIdContent.trim();
  console.log(`SD ID from file: "${sdId}"`);
  console.log(`SD Path: ${sdPath}`);

  // Create the exact same adapter used by the Electron app
  const fsAdapter = new NodeFileSystemAdapter();

  // Create a mock DB that returns null for folder cache (simulating new profile)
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

  // Create AppendLogManager (same as the app does)
  const storageManager = new AppendLogManager(
    fsAdapter,
    mockDb,
    'test-profile',
    'test-instance',
    undefined // no compression
  );

  // Register the SD (same as the app does in index.ts)
  storageManager.registerSD(sdId, sdPath);
  console.log(`Registered SD: ${sdId} at ${sdPath}`);

  // Step 1: Load folder tree via AppendLogManager (same as app)
  console.log('\n=== Step 1: AppendLogManager.loadFolderTree() ===');
  try {
    const loadResult = await storageManager.loadFolderTree(sdId);
    const foldersMap = loadResult.doc.getMap('folders') as Y.Map<Y.Map<unknown>>;
    console.log(`  Folders in loaded Y.Doc: ${foldersMap.size}`);

    // Count active/deleted
    let active = 0,
      deleted = 0;
    foldersMap.forEach((fm) => {
      if (fm.get('deleted')) deleted++;
      else active++;
    });
    console.log(`  Active: ${active}, Deleted: ${deleted}`);

    // Step 2: Apply to FolderTreeDoc (same as FolderTreeManager.loadFolderTreeUpdates)
    console.log('\n=== Step 2: FolderTreeDoc (same as loadFolderTreeUpdates) ===');
    const folderTree = new FolderTreeDoc(sdId);
    Y.applyUpdate(folderTree.doc, Y.encodeStateAsUpdate(loadResult.doc), 'load');
    loadResult.doc.destroy();

    const allFolders = folderTree.getAllFolders();
    const activeFolders = folderTree.getActiveFolders();
    const visibleFolders = folderTree.getVisibleFolders();

    console.log(`  getAllFolders(): ${allFolders.length}`);
    console.log(`  getActiveFolders(): ${activeFolders.length}`);
    console.log(`  getVisibleFolders(): ${visibleFolders.length}`);

    if (visibleFolders.length > 0) {
      console.log(`\n  First 5 visible folders:`);
      for (const f of visibleFolders.slice(0, 5)) {
        console.log(`    - ${f.name} (id: ${f.id.substring(0, 12)}...)`);
      }
    } else {
      console.log(`\n  NO VISIBLE FOLDERS! This is the bug.`);
    }

    // Step 3: Check what StorageDirectoryContext would see
    console.log('\n=== Step 3: What folder:listAll would return ===');
    const returnData = folderTree
      .getVisibleFolders()
      .filter((folder: { deleted: boolean }) => !folder.deleted);
    console.log(`  Filtered folders (non-deleted): ${returnData.length}`);

    folderTree.destroy();
  } catch (error) {
    console.error('\n=== ERROR during loading ===');
    console.error(error);
    console.error('\nThis error would be silently caught by loadFolderTreeUpdates!');
    console.error('The folder tree would appear EMPTY to the user.');
  }

  // Step 4: Also try listing the log files directly
  console.log('\n=== Step 4: Direct log file listing ===');
  const logsDir = path.join(sdPath, 'folders', 'logs');
  try {
    const files = await fsAdapter.listFiles(logsDir);
    const crdtFiles = files.filter(
      (f: string) => f.endsWith('.crdtlog') || f.endsWith('.crdtlog.zst')
    );
    console.log(`  Files in ${logsDir}: ${files.length}`);
    console.log(`  CRDT log files: ${crdtFiles.length}`);
  } catch (error) {
    console.error(`  Failed to list files in ${logsDir}:`, error);
  }
}

main().catch(console.error);
