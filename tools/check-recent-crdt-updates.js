#!/usr/bin/env node
/**
 * Check recent CRDT updates in a test run to see if parent references are correct
 * Usage: node check-recent-crdt-updates.js <notes-dir>
 */

import fs from 'fs';
import path from 'path';
import * as Y from 'yjs';

if (process.argv.length < 3) {
  console.error('Usage: node check-recent-crdt-updates.js <notes-dir>');
  process.exit(1);
}

const notesDir = process.argv[2];

// Decode LEB128 varint
function decodeVarint(buffer, offset) {
  let value = 0;
  let shift = 0;
  let bytesRead = 0;

  while (true) {
    if (offset + bytesRead >= buffer.length) {
      throw new Error('Incomplete varint');
    }

    const byte = buffer[offset + bytesRead];
    bytesRead++;

    value += (byte & 0x7f) * Math.pow(2, shift);
    shift += 7;

    if ((byte & 0x80) === 0) {
      break;
    }
  }

  return { value, bytesRead };
}

// Decode timestamp (8 bytes big-endian)
function decodeTimestamp(buffer, offset) {
  return Number(buffer.readBigUInt64BE(offset));
}

// Find all .crdtlog files
function findCrdtLogs(dir) {
  const logs = [];

  function scan(currentDir) {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        scan(fullPath);
      } else if (entry.name.endsWith('.crdtlog')) {
        logs.push(fullPath);
      }
    }
  }

  scan(dir);
  return logs;
}

// Read last N records from a CRDT log
function readLastRecords(logPath, count = 20) {
  const buffer = fs.readFileSync(logPath);

  // Skip header (5 bytes: 4 magic + 1 version)
  let offset = 5;
  const records = [];

  while (offset < buffer.length) {
    try {
      // Read length prefix (varint)
      const lengthResult = decodeVarint(buffer, offset);
      const payloadLength = lengthResult.value;
      let pos = offset + lengthResult.bytesRead;

      // Check for termination sentinel
      if (payloadLength === 0) {
        break;
      }

      // Verify we have enough bytes
      if (buffer.length < pos + payloadLength) {
        console.log(`⚠️  Truncated record at offset ${offset}`);
        break;
      }

      // Read timestamp (8 bytes)
      const timestamp = decodeTimestamp(buffer, pos);
      pos += 8;

      // Read sequence (varint)
      const sequenceResult = decodeVarint(buffer, pos);
      const sequence = sequenceResult.value;
      pos += sequenceResult.bytesRead;

      // Read data (remaining bytes in payload)
      const dataLength = payloadLength - 8 - sequenceResult.bytesRead;
      const data = buffer.slice(pos, pos + dataLength);

      records.push({
        offset,
        sequence,
        timestamp,
        data,
      });

      offset = pos + dataLength;
    } catch (err) {
      console.error(`Error reading record at offset ${offset}:`, err.message);
      break;
    }
  }

  // Return last N records
  return records.slice(-count);
}

console.log(`\n🔍 Scanning for CRDT logs in: ${notesDir}\n`);

const logFiles = findCrdtLogs(notesDir);
console.log(`Found ${logFiles.length} CRDT log files\n`);

if (logFiles.length === 0) {
  console.log('No CRDT log files found');
  process.exit(0);
}

let totalIssues = 0;

for (const logPath of logFiles) {
  const relativePath = path.relative(notesDir, logPath);
  console.log(`\n📄 ${relativePath}`);
  console.log('─'.repeat(80));

  const records = readLastRecords(logPath, 20);

  for (const record of records) {
    try {
      const decoded = Y.decodeUpdate(record.data);

      // Check if this record contains text insertions
      let hasTextInsertions = false;
      let hasIssues = false;

      for (let i = 0; i < decoded.structs.length; i++) {
        const struct = decoded.structs[i];

        // Check if this is a text insertion with null parent
        const isTextInsertion = struct.content && struct.content.str;
        const hasNullParent = struct.parent === null;

        if (isTextInsertion) {
          hasTextInsertions = true;
          if (hasNullParent) {
            hasIssues = true;
          }
        }
      }

      // Only print records that have text insertions
      if (hasTextInsertions) {
        console.log(`\nSequence ${record.sequence} (${record.data.length} bytes):`);

        for (let i = 0; i < decoded.structs.length; i++) {
          const struct = decoded.structs[i];
          const isTextInsertion = struct.content && struct.content.str;
          const hasNullParent = struct.parent === null;
          const issue = isTextInsertion && hasNullParent;

          if (issue) {
            console.log(`  ❌ Struct ${i}: parent=NULL, content="${struct.content.str}" ← BUG!`);
            totalIssues++;
          } else if (isTextInsertion) {
            console.log(
              `  ✓ Struct ${i}: parent=${JSON.stringify(struct.parent)}, content="${struct.content.str}"`
            );
          }
        }
      }
    } catch (err) {
      console.log(`  ⚠️  Sequence ${record.sequence}: Failed to decode: ${err.message}`);
    }
  }
}

console.log(`\n${'='.repeat(80)}`);
if (totalIssues > 0) {
  console.log(`❌ Found ${totalIssues} updates with NULL parent (the bug!)`);
} else {
  console.log(`✅ All updates have proper parent references`);
}
console.log(`${'='.repeat(80)}\n`);
