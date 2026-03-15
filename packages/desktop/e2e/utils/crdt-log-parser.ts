/**
 * CRDT Log File Parser
 *
 * Shared utilities for reading and writing CRDT log files in NoteCove's
 * binary format: Magic(NCLG) + Version(0x01) + Records.
 *
 * Used by both ios-simulator.ts and crdt-inspector.ts.
 */

import * as Y from 'yjs';

/**
 * Build a CRDT log file buffer from a Yjs update.
 * Binary format: Magic(NCLG) + Version(0x01) + Record(varint-len + 8-byte timestamp + varint seq + data)
 */
export function buildCRDTLogFile(
  update: Uint8Array,
  timestamp: number,
  sequenceNumber: number
): Buffer {
  const magic = Buffer.from('NCLG');
  const version = Buffer.from([0x01]);

  const timestampBuf = Buffer.alloc(8);
  timestampBuf.writeBigInt64BE(BigInt(timestamp));

  const seqVarint = encodeVarint(sequenceNumber);
  const recordPayload = Buffer.concat([timestampBuf, seqVarint, Buffer.from(update)]);
  const recordLenVarint = encodeVarint(recordPayload.length);

  return Buffer.concat([magic, version, recordLenVarint, recordPayload]);
}

/**
 * Parse a CRDT log file buffer and apply all records to a Y.Doc.
 */
export function applyLogFileToDoc(doc: Y.Doc, data: Buffer): void {
  let offset = 5; // Skip magic (4) + version (1)

  while (offset < data.length) {
    const { value: recordLength, bytesRead: lenBytes } = decodeVarint(data, offset);
    offset += lenBytes;

    if (offset + recordLength > data.length) break;

    // Skip timestamp (8 bytes)
    offset += 8;

    // Skip sequence (varint)
    const { bytesRead: seqBytes } = decodeVarint(data, offset);
    offset += seqBytes;

    // Read update bytes
    const updateLength = recordLength - 8 - seqBytes;
    const updateData = data.subarray(offset, offset + updateLength);
    offset += updateLength;

    try {
      Y.applyUpdate(doc, updateData);
    } catch {
      // Skip invalid updates
    }
  }
}

/**
 * Decode a varint from a buffer at the given offset.
 */
export function decodeVarint(buffer: Buffer, offset: number): { value: number; bytesRead: number } {
  let value = 0;
  let shift = 0;
  let bytesRead = 0;

  while (offset + bytesRead < buffer.length) {
    const byte = buffer[offset + bytesRead]!;
    bytesRead++;
    value |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) break;
    shift += 7;
  }

  return { value, bytesRead };
}

/**
 * Encode a number as a varint.
 */
export function encodeVarint(value: number): Buffer {
  const bytes: number[] = [];
  while (value > 0x7f) {
    bytes.push((value & 0x7f) | 0x80);
    value >>>= 7;
  }
  bytes.push(value);
  return Buffer.from(bytes);
}
