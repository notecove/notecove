#!/usr/bin/env npx tsx
/**
 * diagnose-sd - Diagnostic tool for Storage Directory issues
 *
 * Usage: npx ts-node tools/diagnose-sd.ts <sd-path>
 *
 * Analyzes:
 * - Folder CRDT state (loads all logs, reports active/deleted/orphaned folders)
 * - Note discovery (counts notes on disk vs deletion logs)
 * - Note content validity (checks for empty content)
 */

import * as fs from 'fs';
import * as path from 'path';
import * as Y from 'yjs';
import { readLogHeader, readLogRecord, LOG_HEADER_SIZE } from '../src/storage/binary-format';

interface FolderInfo {
  id: string;
  name: string;
  parentId: string | null;
  sdId: string;
  order: number;
  deleted: boolean;
}

function readAllLogRecords(logDir: string): { data: Uint8Array; sequence: number; file: string }[] {
  if (!fs.existsSync(logDir)) return [];

  const files = fs
    .readdirSync(logDir)
    .filter((f) => f.endsWith('.crdtlog'))
    .sort();
  const records: { data: Uint8Array; sequence: number; file: string }[] = [];

  for (const file of files) {
    const filePath = path.join(logDir, file);
    const buffer = new Uint8Array(fs.readFileSync(filePath));
    const header = readLogHeader(buffer);

    if (!header.valid) {
      console.warn(`  Warning: Invalid header in ${file}`);
      continue;
    }

    let offset = LOG_HEADER_SIZE;
    while (offset < buffer.length) {
      try {
        const record = readLogRecord(buffer, offset);
        if (record.terminated) break;
        records.push({ data: record.data, sequence: record.sequence, file });
        offset += record.bytesRead;
      } catch (e) {
        console.warn(`  Warning: Error reading record at offset ${offset} in ${file}: ${e}`);
        break;
      }
    }
  }

  return records;
}

function loadFolderTree(sdPath: string): FolderInfo[] {
  const logsDir = path.join(sdPath, 'folders', 'logs');
  const records = readAllLogRecords(logsDir);

  console.log(`\n=== Folder CRDT Analysis ===`);
  console.log(
    `Log files: ${fs.existsSync(logsDir) ? fs.readdirSync(logsDir).filter((f) => f.endsWith('.crdtlog')).length : 0}`
  );
  console.log(`Total records across all logs: ${records.length}`);

  const doc = new Y.Doc();
  for (const record of records) {
    try {
      Y.applyUpdate(doc, record.data);
    } catch (e) {
      console.warn(
        `  Warning: Failed to apply update from ${record.file} seq ${record.sequence}: ${e}`
      );
    }
  }

  const foldersMap = doc.getMap('folders') as Y.Map<Y.Map<unknown>>;
  const folders: FolderInfo[] = [];

  foldersMap.forEach((folderMap) => {
    folders.push({
      id: folderMap.get('id') as string,
      name: folderMap.get('name') as string,
      parentId: (folderMap.get('parentId') as string | null) ?? null,
      sdId: folderMap.get('sdId') as string,
      order: folderMap.get('order') as number,
      deleted: folderMap.get('deleted') as boolean,
    });
  });

  doc.destroy();
  return folders;
}

function countNotesOnDisk(sdPath: string): string[] {
  const notesDir = path.join(sdPath, 'notes');
  if (!fs.existsSync(notesDir)) return [];

  const noteIds: string[] = [];
  for (const first of fs.readdirSync(notesDir)) {
    const fp = path.join(notesDir, first);
    if (!fs.statSync(fp).isDirectory()) continue;
    if (first.length === 1) {
      for (const second of fs.readdirSync(fp)) {
        const sp = path.join(fp, second);
        if (!fs.statSync(sp).isDirectory() || second.length !== 1) continue;
        for (const note of fs.readdirSync(sp)) {
          const np = path.join(sp, note);
          if (fs.statSync(np).isDirectory()) noteIds.push(note);
        }
      }
    } else {
      noteIds.push(first);
    }
  }
  return noteIds;
}

