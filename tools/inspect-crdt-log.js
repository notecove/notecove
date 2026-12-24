#!/usr/bin/env node
/**
 * Inspect a .crdtlog file and show all records
 * Usage: node inspect-crdt-log.js path/to/file.crdtlog [startSeq] [endSeq]
 */

import fs from 'fs';
import * as Y from 'yjs';

if (process.argv.length < 3) {
  console.error('Usage: node inspect-crdt-log.js <crdtlog-file> [startSeq] [endSeq]');
  process.exit(1);
}

const filename = process.argv[2];
const startSeq = process.argv[3] ? parseInt(process.argv[3]) : null;
const endSeq = process.argv[4] ? parseInt(process.argv[4]) : null;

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

// Read the entire crdtlog file
const buffer = fs.readFileSync(filename);

// Skip header (5 bytes: 4 magic + 1 version)
let offset = 5;
let recordNum = 0;

console.log(`\n📄 Inspecting: ${filename}\n`);

while (offset < buffer.length) {
  recordNum++;

  // Read length prefix (varint)
  const lengthResult = decodeVarint(buffer, offset);
  const payloadLength = lengthResult.value;
  let pos = offset + lengthResult.bytesRead;

  // Check for termination sentinel
  if (payloadLength === 0) {
    console.log('\n🛑 Termination sentinel found');
    break;
  }

  // Verify we have enough bytes
  if (buffer.length < pos + payloadLength) {
    console.log(
      `⚠️  Truncated record at offset ${offset}: expected ${payloadLength} bytes, have ${buffer.length - pos}`
    );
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

  // Skip if outside requested range
  if (startSeq !== null && sequence < startSeq) {
    offset = pos + dataLength;
    continue;
  }
  if (endSeq !== null && sequence > endSeq) {
    break;
  }

  console.log(`\n━━━ Record #${recordNum} (seq=${sequence}, ${dataLength} bytes) ━━━`);
  console.log(`Offset: ${offset}, Timestamp: ${new Date(timestamp).toISOString()}`);

  try {
    console.log('\n🧩 Update contents:');
    Y.logUpdate(data);

    // Try to decode and show structure
    const decoded = Y.decodeUpdate(data);
    console.log('\n📦 Decoded structure:');
    console.log(JSON.stringify(decoded, null, 2));
  } catch (err) {
    console.error('❌ Failed to decode update:', err.message);
  }

  offset = pos + dataLength;
}

console.log(`\n✅ Processed ${recordNum} records`);
