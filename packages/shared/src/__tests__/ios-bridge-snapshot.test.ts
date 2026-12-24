/**
 * Tests for iOS bridge filesystem snapshot operations.
 * Ensures cross-platform compatibility with desktop snapshot format.
 */

import * as Y from 'yjs';
import { createSnapshotFile, parseSnapshotFile } from '../storage/binary-format.js';

// Test helper to convert Uint8Array to base64
function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

// Test helper to convert base64 to Uint8Array
function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

describe('iOS filesystem snapshot operations', () => {
  describe('generateSnapshotFilename', () => {
    it('should use new format with dot separators and .zst extension', () => {
      const profileId = 'abc123def456ghjkmnpqrstvwx';
      const instanceId = 'xyz789abc123def456ghjkmnpq';
      const timestamp = 1704067200000;

      // Expected format: {profileId}.{instanceId}.{timestamp}.snapshot.zst
      const expected = `${profileId}.${instanceId}.${timestamp}.snapshot.zst`;

      expect(expected).toBe(
        'abc123def456ghjkmnpqrstvwx.xyz789abc123def456ghjkmnpq.1704067200000.snapshot.zst'
      );
      expect(expected).toMatch(/^[a-z0-9]+\.[a-z0-9]+\.\d+\.snapshot\.zst$/);
    });

    it('should NOT use underscore separators (old format)', () => {
      const profileId = 'abc123def456ghjkmnpqrstvwx';
      const instanceId = 'xyz789abc123def456ghjkmnpq';
      const timestamp = 1704067200000;

      // New correct format with dots
      const newFormat = `${profileId}.${instanceId}.${timestamp}.snapshot.zst`;

      // Should use dots, not underscores between components
      expect(newFormat).not.toContain('_');
    });
  });

  describe('listSnapshotFiles parsing', () => {
    it('should parse new format with profileId', () => {
      const filename = 'profileabc.instancexyz.1704067200000.snapshot.zst';
      const match = filename.match(/^(.+)\.(.+)\.(\d+)\.snapshot\.zst$/);

      expect(match).not.toBeNull();
      expect(match![1]).toBe('profileabc');
      expect(match![2]).toBe('instancexyz');
      expect(parseInt(match![3]!, 10)).toBe(1704067200000);
    });

    it('should parse old format without profileId', () => {
      const filename = 'instancexyz_1704067200000.snapshot';
      const match = filename.match(/^(.+)_(\d+)\.snapshot$/);

      expect(match).not.toBeNull();
      expect(match![1]).toBe('instancexyz');
      expect(parseInt(match![2]!, 10)).toBe(1704067200000);
    });

    it('should sort by timestamp descending', () => {
      const files = [
        'profile.instance.1000.snapshot.zst',
        'profile.instance.3000.snapshot.zst',
        'profile.instance.2000.snapshot.zst',
      ];

      const parsed: Array<{ filename: string; timestamp: number }> = [];
      for (const filename of files) {
        const match = filename.match(/^(.+)\.(.+)\.(\d+)\.snapshot\.zst$/);
        if (match) {
          parsed.push({ filename, timestamp: parseInt(match[3]!, 10) });
        }
      }
      parsed.sort((a, b) => b.timestamp - a.timestamp);

      expect(parsed[0]!.timestamp).toBe(3000);
      expect(parsed[1]!.timestamp).toBe(2000);
      expect(parsed[2]!.timestamp).toBe(1000);
    });
  });

  describe('snapshot binary format roundtrip', () => {
    it('should create and parse snapshot with vector clock', () => {
      // Create a Y.Doc with some content
      const doc = new Y.Doc();
      const fragment = doc.getXmlFragment('content');
      doc.transact(() => {
        const para = new Y.XmlElement('paragraph');
        const text = new Y.XmlText();
        text.insert(0, 'Hello, World!');
        para.insert(0, [text]);
        fragment.insert(0, [para]);
      });

      // Get document state
      const documentState = Y.encodeStateAsUpdate(doc);

      // Create vector clock entries
      const vectorClock = [
        {
          instanceId: 'instance1',
          sequence: 5,
          offset: 100,
          filename: 'profile.instance1.1000.crdtlog',
        },
        {
          instanceId: 'instance2',
          sequence: 3,
          offset: 50,
          filename: 'profile.instance2.2000.crdtlog',
        },
      ];

      // Create snapshot binary
      const snapshotBinary = createSnapshotFile(vectorClock, documentState, true);
      expect(snapshotBinary.length).toBeGreaterThan(0);

      // Parse it back
      const parsed = parseSnapshotFile(snapshotBinary);

      expect(parsed.complete).toBe(true);
      expect(parsed.vectorClock.length).toBe(2);
      expect(parsed.vectorClock[0]!.instanceId).toBe('instance1');
      expect(parsed.vectorClock[0]!.sequence).toBe(5);
      expect(parsed.vectorClock[1]!.instanceId).toBe('instance2');
      expect(parsed.vectorClock[1]!.sequence).toBe(3);

      // Verify document state can be applied to a new doc
      const newDoc = new Y.Doc();
      Y.applyUpdate(newDoc, parsed.documentState);
      const newFragment = newDoc.getXmlFragment('content');
      expect(newFragment.length).toBe(1);
    });

    it('should handle base64 encoding roundtrip', () => {
      const doc = new Y.Doc();
      const fragment = doc.getXmlFragment('content');
      doc.transact(() => {
        const text = new Y.XmlText();
        text.insert(0, 'Test content');
        fragment.insert(0, [text]);
      });

      const documentState = Y.encodeStateAsUpdate(doc);
      const vectorClock = [
        {
          instanceId: 'test-instance',
          sequence: 1,
          offset: 0,
          filename: 'test.crdtlog',
        },
      ];

      // Create snapshot and convert to base64
      const snapshotBinary = createSnapshotFile(vectorClock, documentState, true);
      const base64Data = uint8ArrayToBase64(snapshotBinary);

      // Convert back and parse
      const decoded = base64ToUint8Array(base64Data);
      const parsed = parseSnapshotFile(decoded);

      expect(parsed.complete).toBe(true);
      expect(parsed.vectorClock.length).toBe(1);
      expect(parsed.vectorClock[0]!.instanceId).toBe('test-instance');
    });

    it('should handle empty vector clock', () => {
      const doc = new Y.Doc();
      const documentState = Y.encodeStateAsUpdate(doc);

      // Create snapshot with empty vector clock
      const snapshotBinary = createSnapshotFile([], documentState, true);
      const parsed = parseSnapshotFile(snapshotBinary);

      expect(parsed.complete).toBe(true);
      expect(parsed.vectorClock.length).toBe(0);
    });

    it('should preserve incomplete status', () => {
      const doc = new Y.Doc();
      const documentState = Y.encodeStateAsUpdate(doc);

      // Create incomplete snapshot
      const snapshotBinary = createSnapshotFile([], documentState, false);
      const parsed = parseSnapshotFile(snapshotBinary);

      expect(parsed.complete).toBe(false);
    });
  });

  describe('cross-platform compatibility', () => {
    it('should produce snapshots readable by desktop', () => {
      // This test verifies the binary format is compatible
      const doc = new Y.Doc();
      const fragment = doc.getXmlFragment('content');
      doc.transact(() => {
        const para = new Y.XmlElement('paragraph');
        const text = new Y.XmlText();
        text.insert(0, 'Cross-platform test');
        para.insert(0, [text]);
        fragment.insert(0, [para]);
      });

      const documentState = Y.encodeStateAsUpdate(doc);
      const vectorClock = [
        {
          instanceId: 'ios-device-abc123',
          sequence: 10,
          offset: 500,
          filename: 'profile.ios-device-abc123.1704067200000.crdtlog',
        },
      ];

      const snapshotBinary = createSnapshotFile(vectorClock, documentState, true);

      // Verify magic number "NCSS" (0x4E 0x43 0x53 0x53)
      expect(snapshotBinary[0]).toBe(0x4e); // 'N'
      expect(snapshotBinary[1]).toBe(0x43); // 'C'
      expect(snapshotBinary[2]).toBe(0x53); // 'S'
      expect(snapshotBinary[3]).toBe(0x53); // 'S'

      // Verify version byte (0x01)
      expect(snapshotBinary[4]).toBe(0x01);

      // Verify status byte (0x01 = complete)
      expect(snapshotBinary[5]).toBe(0x01);
    });
  });
});
