#!/usr/bin/env npx tsx
/**
 * diagnose-folder-load - Reproduce exact folder tree loading path
 *
 * Usage: npx tsx tools/diagnose-folder-load.ts <sd-path>
 *
 * Simulates the exact code path used by FolderStorageManager.loadFolderTree()
 * and FolderTreeManager.loadFolderTree() to identify where folders get lost.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as Y from 'yjs';
import { FolderTreeDoc } from '../src/crdt/folder-tree-doc';
import { LogReader } from '../src/storage/log-reader';
import { SnapshotReader } from '../src/storage/snapshot-reader';
import type { FileSystemAdapter } from '../src/storage/types';

// Create a minimal FileSystemAdapter using node fs
const fsAdapter: FileSystemAdapter = {
  readFile: async (filePath: string) => new Uint8Array(fs.readFileSync(filePath)),
  writeFile: async (filePath: string, data: Uint8Array) => fs.writeFileSync(filePath, data),
  deleteFile: async (filePath: string) => fs.unlinkSync(filePath),
  exists: async (filePath: string) => fs.existsSync(filePath),
  mkdir: async (dirPath: string) => {
    fs.mkdirSync(dirPath, { recursive: true });
  },
  listFiles: async (dirPath: string) => fs.readdirSync(dirPath),
  stat: async (filePath: string) => {
    const s = fs.statSync(filePath);
    return { size: s.size, mtime: s.mtime.getTime() };
  },
  joinPath: (...parts: string[]) => path.join(...parts),
  rename: async (oldPath: string, newPath: string) => fs.renameSync(oldPath, newPath),
};

async function main() {
  const sdPath = process.argv[2];
  if (!sdPath) {
    console.log('Usage: npx tsx tools/diagnose-folder-load.ts <sd-path>');
    process.exit(1);
  }

  const logsDir = path.join(sdPath, 'folders', 'logs');
  const snapshotsDir = path.join(sdPath, 'folders', 'snapshots');

  console.log(`\n=== Step 1: loadFromDisk simulation ===`);
  console.log(`Logs dir: ${logsDir}`);
  console.log(`Snapshots dir: ${snapshotsDir}`);

  // Step 1: Check for snapshots
  const bestSnapshot = await SnapshotReader.findBestSnapshot(snapshotsDir, fsAdapter);
  console.log(`Best snapshot: ${bestSnapshot ? bestSnapshot.filename : 'NONE'}`);

  // Step 2: Create Y.Doc and apply log records (same as loadFromDisk)
  const doc1 = new Y.Doc();
  const vectorClock: Record<string, { sequence: number; offset: number; file: string }> = {};

  const logFiles = await LogReader.listLogFiles(logsDir, fsAdapter);
  console.log(`\nLog files found: ${logFiles.length}`);

  let totalRecords = 0;
  for (const logFile of logFiles) {
    let fileRecords = 0;
    const existingEntry = vectorClock[logFile.instanceId];

    let startOffset: number | undefined;
    let startSequence = 0;

    if (existingEntry && existingEntry.file === logFile.filename) {
      startOffset = existingEntry.offset;
      startSequence = existingEntry.sequence;
    } else if (existingEntry) {
      if (logFile.filename <= existingEntry.file) {
        console.log(`  Skipping ${logFile.filename} (older than ${existingEntry.file})`);
        continue;
      }
      startOffset = undefined;
      startSequence = 0;
    }

    let maxSequence = startSequence;
    let lastOffset = startOffset || 0;

    try {
      for await (const record of LogReader.readRecords(logFile.path, fsAdapter, startOffset)) {
        if (record.sequence <= startSequence) continue;
        Y.applyUpdate(doc1, record.data);
        if (record.sequence > maxSequence) maxSequence = record.sequence;
        lastOffset = record.offset + record.bytesRead;
        fileRecords++;
      }
    } catch (error: any) {
      console.warn(`  Error reading ${logFile.filename}: ${error.message}`);
    }

    if (maxSequence > startSequence) {
      vectorClock[logFile.instanceId] = {
        sequence: maxSequence,
        offset: lastOffset,
        file: logFile.filename,
      };
    }
    totalRecords += fileRecords;
    if (fileRecords > 0) {
      console.log(`  ${logFile.filename}: ${fileRecords} records applied`);
    }
  }

  // Check doc1 state
  const foldersMap1 = doc1.getMap('folders') as Y.Map<Y.Map<unknown>>;
  console.log(`\nDoc1 (loadFromDisk result):`);
  console.log(`  Total records applied: ${totalRecords}`);
  console.log(`  Folders in Y.Map: ${foldersMap1.size}`);

  // Count active vs deleted
  let active1 = 0,
    deleted1 = 0;
  foldersMap1.forEach((folderMap) => {
    if (folderMap.get('deleted')) deleted1++;
    else active1++;
  });
  console.log(`  Active: ${active1}, Deleted: ${deleted1}`);

  // Step 3: Simulate FolderTreeManager.loadFolderTree()
  console.log(`\n=== Step 2: FolderTreeManager simulation ===`);
  const sdId = 'test-sd';
  const folderTree = new FolderTreeDoc(sdId);

  // This is what FolderTreeManager does:
  const encodedState = Y.encodeStateAsUpdate(doc1);
  console.log(`  Encoded state size: ${encodedState.length} bytes`);

  Y.applyUpdate(folderTree.doc, encodedState, 'load');
  doc1.destroy();

  const foldersMap2 = folderTree.doc.getMap('folders') as Y.Map<Y.Map<unknown>>;
  console.log(`  Folders in FolderTreeDoc after apply: ${foldersMap2.size}`);

  // Get active/visible folders
  const allFolders = folderTree.getAllFolders();
  const activeFolders = folderTree.getActiveFolders();
  const visibleFolders = folderTree.getVisibleFolders();

  console.log(`\n=== Results ===`);
  console.log(`  getAllFolders(): ${allFolders.length}`);
  console.log(`  getActiveFolders(): ${activeFolders.length}`);
  console.log(`  getVisibleFolders(): ${visibleFolders.length}`);

  if (visibleFolders.length !== activeFolders.length) {
    console.log(
      `\n  WARNING: ${activeFolders.length - visibleFolders.length} folders hidden by hasDeletedAncestor check!`
    );
    const hiddenFolders = activeFolders.filter((f) => !visibleFolders.find((v) => v.id === f.id));
    for (const f of hiddenFolders) {
      console.log(
        `    - ${f.name} (id: ${f.id.substring(0, 12)}..., parentId: ${f.parentId?.substring(0, 12)}...)`
      );
    }
  }

  // Print first 10 visible folders
  if (visibleFolders.length > 0) {
    console.log(`\n  First 10 visible folders:`);
    for (const f of visibleFolders.slice(0, 10)) {
      console.log(`    - ${f.name} (parentId: ${f.parentId ?? 'null'})`);
    }
  }

  folderTree.destroy();
}

main().catch(console.error);
