#!/usr/bin/env npx tsx
/**
 * Inspect the specific crdtlog file that removed 3 projects.
 * Decode the Yjs update to understand what operation was applied.
 */
import * as Y from 'yjs';

// Inline binary format parsing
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

async function main() {
  const fs = await import('fs/promises');
  const path = await import('path');
  const sdPath = '/Users/drew/Library/Mobile Documents/com~apple~CloudDocs/notecove-prod-0.3.x';
  const filePath = path.join(
    sdPath,
    'projects',
    'logs',
    'aqqnyk7661b04vc3mgw8qv0ve0.yfrv4pd6mawybcpqe36cnq7rbq.1773152989682.crdtlog'
  );

  const fileData = await fs.readFile(filePath);
  const buf = new Uint8Array(fileData);
  console.log(`File size: ${buf.length} bytes`);

  // Parse header
  const magic = (buf[0]! << 24) | (buf[1]! << 16) | (buf[2]! << 8) | buf[3]!;
  console.log(`Magic: 0x${magic.toString(16)} (${magic === LOG_MAGIC ? 'OK' : 'BAD'})`);
  console.log(`Version: ${buf[4]}`);

  // Parse the single record
  let offset = LOG_HEADER_SIZE;
  const lengthResult = decodeVarint(buf, offset);
  console.log(`Record payload length: ${lengthResult.value}`);
  let pos = offset + lengthResult.bytesRead;

  const timestamp = decodeTimestamp(buf, pos);
  console.log(`Timestamp: ${timestamp} (${new Date(timestamp).toISOString()})`);
  pos += 8;

  const seqResult = decodeVarint(buf, pos);
  console.log(`Sequence: ${seqResult.value}`);
  pos += seqResult.bytesRead;

  const dataLength = lengthResult.value - 8 - seqResult.bytesRead;
  const data = buf.slice(pos, pos + dataLength);
  console.log(`Yjs update data size: ${data.length} bytes`);

  // Now apply this update to a fresh doc and see what it does
  console.log(`\n=== Applying update to fresh doc ===`);
  const freshDoc = new Y.Doc();
  Y.applyUpdate(freshDoc, data);
  const freshProjects = freshDoc.getMap('projects') as Y.Map<Y.Map<unknown>>;
  console.log(`Projects after fresh apply: ${freshProjects.size}`);
  freshProjects.forEach((pm, id) => {
    const md = pm.get('metadata') as Y.Map<unknown> | undefined;
    const name = md ? md.get('name') : '??';
    console.log(`  "${name}" (${id})`);
  });
  freshDoc.destroy();

  // Now apply it to a doc that already has all 11 projects
  console.log(`\n=== Simulating: Load all files BEFORE this one, then apply ===`);
  const logsDir = path.join(sdPath, 'projects', 'logs');
  const allFiles = (await fs.readdir(logsDir)).filter((f) => f.endsWith('.crdtlog')).sort();
  const targetFile = 'aqqnyk7661b04vc3mgw8qv0ve0.yfrv4pd6mawybcpqe36cnq7rbq.1773152989682.crdtlog';

  const preDoc = new Y.Doc();
  for (const filename of allFiles) {
    if (filename === targetFile) continue; // Skip the destructive file
    const fp = path.join(logsDir, filename);
    const fd = await fs.readFile(fp);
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
        rPos += 8; // skip timestamp
        const sr = decodeVarint(fb, rPos);
        rPos += sr.bytesRead;
        const dl = lr.value - 8 - sr.bytesRead;
        const rd = fb.slice(rPos, rPos + dl);
        Y.applyUpdate(preDoc, rd);
        rOffset += lr.bytesRead + lr.value;
      } catch {
        break;
      }
    }
  }

  const preProjects = preDoc.getMap('projects') as Y.Map<Y.Map<unknown>>;
  console.log(`Projects BEFORE destructive update: ${preProjects.size}`);
  preProjects.forEach((pm, id) => {
    const md = pm.get('metadata') as Y.Map<unknown> | undefined;
    const name = md ? md.get('name') : '??';
    console.log(`  "${name}" (${id})`);
  });

  // Now apply the destructive update
  console.log(`\n=== Applying destructive update ===`);
  Y.applyUpdate(preDoc, data);
  console.log(`Projects AFTER destructive update: ${preProjects.size}`);
  preProjects.forEach((pm, id) => {
    const md = pm.get('metadata') as Y.Map<unknown> | undefined;
    const name = md ? md.get('name') : '??';
    console.log(`  "${name}" (${id})`);
  });

  // Check what the update actually contains by using Yjs diff utilities
  console.log(`\n=== Yjs Update Analysis ===`);
  // Decode update meta info
  try {
    const updateDoc = new Y.Doc();
    // Observe changes
    updateDoc.getMap('projects').observeDeep((events) => {
      for (const event of events) {
        console.log(`  Event type: ${event.constructor.name}`);
        if (event instanceof Y.YMapEvent) {
          console.log(`  Map changes:`);
          for (const [key, action] of event.changes.keys) {
            console.log(`    ${action.action}: "${key}"`);
          }
        }
      }
    });
    Y.applyUpdate(updateDoc, data);
    updateDoc.destroy();
  } catch (err) {
    console.log(`  Error analyzing update: ${err}`);
  }

  preDoc.destroy();
}

main().catch(console.error);
