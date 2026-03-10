#!/usr/bin/env npx tsx
import * as fs from 'fs';
import * as path from 'path';
import * as Y from 'yjs';
import { LogReader } from '../src/storage/log-reader';
import type { FileSystemAdapter } from '../src/storage/types';

const fsAdapter: FileSystemAdapter = {
  readFile: async (p: string) => new Uint8Array(fs.readFileSync(p)),
  writeFile: async () => {},
  deleteFile: async () => {},
  exists: async (p: string) => fs.existsSync(p),
  mkdir: async () => {},
  listFiles: async (p: string) => fs.readdirSync(p),
  stat: async (p: string) => {
    const s = fs.statSync(p);
    return { size: s.size, mtime: s.mtime.getTime() };
  },
  joinPath: (...parts: string[]) => path.join(...parts),
  rename: async () => {},
};

async function main() {
  const sdPath = process.argv[2]!;
  const logsDir = path.join(sdPath, 'folders', 'logs');

  const logFiles = await LogReader.listLogFiles(logsDir, fsAdapter);
  const doc = new Y.Doc();
  for (const logFile of logFiles) {
    for await (const record of LogReader.readRecords(logFile.path, fsAdapter)) {
      Y.applyUpdate(doc, record.data);
    }
  }

  const foldersMap = doc.getMap('folders') as Y.Map<Y.Map<unknown>>;
  const sdIds = new Set<string>();
  foldersMap.forEach((fm) => {
    sdIds.add(fm.get('sdId') as string);
  });
  console.log('Unique sdId values in folder CRDT:', [...sdIds]);
  console.log('Total folders:', foldersMap.size);
  console.log('Doc guid:', doc.guid);

  // Check FolderTreeDoc guid generation
  console.log('\nExpected FolderTreeDoc guid for each sdId:');
  for (const id of sdIds) {
    console.log(`  folder-tree:${id}`);
  }

  doc.destroy();
}

main().catch(console.error);