function getDeletedIds(sdPath: string): Set<string> {
  const deletedIds = new Set<string>();
  const deletionDirs = [path.join(sdPath, 'deleted'), path.join(sdPath, 'deletion')];

  for (const dir of deletionDirs) {
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith('.log') && !file.endsWith('.deletions')) continue;
      const content = fs.readFileSync(path.join(dir, file), 'utf-8');
      for (const line of content.split('\n').filter((l) => l.length > 0)) {
        const parts = line.split('|');
        if (parts.length >= 2) {
          if (parts[0] === 'note' || parts[0] === 'task') {
            deletedIds.add(parts[1]!);
          } else if (!['folder', 'project'].includes(parts[0]!)) {
            deletedIds.add(parts[0]!);
          }
        }
      }
    }
  }
  return deletedIds;
}

function checkNoteContent(
  sdPath: string,
  noteId: string
): { hasLogs: boolean; hasSnapshots: boolean; logRecordCount: number } {
  const notePath = getShardedNotePath(sdPath, noteId);
  const logsDir = path.join(notePath, 'logs');
  const snapshotsDir = path.join(notePath, 'snapshots');

  const hasLogs =
    fs.existsSync(logsDir) &&
    fs.readdirSync(logsDir).filter((f) => f.endsWith('.crdtlog')).length > 0;
  const hasSnapshots = fs.existsSync(snapshotsDir) && fs.readdirSync(snapshotsDir).length > 0;

  let logRecordCount = 0;
  if (hasLogs) {
    const records = readAllLogRecords(logsDir);
    logRecordCount = records.length;
  }

  return { hasLogs, hasSnapshots, logRecordCount };
}

function getShardedNotePath(sdPath: string, noteId: string): string {
  const first = noteId[0]!;
  const second = noteId[1]!;
  return path.join(sdPath, 'notes', first, second, noteId);
}

function loadNoteDoc(
  sdPath: string,
  noteId: string
): { hasContent: boolean; folderId: string | null; isTask: boolean } | null {
  const notePath = getShardedNotePath(sdPath, noteId);
  const logsDir = path.join(notePath, 'logs');
  const snapshotsDir = path.join(notePath, 'snapshots');

  const doc = new Y.Doc();

  // Try snapshots first
  if (fs.existsSync(snapshotsDir)) {
    const snapFiles = fs
      .readdirSync(snapshotsDir)
      .filter((f) => f.endsWith('.snapshot'))
      .sort()
      .reverse();
    // For simplicity, skip compressed snapshots in this diagnostic
  }

  // Apply log records
  if (fs.existsSync(logsDir)) {
    const records = readAllLogRecords(logsDir);
    for (const record of records) {
      try {
        Y.applyUpdate(doc, record.data);
      } catch {
        // skip bad records
      }
    }
  }

  const content = doc.getXmlFragment('content');
  const metadata = doc.getMap('metadata') as Y.Map<unknown>;
  const folderId = (metadata.get('folderId') as string | null) ?? null;
  const isTask = (metadata.get('isTask') as boolean) ?? false;
  const hasContent = content.length > 0;

  doc.destroy();
  return { hasContent, folderId, isTask };
}

// Main
const sdPath = process.argv[2];
if (!sdPath) {
  console.log('Usage: npx ts-node tools/diagnose-sd.ts <sd-path>');
  process.exit(1);
}

console.log(`\nDiagnosing SD: ${sdPath}\n`);

// 1. Folder tree analysis
const folders = loadFolderTree(sdPath);
const activeFolders = folders.filter((f) => !f.deleted);
const deletedFolders = folders.filter((f) => f.deleted);

// Check for orphaned folders (parent doesn't exist or is deleted)
const folderMap = new Map(folders.map((f) => [f.id, f]));
const orphanedFolders = activeFolders.filter((f) => {
  if (f.parentId === null) return false;
  const parent = folderMap.get(f.parentId);
  if (!parent) return true; // parent missing
  if (parent.deleted) return true; // parent deleted
  return false;
});

console.log(`Total folders in CRDT: ${folders.length}`);
console.log(`Active folders: ${activeFolders.length}`);
console.log(`Deleted folders: ${deletedFolders.length}`);
console.log(`Orphaned folders (active but parent missing/deleted): ${orphanedFolders.length}`);

