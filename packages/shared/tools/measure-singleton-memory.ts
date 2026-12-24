#!/usr/bin/env npx tsx
/**
 * measure-singleton-memory - Measure memory footprint of singleton CRDTs
 *
 * Usage: npx tsx tools/measure-singleton-memory.ts <sd-path>
 *
 * Loads folder, project, and smart-folder singleton CRDTs and reports:
 * - Entry counts (active vs deleted)
 * - Encoded state size (what gets written to disk/transferred)
 * - In-memory Y.Doc size estimate
 * - Per-entry cost
 */

import * as fs from 'fs';
import * as path from 'path';
import * as Y from 'yjs';
import { readLogHeader, readLogRecord, LOG_HEADER_SIZE } from '../src/storage/binary-format';

function readAllLogRecords(logDir: string): Uint8Array[] {
  if (!fs.existsSync(logDir)) return [];

  const files = fs
    .readdirSync(logDir)
    .filter((f) => f.endsWith('.crdtlog'))
    .sort();
  const records: Uint8Array[] = [];

  for (const file of files) {
    const filePath = path.join(logDir, file);
    const buffer = new Uint8Array(fs.readFileSync(filePath));
    const header = readLogHeader(buffer);
    if (!header.valid) continue;

    let offset = LOG_HEADER_SIZE;
    while (offset < buffer.length) {
      try {
        const record = readLogRecord(buffer, offset);
        if (record.terminated) break;
        records.push(record.data);
        offset += record.bytesRead;
      } catch {
        break;
      }
    }
  }

  return records;
}

