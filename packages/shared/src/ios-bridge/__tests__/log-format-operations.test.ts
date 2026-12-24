/**
 * Tests for iOS Bridge Log Format Operations
 *
 * Verifies that createLogFileFromUpdate and createLogRecordFromUpdate
 * produce binary data compliant with the CRDT log format specification
 * (ADR/storage/format-design.md) and readable by desktop's parseLogFile/readLogRecord.
 */

import * as Y from 'yjs';
import { createLogFileFromUpdate, createLogRecordFromUpdate } from '../log-format-operations.js';
import { parseLogFile, readLogRecord, LOG_HEADER_SIZE } from '../../storage/binary-format.js';

// Helper: encode Uint8Array to base64 (matching ios-bridge utils.ts)
function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binaryString = '';
  for (let i = 0; i < bytes.length; i++) {
    binaryString += String.fromCharCode(bytes[i]!);
  }
  return btoa(binaryString);
}

// Helper: decode base64 to Uint8Array
function base64ToUint8Array(base64: string): Uint8Array {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

describe('Log Format Operations', () => {
  // Create a simple Yjs update for testing
  function createTestUpdate(): { update: Uint8Array; updateBase64: string } {
    const doc = new Y.Doc();
    const map = doc.getMap('metadata');
    map.set('title', 'Test Note');
    map.set('id', 'test-note-id');
    const update = Y.encodeStateAsUpdate(doc);
    return { update, updateBase64: uint8ArrayToBase64(update) };
  }

  describe('createLogFileFromUpdate', () => {
    it('should create a valid log file parseable by parseLogFile', () => {
      const { updateBase64, update } = createTestUpdate();
      const timestamp = 1700000000000;
      const sequence = 1;

      const resultBase64 = createLogFileFromUpdate(updateBase64, timestamp, sequence);
      expect(resultBase64).not.toBe('');

      // Parse with desktop's parseLogFile
      const fileData = base64ToUint8Array(resultBase64);
      const parsed = parseLogFile(fileData);

      expect(parsed.version).toBe(1);
      expect(parsed.terminated).toBe(false);
      expect(parsed.records).toHaveLength(1);
      expect(parsed.records[0]!.timestamp).toBe(timestamp);
      expect(parsed.records[0]!.sequence).toBe(sequence);
      // The update data should match
      expect(Buffer.from(parsed.records[0]!.data).toString('base64')).toBe(
        Buffer.from(update).toString('base64')
      );
    });

    it('should produce a file starting with NCLG magic bytes', () => {
      const { updateBase64 } = createTestUpdate();
      const resultBase64 = createLogFileFromUpdate(updateBase64, Date.now(), 1);
      const fileData = base64ToUint8Array(resultBase64);

      // Check NCLG magic: 0x4E 0x43 0x4C 0x47
      expect(fileData[0]).toBe(0x4e); // N
      expect(fileData[1]).toBe(0x43); // C
      expect(fileData[2]).toBe(0x4c); // L
      expect(fileData[3]).toBe(0x47); // G
      expect(fileData[4]).toBe(0x01); // Version 1
    });

    it('should handle large sequence numbers (varint encoding)', () => {
      const { updateBase64 } = createTestUpdate();
      const timestamp = 1700000000000;
      const sequence = 100000; // Large enough to require multiple varint bytes

      const resultBase64 = createLogFileFromUpdate(updateBase64, timestamp, sequence);
      const fileData = base64ToUint8Array(resultBase64);
      const parsed = parseLogFile(fileData);

      expect(parsed.records).toHaveLength(1);
      expect(parsed.records[0]!.sequence).toBe(sequence);
    });

    it('should handle sequence 0', () => {
      const { updateBase64 } = createTestUpdate();
      const resultBase64 = createLogFileFromUpdate(updateBase64, Date.now(), 0);
      const fileData = base64ToUint8Array(resultBase64);
      const parsed = parseLogFile(fileData);

      expect(parsed.records).toHaveLength(1);
      expect(parsed.records[0]!.sequence).toBe(0);
    });
  });

  describe('createLogRecordFromUpdate', () => {
    it('should create a valid record parseable by readLogRecord', () => {
      const { updateBase64, update } = createTestUpdate();
      const timestamp = 1700000000000;
      const sequence = 5;

      const resultBase64 = createLogRecordFromUpdate(updateBase64, timestamp, sequence);
      expect(resultBase64).not.toBe('');

      // Parse with desktop's readLogRecord
      const recordData = base64ToUint8Array(resultBase64);
      const parsed = readLogRecord(recordData, 0);

      expect(parsed.terminated).toBe(false);
      expect(parsed.timestamp).toBe(timestamp);
      expect(parsed.sequence).toBe(sequence);
      expect(Buffer.from(parsed.data).toString('base64')).toBe(
        Buffer.from(update).toString('base64')
      );
    });

    it('should NOT include the NCLG header', () => {
      const { updateBase64 } = createTestUpdate();
      const resultBase64 = createLogRecordFromUpdate(updateBase64, Date.now(), 1);
      const recordData = base64ToUint8Array(resultBase64);

      // First bytes should NOT be NCLG magic
      // A record starts with a varint length, which for typical payloads will be > 0x47
      // Just verify it's not the NCLG pattern
      const hasNCLG =
        recordData[0] === 0x4e &&
        recordData[1] === 0x43 &&
        recordData[2] === 0x4c &&
        recordData[3] === 0x47;
      expect(hasNCLG).toBe(false);
    });

    it('should produce a record appendable to a log file', () => {
      const { updateBase64: update1Base64 } = createTestUpdate();
      const { updateBase64: update2Base64 } = createTestUpdate();

      // Create initial log file with one record
      const fileBase64 = createLogFileFromUpdate(update1Base64, 1700000000000, 1);
      const fileData = base64ToUint8Array(fileBase64);

      // Create a second record
      const recordBase64 = createLogRecordFromUpdate(update2Base64, 1700000001000, 2);
      const recordData = base64ToUint8Array(recordBase64);

      // Concatenate file + record (simulating append)
      const combined = new Uint8Array(fileData.length + recordData.length);
      combined.set(fileData, 0);
      combined.set(recordData, fileData.length);

      // Parse the combined file
      const parsed = parseLogFile(combined);
      expect(parsed.records).toHaveLength(2);
      expect(parsed.records[0]!.timestamp).toBe(1700000000000);
      expect(parsed.records[0]!.sequence).toBe(1);
      expect(parsed.records[1]!.timestamp).toBe(1700000001000);
      expect(parsed.records[1]!.sequence).toBe(2);
    });

    it('should handle large timestamps correctly', () => {
      const { updateBase64 } = createTestUpdate();
      // A timestamp from 2030
      const futureTimestamp = 1893456000000;

      const resultBase64 = createLogRecordFromUpdate(updateBase64, futureTimestamp, 1);
      const recordData = base64ToUint8Array(resultBase64);
      const parsed = readLogRecord(recordData, 0);

      expect(parsed.timestamp).toBe(futureTimestamp);
    });
  });

  describe('multi-client incremental updates', () => {
    // The previous full-state snapshot guard rejected any update with state from
    // more than one Yjs client. That guard fired on legitimate multi-client
    // INCREMENTAL updates produced when sync brought in updates from multiple
    // peers between the auto-save baseline (originalStateVector) and the next
    // save. The fix: log-write functions accept any update; the original
    // concern (null originalStateVector → full-state snapshot) is enforced at
    // the performAutoSave call site.

    it('should accept a multi-client incremental update from a polluted ydoc', () => {
      // Simulate the iOS scenario: ydoc has state from multiple peers, the
      // auto-save baseline (originalStateVector) was captured before some
      // peers' updates arrived, and the next save's diff therefore covers
      // multiple clients.
      const doc1 = new Y.Doc();
      doc1.getMap('metadata').set('title', 'From client 1');
      const doc2 = new Y.Doc();
      doc2.getMap('metadata').set('title', 'From client 2');

      const merged = new Y.Doc();
      // Capture baseline BEFORE applying peers' state — simulates load-time SV
      // from before sync brought in foreign updates.
      const baselineSV = Y.encodeStateVector(merged);

      Y.applyUpdate(merged, Y.encodeStateAsUpdate(doc1));
      Y.applyUpdate(merged, Y.encodeStateAsUpdate(doc2));
      // Local edit on the merged doc
      merged.getMap('local').set('value', 'local edit');

      // Diff covers all three clients (doc1's, doc2's, merged's local).
      const update = Y.encodeStateAsUpdate(merged, baselineSV);
      const updateBase64 = uint8ArrayToBase64(update);

      // Both functions should accept this without throwing.
      expect(() => createLogFileFromUpdate(updateBase64, Date.now(), 1)).not.toThrow();
      expect(() => createLogRecordFromUpdate(updateBase64, Date.now(), 1)).not.toThrow();

      const fileResult = createLogFileFromUpdate(updateBase64, Date.now(), 1);
      expect(fileResult).not.toBe('');
      const recordResult = createLogRecordFromUpdate(updateBase64, Date.now(), 1);
      expect(recordResult).not.toBe('');
    });

    it('should accept a single-client incremental update', () => {
      const { updateBase64 } = createTestUpdate();
      const fileResult = createLogFileFromUpdate(updateBase64, Date.now(), 1);
      expect(fileResult).not.toBe('');
      const recordResult = createLogRecordFromUpdate(updateBase64, Date.now(), 1);
      expect(recordResult).not.toBe('');
    });

    it('should accept a full-state encoding (now permitted)', () => {
      // Full-state encodings are now accepted at the bridge layer. The original
      // safeguard moved to the call site (performAutoSave only invokes these
      // when originalStateVector is set, ensuring the produced update is
      // incremental in practice).
      const doc1 = new Y.Doc();
      doc1.getMap('metadata').set('title', 'From client 1');
      const doc2 = new Y.Doc();
      doc2.getMap('metadata').set('title', 'From client 2');
      const merged = new Y.Doc();
      Y.applyUpdate(merged, Y.encodeStateAsUpdate(doc1));
      Y.applyUpdate(merged, Y.encodeStateAsUpdate(doc2));
      const fullSnapshot = Y.encodeStateAsUpdate(merged);
      const snapshotBase64 = uint8ArrayToBase64(fullSnapshot);

      expect(() => createLogFileFromUpdate(snapshotBase64, Date.now(), 1)).not.toThrow();
      expect(() => createLogRecordFromUpdate(snapshotBase64, Date.now(), 1)).not.toThrow();
    });
  });

  describe('cross-platform round-trip', () => {
    it('should produce Yjs-compatible update data', () => {
      // Create a note doc, encode as update, put through bridge, parse back
      const sourceDoc = new Y.Doc();
      const metadata = sourceDoc.getMap('metadata');
      metadata.set('title', 'Hello World');
      metadata.set('id', 'note-123');
      metadata.set('created', 1700000000000);

      const update = Y.encodeStateAsUpdate(sourceDoc);
      const updateBase64 = uint8ArrayToBase64(update);

      // Create log file through bridge
      const logFileBase64 = createLogFileFromUpdate(updateBase64, Date.now(), 1);
      const logFileData = base64ToUint8Array(logFileBase64);

      // Parse through desktop
      const parsed = parseLogFile(logFileData);
      expect(parsed.records).toHaveLength(1);

      // Apply the update data to a new doc
      const targetDoc = new Y.Doc();
      Y.applyUpdate(targetDoc, parsed.records[0]!.data);

      // Verify the content matches
      const targetMetadata = targetDoc.getMap('metadata');
      expect(targetMetadata.get('title')).toBe('Hello World');
      expect(targetMetadata.get('id')).toBe('note-123');
      expect(targetMetadata.get('created')).toBe(1700000000000);
    });
  });
});