if (activeFolders.length > 0) {
  console.log(`\nActive folder tree:`);
  // Print tree
  const rootFolders = activeFolders
    .filter((f) => f.parentId === null)
    .sort((a, b) => a.order - b.order);
  function printTree(folder: FolderInfo, indent: number) {
    const prefix = '  '.repeat(indent);
    const orphanMark = orphanedFolders.includes(folder) ? ' [ORPHANED]' : '';
    console.log(
      `${prefix}- ${folder.name} (id: ${folder.id.substring(0, 8)}..., order: ${folder.order})${orphanMark}`
    );
    const children = activeFolders
      .filter((f) => f.parentId === folder.id)
      .sort((a, b) => a.order - b.order);
    for (const child of children) {
      printTree(child, indent + 1);
    }
  }
  for (const root of rootFolders) {
    printTree(root, 1);
  }

  if (orphanedFolders.length > 0) {
    console.log(`\nOrphaned folders (not in tree):`);
    for (const f of orphanedFolders) {
      const parentInfo = f.parentId
        ? folderMap.get(f.parentId)
          ? `parent "${folderMap.get(f.parentId)!.name}" deleted=${folderMap.get(f.parentId)!.deleted}`
          : `parent ${f.parentId.substring(0, 8)}... MISSING`
        : 'null parent';
      console.log(`  - ${f.name} (${parentInfo})`);
    }
  }
}

if (deletedFolders.length > 0) {
  console.log(`\nDeleted folders:`);
  for (const f of deletedFolders) {
    console.log(`  - ${f.name} (id: ${f.id.substring(0, 8)}...)`);
  }
}

// 2. Note analysis
console.log(`\n=== Note Discovery Analysis ===`);
const noteIds = countNotesOnDisk(sdPath);
const deletedIds = getDeletedIds(sdPath);
const liveNoteIds = noteIds.filter((id) => !deletedIds.has(id));

console.log(`Note directories on disk: ${noteIds.length}`);
console.log(`Deleted item IDs in logs: ${deletedIds.size}`);
console.log(`Live notes (not deleted): ${liveNoteIds.length}`);

// 3. Sample some notes to check content and folder assignment
console.log(`\n=== Note Content Sampling (checking all live notes) ===`);
let emptyContentCount = 0;
let withFolderCount = 0;
let withoutFolderCount = 0;
let taskCount = 0;
let failedToLoad = 0;
const folderIdCounts = new Map<string, number>();

for (const noteId of liveNoteIds) {
  try {
    const info = loadNoteDoc(sdPath, noteId);
    if (!info) {
      failedToLoad++;
      continue;
    }
    if (!info.hasContent) emptyContentCount++;
    if (info.isTask) {
      taskCount++;
      continue;
    }
    if (info.folderId) {
      withFolderCount++;
      folderIdCounts.set(info.folderId, (folderIdCounts.get(info.folderId) || 0) + 1);
    } else {
      withoutFolderCount++;
    }
  } catch (e) {
    failedToLoad++;
  }
}

console.log(`Notes with content: ${liveNoteIds.length - emptyContentCount}`);
console.log(`Notes with empty content: ${emptyContentCount}`);
console.log(`Notes (non-task) with folder assignment: ${withFolderCount}`);
console.log(`Notes (non-task) without folder: ${withoutFolderCount}`);
console.log(`Items that are tasks: ${taskCount}`);
console.log(`Failed to load: ${failedToLoad}`);

// Check folder references against folder tree
console.log(`\n=== Folder Reference Validation ===`);
let validFolderRefs = 0;
let invalidFolderRefs = 0;
const missingFolderIds = new Set<string>();

for (const [folderId, count] of folderIdCounts) {
  const folder = folderMap.get(folderId);
  if (folder && !folder.deleted) {
    validFolderRefs += count;
  } else {
    invalidFolderRefs += count;
    missingFolderIds.add(folderId);
    const status = folder ? 'DELETED' : 'MISSING from CRDT';
    console.log(
      `  Folder ${folderId.substring(0, 12)}... is ${status} (${count} notes reference it)`
    );
  }
}

console.log(`\nNotes referencing valid folders: ${validFolderRefs}`);
console.log(`Notes referencing invalid/missing folders: ${invalidFolderRefs}`);
console.log(`Unique missing/invalid folder IDs: ${missingFolderIds.size}`);