function loadSnapshotIfExists(snapshotsDir: string): Uint8Array | null {
  if (!fs.existsSync(snapshotsDir)) return null;
  const snapFiles = fs
    .readdirSync(snapshotsDir)
    .filter((f) => f.endsWith('.snapshot'))
    .sort()
    .reverse();
  if (snapFiles.length === 0) return null;
  return new Uint8Array(fs.readFileSync(path.join(snapshotsDir, snapFiles[0]!)));
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface SingletonAnalysis {
  name: string;
  mapName: string;
  logsDir: string;
  snapshotsDir: string;
}

const singletons: SingletonAnalysis[] = [
  {
    name: 'Folders',
    mapName: 'folders',
    logsDir: 'folders/logs',
    snapshotsDir: 'folders/snapshots',
  },
  {
    name: 'Projects',
    mapName: 'projects',
    logsDir: 'projects/logs',
    snapshotsDir: 'projects/snapshots',
  },
  {
    name: 'Smart Folders',
    mapName: 'smartFolders',
    logsDir: 'virtual-folders/logs',
    snapshotsDir: 'virtual-folders/snapshots',
  },
];

const sdPath = process.argv[2];
if (!sdPath) {
  console.log('Usage: npx tsx tools/measure-singleton-memory.ts <sd-path>');
  process.exit(1);
}

console.log(`\nMeasuring singleton CRDT memory for: ${sdPath}\n`);
console.log('='.repeat(70));

// Force GC if available
const canGC = typeof global.gc === 'function';
if (!canGC) {
  console.log('Note: Run with --expose-gc for more accurate memory measurements');
  console.log('  npx tsx --v8-flags=--expose-gc tools/measure-singleton-memory.ts <sd-path>\n');
}

for (const singleton of singletons) {
  const logsDir = path.join(sdPath, singleton.logsDir);
  const snapshotsDir = path.join(sdPath, singleton.snapshotsDir);

  console.log(`\n--- ${singleton.name} ---`);

  // Count log files and total raw size on disk
  const logFiles = fs.existsSync(logsDir)
    ? fs.readdirSync(logsDir).filter((f) => f.endsWith('.crdtlog') || f.endsWith('.crdtlog.zst'))
    : [];
  const rawLogSize = logFiles.reduce((sum, f) => {
    return sum + fs.statSync(path.join(logsDir, f)).size;
  }, 0);

  console.log(`Log files: ${logFiles.length} (${formatBytes(rawLogSize)} on disk)`);

  // Load into Y.Doc
  if (canGC) global.gc!();
  const heapBefore = process.memoryUsage().heapUsed;

  const doc = new Y.Doc();

  // Apply snapshot if exists
  const snapshot = loadSnapshotIfExists(snapshotsDir);
  if (snapshot) {
    Y.applyUpdate(doc, snapshot);
    console.log(`Snapshot: yes (${formatBytes(snapshot.length)})`);
  }

  // Apply log records
  const records = readAllLogRecords(logsDir);
  for (const data of records) {
    try {
      Y.applyUpdate(doc, data);
    } catch {
      // skip bad records
    }
  }

  if (canGC) global.gc!();
  const heapAfter = process.memoryUsage().heapUsed;
  const heapDelta = heapAfter - heapBefore;

  // Encoded state (what would be transmitted/stored as snapshot)
  const encodedState = Y.encodeStateAsUpdate(doc);
  const encodedSnapshot = Y.encodeStateVector(doc);

  // Analyze entries
  const map = doc.getMap(singleton.mapName) as Y.Map<Y.Map<unknown>>;
  let active = 0;
  let deleted = 0;

  map.forEach((entry) => {
    const isDeleted =
      (entry.get('deleted') as boolean) === true || (entry.get('purged') as boolean) === true;
    if (isDeleted) deleted++;
    else active++;
  });

  const total = active + deleted;

  console.log(`Log records: ${records.length}`);
  console.log(`Entries: ${total} total (${active} active, ${deleted} deleted/purged)`);
  console.log(`Encoded state size: ${formatBytes(encodedState.length)}`);
  console.log(`State vector size: ${formatBytes(encodedSnapshot.length)}`);
  console.log(`Heap delta (approx): ${formatBytes(Math.max(0, heapDelta))}`);
  if (total > 0) {
    console.log(`Per-entry encoded cost: ${formatBytes(Math.round(encodedState.length / total))}`);
    if (heapDelta > 0) {
      console.log(`Per-entry heap cost (approx): ${formatBytes(Math.round(heapDelta / total))}`);
    }
  }

  doc.destroy();
}

// Summary with projections
console.log('\n' + '='.repeat(70));
console.log('\n--- Projections ---');

// Reload folders to get per-entry size for projections
const foldersLogsDir = path.join(sdPath, 'folders/logs');
const foldersSnapshotsDir = path.join(sdPath, 'folders/snapshots');
const projDoc = new Y.Doc();
const projSnapshot = loadSnapshotIfExists(foldersSnapshotsDir);
if (projSnapshot) Y.applyUpdate(projDoc, projSnapshot);
for (const data of readAllLogRecords(foldersLogsDir)) {
  try {
    Y.applyUpdate(projDoc, data);
  } catch {
    /* skip */
  }
}
const projEncoded = Y.encodeStateAsUpdate(projDoc);
const projMap = projDoc.getMap('folders') as Y.Map<Y.Map<unknown>>;
const currentCount = projMap.size;
const perEntryBytes = currentCount > 0 ? projEncoded.length / currentCount : 200; // fallback estimate
projDoc.destroy();

const projections = [1000, 5000, 10000, 50000];
console.log(
  `\nFolder singleton projections (based on ${formatBytes(Math.round(perEntryBytes))}/entry encoded):`
);
console.log(
  `${'Count'.padStart(8)}  ${'Encoded'.padStart(10)}  ${'~Heap (3x)'.padStart(12)}  Notes`
);
for (const count of projections) {
  const encoded = count * perEntryBytes;
  const heap = encoded * 3; // Yjs in-memory is roughly 2-4x encoded size
  const note =
    count <= 1000 ? '' : count <= 10000 ? '' : count <= 50000 ? 'getting chunky' : 'large';
  console.log(
    `${count.toLocaleString().padStart(8)}  ${formatBytes(encoded).padStart(10)}  ${formatBytes(heap).padStart(12)}  ${note}`
  );
}

console.log('\nNote: "~Heap (3x)" is a rough multiplier. Actual depends on mutation history.');
console.log('Yjs keeps operation metadata for every mutation, not just current state.\n');
