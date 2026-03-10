#!/usr/bin/env npx tsx
/**
 * Load project crdtlog files one at a time using the proper binary format,
 * tracking which project IDs appear/disappear after each file.
 */
import * as Y from 'yjs';
// Inline the binary format constants and functions since shared package doesn't export subpaths
const LOG_MAGIC = 0x4e434c47; // "NCLG"
const LOG_VERSION = 1;
const LOG_HEADER_SIZE = 5;

function decodeVarint(buffer: Uint8Array, offset: number): { value: number; bytesRead: number } {
  let value = 0;
  let shift = 0;
  let bytesRead = 0;
  for (;;) {
    if (offset + bytesRead >= buffer.length) throw new Error('Incomplete varint');
    const byte = buffer[offset + bytesRead]!;
    bytesRead++;
    value += (byte & 0x7f) * Math.pow(2, shift);
    shift += 7;
    if ((byte & 0x80) === 0) break;
    if (shift > 56) throw new Error('Varint too large');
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

function readLogHeader(buffer: Uint8Array): { valid: boolean; version: number; error?: string } {
  if (buffer.length < LOG_HEADER_SIZE)
    return { valid: false, version: 0, error: 'Truncated header' };
  const magic = (buffer[0]! << 24) | (buffer[1]! << 16) | (buffer[2]! << 8) | buffer[3]!;
  if (magic !== LOG_MAGIC)
    return { valid: false, version: 0, error: `Bad magic: 0x${magic.toString(16)}` };
  const version = buffer[4]!;
  if (version !== LOG_VERSION) return { valid: false, version, error: `Bad version: ${version}` };
  return { valid: true, version };
}

function readLogRecord(
  buffer: Uint8Array,
  offset: number
): {
  timestamp: number;
  sequence: number;
  data: Uint8Array;
  bytesRead: number;
  terminated: boolean;
} {
  const lengthResult = decodeVarint(buffer, offset);
  const payloadLength = lengthResult.value;
  let pos = offset + lengthResult.bytesRead;
  if (payloadLength === 0)
    return {
      timestamp: 0,
      sequence: 0,
      data: new Uint8Array(0),
      bytesRead: lengthResult.bytesRead,
      terminated: true,
    };
  if (buffer.length < pos + payloadLength)
    throw new Error(
      `Truncated record: expected ${payloadLength} bytes, have ${buffer.length - pos}`
    );
  const timestamp = decodeTimestamp(buffer, pos);
  pos += 8;
  const sequenceResult = decodeVarint(buffer, pos);
  pos += sequenceResult.bytesRead;
  const dataLength = payloadLength - 8 - sequenceResult.bytesRead;
  const data = buffer.slice(pos, pos + dataLength);
  return {
    timestamp,
    sequence: sequenceResult.value,
    data,
    bytesRead: lengthResult.bytesRead + payloadLength,
    terminated: false,
  };
}

async function main() {
  const sdPath =
    process.argv[2] ??
    '/Users/drew/Library/Mobile Documents/com~apple~CloudDocs/notecove-prod-0.3.x';
  const fs = await import('fs/promises');
  const path = await import('path');

  const logsDir = path.join(sdPath, 'projects', 'logs');
  const allFiles = (await fs.readdir(logsDir)).filter((f) => f.endsWith('.crdtlog')).sort();
  console.log(`Total log files: ${allFiles.length}`);

  const orphanProjectIds = new Set([
    '2wcqrhkt7p8kn6t9b08cq5gbnz',
    '0tzajkg68g1v2srf4zsz848rb4',
    'x9f149zfd5n93j857rs3vafm1z',
  ]);

  const doc = new Y.Doc();
  const projectsMap = doc.getMap('projects') as Y.Map<Y.Map<unknown>>;

  for (const filename of allFiles) {
    const filePath = path.join(logsDir, filename);
    const prevIds = new Set<string>();
    projectsMap.forEach((_v, k) => prevIds.add(k));

    let recordCount = 0;
    let errors: string[] = [];

    try {
      const fileData = await fs.readFile(filePath);
      const buf = new Uint8Array(fileData);

      // Validate header
      const header = readLogHeader(buf);
      if (!header.valid) {
        errors.push(`Invalid header: ${header.error}`);
      } else {
        // Parse records
        let offset = LOG_HEADER_SIZE;
        while (offset < buf.length) {
          try {
            const record = readLogRecord(buf, offset);
            if (record.terminated) break;

            Y.applyUpdate(doc, record.data);
            recordCount++;
            offset += record.bytesRead;
          } catch (err: any) {
            errors.push(`Record parse error at offset ${offset}: ${err.message}`);
            break; // Stop reading this file
          }
        }
      }
    } catch (err: any) {
      errors.push(`File read error: ${err.message}`);
    }

    const newIds = new Set<string>();
    projectsMap.forEach((_v, k) => newIds.add(k));

    const added = [...newIds].filter((id) => !prevIds.has(id));
    const removed = [...prevIds].filter((id) => !newIds.has(id));

    // Always print file info with record count
    let status = `${recordCount} records, ${newIds.size} total projects`;

    if (errors.length > 0) {
      status += ` ERRORS: ${errors.join('; ')}`;
    }

    if (added.length > 0) {
      for (const id of added) {
        const pm = projectsMap.get(id);
        const md = pm?.get('metadata') as Y.Map<unknown> | undefined;
        const name = md ? md.get('name') : '??';
        const isOrphan = orphanProjectIds.has(id) ? ' *** ORPHAN ***' : '';
        status += `\n    + "${name}" (${id})${isOrphan}`;
      }
    }
    if (removed.length > 0) {
      for (const id of removed) {
        const isOrphan = orphanProjectIds.has(id) ? ' *** ORPHAN ***' : '';
        status += `\n    - REMOVED ${id}${isOrphan}`;
      }
    }

    console.log(`  ${filename}: ${status}`);
  }

  // Final summary
  console.log(`\n=== Final State ===`);
  console.log(`Total projects: ${projectsMap.size}`);
  projectsMap.forEach((pm, projectId) => {
    const md = pm.get('metadata') as Y.Map<unknown> | undefined;
    const name = md ? md.get('name') : '??';
    const deleted = md ? md.get('deleted') : false;
    const purged = md ? md.get('purged') : false;
    const slug = md ? md.get('slugPrefix') : '??';
    const isOrphan = orphanProjectIds.has(projectId) ? ' *** MISSING ***' : '';
    console.log(
      `  "${name}" (${projectId}, slug: ${slug}) deleted=${deleted} purged=${purged}${isOrphan}`
    );
  });

  for (const id of orphanProjectIds) {
    if (!projectsMap.has(id)) {
      console.log(`  NOT FOUND: ${id}`);
    }
  }

  doc.destroy();
}

main().catch(console.error);
