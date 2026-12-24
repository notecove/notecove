#!/usr/bin/env npx tsx
/**
 * Compare project states with and without the destructive log file
 * to see what legitimate changes it contains.
 */
import * as Y from 'yjs';

const LOG_HEADER_SIZE = 5;
const LOG_MAGIC = 0x4e434c47;

function decodeVarint(buffer: Uint8Array, offset: number): { value: number; bytesRead: number } {
  let value = 0,
    shift = 0,
    bytesRead = 0;
  for (;;) {
    if (offset + bytesRead >= buffer.length) throw new Error('Incomplete varint');
    const byte = buffer[offset + bytesRead]!;
    bytesRead++;
    value += (byte & 0x7f) * Math.pow(2, shift);
    shift += 7;
    if ((byte & 0x80) === 0) break;
  }
  return { value, bytesRead };
}

function decodeTimestamp(buffer: Uint8Array, offset: number): number {
  const high =
    (buffer[offset]! << 24) |
    (buffer[offset + 1]! << 16) |
    (buffer[offset + 2]! << 8) |
    buffer[offset + 3]!;
  const low =
    (buffer[offset + 4]! << 24) |
    (buffer[offset + 5]! << 16) |
    (buffer[offset + 6]! << 8) |
    buffer[offset + 7]!;
  return (high >>> 0) * 0x100000000 + (low >>> 0);
}

function loadAllFiles(
  allFiles: string[],
  logsDir: string,
  excludeFile: string | null,
  fsModule: any,
  pathModule: any
): Promise<Y.Doc> {
  return (async () => {
    const doc = new Y.Doc();
    for (const filename of allFiles) {
      if (filename === excludeFile) continue;
      const fp = pathModule.join(logsDir, filename);
      const fd = await fsModule.readFile(fp);
      const fb = new Uint8Array(fd);
      if (fb.length < LOG_HEADER_SIZE) continue;
      const m = (fb[0]! << 24) | (fb[1]! << 16) | (fb[2]! << 8) | fb[3]!;
      if (m !== LOG_MAGIC) continue;
      let rOffset = LOG_HEADER_SIZE;
      while (rOffset < fb.length) {
        try {
          const lr = decodeVarint(fb, rOffset);
          if (lr.value === 0) break;
          let rPos = rOffset + lr.bytesRead;
          if (fb.length < rPos + lr.value) break;
          rPos += 8;
          const sr = decodeVarint(fb, rPos);
          rPos += sr.bytesRead;
          const dl = lr.value - 8 - sr.bytesRead;
          const rd = fb.slice(rPos, rPos + dl);
          Y.applyUpdate(doc, rd);
          rOffset += lr.bytesRead + lr.value;
        } catch {
          break;
        }
      }
    }
    return doc;
  })();
}

function dumpProjectDetails(doc: Y.Doc): Map<string, any> {
  const projectsMap = doc.getMap('projects') as Y.Map<Y.Map<unknown>>;
  const result = new Map<string, any>();
  projectsMap.forEach((pm, id) => {
    const md = pm.get('metadata') as Y.Map<unknown> | undefined;
    if (!md) {
      result.set(id, { name: '??', metadata: {} });
      return;
    }
    const entry: any = { metadata: {} };
    md.forEach((v, k) => {
      entry.metadata[k] = v;
    });
    entry.name = entry.metadata.name ?? '??';

    // States
    const statesArray = pm.get('states') as Y.Array<Y.Map<unknown>> | undefined;
    if (statesArray) {
      entry.stateCount = statesArray.length;
    }

    // Types
    const typesArray = pm.get('types') as Y.Array<Y.Map<unknown>> | undefined;
    if (typesArray) {
      entry.typeCount = typesArray.length;
    }

    // Boards
    const boardsArray = pm.get('boards') as Y.Array<Y.Map<unknown>> | undefined;
    if (boardsArray) {
      entry.boardCount = boardsArray.length;
      entry.boards = [];
      for (let i = 0; i < boardsArray.length; i++) {
        const bm = boardsArray.get(i);
        const board: any = {};
        bm.forEach((v, k) => {
          if (k === 'columns') {
            const cols = v as Y.Array<Y.Map<unknown>>;
            board.columnCount = cols.length;
          } else {
            board[k] = v;
          }
        });
        entry.boards.push(board);
      }
    }

    result.set(id, entry);
  });
  return result;
}

