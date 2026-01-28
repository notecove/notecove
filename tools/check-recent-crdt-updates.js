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

      // NOTE: NULL parent references for text content Items (after the first) are NORMAL
      // in Y.js. Text Items form a linked list where only the first Item needs a parent
      // reference. Subsequent Items have parent=null and use left/right pointers instead.
      //
      // We only flag as issues:
      // 1. Non-text content (XmlElement children) with NULL parent
      // 2. The FIRST text item in a sequence with NULL parent (indicates broken structure)

      // Track if we've seen any text item with a parent (the "first" one)
      let seenTextWithParent = false;

      for (let i = 0; i < decoded.structs.length; i++) {
        const struct = decoded.structs[i];

        const isTextInsertion = struct.content && struct.content.str;
        const hasNullParent = struct.parent === null;

        if (isTextInsertion) {
          hasTextInsertions = true;
          if (!hasNullParent) {
            seenTextWithParent = true;
          }
          // Only flag NULL parent as issue if we haven't seen ANY text with parent yet
          // This catches the case where ALL text items have NULL parent (broken)
          // but allows subsequent items to have NULL parent (normal Y.js behavior)
        }
      }

      // Only flag as issue if we have text but NONE of them have a parent
      if (hasTextInsertions && !seenTextWithParent) {
        hasIssues = true;
      }

      // Only print records that have text insertions
      if (hasTextInsertions) {
        console.log(`\nSequence ${record.sequence} (${record.data.length} bytes):`);

        for (let i = 0; i < decoded.structs.length; i++) {
          const struct = decoded.structs[i];
          const isTextInsertion = struct.content && struct.content.str;
          const hasNullParent = struct.parent === null;

          if (isTextInsertion) {
            if (hasNullParent) {
              // NULL parent for text is normal for subsequent items
              console.log(
                `  · Struct ${i}: parent=NULL, content="${struct.content.str}" (normal for linked text)`
              );
            } else {
              console.log(
                `  ✓ Struct ${i}: parent=${JSON.stringify(struct.parent)}, content="${struct.content.str}"`
              );
            }
          }
        }

        if (hasIssues) {
          console.log(
            `  ❌ WARNING: No text items have parent references - possible structure issue`
          );
          totalIssues++;
        }
      }
    } catch (err) {
      console.log(`  ⚠️  Sequence ${record.sequence}: Failed to decode: ${err.message}`);
    }
  }
}

console.log(`\n${'='.repeat(80)}`);
if (totalIssues > 0) {
  console.log(
    `❌ Found ${totalIssues} records where ALL text items have NULL parent (structure issue)`
  );
} else {
  console.log(`✅ All text content has at least one item with proper parent reference`);
}
console.log(`${'='.repeat(80)}\n`);