async function main() {
  const fs = await import('fs/promises');
  const path = await import('path');
  const sdPath = '/Users/drew/Library/Mobile Documents/com~apple~CloudDocs/notecove-prod-0.3.x';
  const logsDir = path.join(sdPath, 'projects', 'logs');
  const targetFile = 'aqqnyk7661b04vc3mgw8qv0ve0.yfrv4pd6mawybcpqe36cnq7rbq.1773152989682.crdtlog';

  const allFiles = (await fs.readdir(logsDir)).filter((f) => f.endsWith('.crdtlog')).sort();

  // Load WITHOUT the destructive file
  const docWithout = await loadAllFiles(allFiles, logsDir, targetFile, fs, path);
  const withoutDetails = dumpProjectDetails(docWithout);

  // Load WITH all files
  const docWith = await loadAllFiles(allFiles, logsDir, null, fs, path);
  const withDetails = dumpProjectDetails(docWith);

  console.log('=== Projects present WITHOUT destructive file (11 projects) ===');
  for (const [id, detail] of withoutDetails) {
    console.log(`\n  "${detail.name}" (${id})`);
    console.log(`    deleted=${detail.metadata.deleted}, purged=${detail.metadata.purged}`);
    console.log(`    slug=${detail.metadata.slugPrefix}`);
    console.log(
      `    states=${detail.stateCount}, types=${detail.typeCount}, boards=${detail.boardCount}`
    );
    if (detail.boards?.length > 0) {
      for (const b of detail.boards) {
        console.log(`      board: "${b.name}" (${b.boardType}, ${b.columnCount} columns)`);
      }
    }
    console.log(`    modified=${new Date(detail.metadata.modified).toISOString()}`);
  }

  console.log('\n\n=== Differences in projects that exist in BOTH ===');
  for (const [id, withoutDetail] of withoutDetails) {
    const withDetail = withDetails.get(id);
    if (!withDetail) {
      console.log(
        `\n  "${withoutDetail.name}" (${id}) — ONLY in without-file version (would be RESTORED)`
      );
      continue;
    }

    // Compare metadata
    const diffs: string[] = [];
    for (const key of Object.keys(withoutDetail.metadata)) {
      const v1 = withoutDetail.metadata[key];
      const v2 = withDetail.metadata[key];
      if (JSON.stringify(v1) !== JSON.stringify(v2)) {
        diffs.push(`${key}: ${JSON.stringify(v1)} -> ${JSON.stringify(v2)}`);
      }
    }
    // Check for keys only in withDetail
    for (const key of Object.keys(withDetail.metadata)) {
      if (!(key in withoutDetail.metadata)) {
        diffs.push(`${key}: <missing> -> ${JSON.stringify(withDetail.metadata[key])}`);
      }
    }

    if (withoutDetail.stateCount !== withDetail.stateCount) {
      diffs.push(`stateCount: ${withoutDetail.stateCount} -> ${withDetail.stateCount}`);
    }
    if (withoutDetail.typeCount !== withDetail.typeCount) {
      diffs.push(`typeCount: ${withoutDetail.typeCount} -> ${withDetail.typeCount}`);
    }
    if (withoutDetail.boardCount !== withDetail.boardCount) {
      diffs.push(`boardCount: ${withoutDetail.boardCount} -> ${withDetail.boardCount}`);
    }

    if (diffs.length > 0) {
      console.log(`\n  "${withoutDetail.name}" (${id}) — DIFFERENCES:`);
      for (const d of diffs) {
        console.log(`    ${d}`);
      }
    }
  }

  docWithout.destroy();
  docWith.destroy();
}

main().catch(console.error);
