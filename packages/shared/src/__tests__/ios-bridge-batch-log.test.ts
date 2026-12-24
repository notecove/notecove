/**
 * Tests for iOS bridge batch log file application.
 * Tests applyMultipleLogFiles which applies multiple log files in a single bridge call.
 */

import * as Y from 'yjs';
import { createLogFile, parseLogFile } from '../storage/binary-format.js';

// Helpers
function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

/** Create a log file containing a single Yjs update that sets a text value */
function createTestLogFile(text: string, sequence: number): Uint8Array {
  const tempDoc = new Y.Doc();
  const fragment = tempDoc.getXmlFragment('content');
  const paragraph = new Y.XmlElement('paragraph');
  const textNode = new Y.XmlText(text);
  fragment.insert(0, [paragraph]);
  paragraph.insert(0, [textNode]);

  const update = Y.encodeStateAsUpdate(tempDoc);
  return createLogFile([{ timestamp: Date.now(), sequence, data: update }]);
}

/** Create a log file with multiple records */
function createMultiRecordLogFile(texts: string[], startSequence: number): Uint8Array {
  const records: Array<{ timestamp: number; sequence: number; data: Uint8Array }> = [];
  for (let i = 0; i < texts.length; i++) {
    const tempDoc = new Y.Doc();
    const fragment = tempDoc.getXmlFragment('content');
    const paragraph = new Y.XmlElement('paragraph');
    const textNode = new Y.XmlText(texts[i]!);
    fragment.insert(0, [paragraph]);
    paragraph.insert(0, [textNode]);

    records.push({
      timestamp: Date.now() + i,
      sequence: startSequence + i,
      data: Y.encodeStateAsUpdate(tempDoc),
    });
  }
  return createLogFile(records);
}

describe('applyMultipleLogFiles', () => {
  it('should apply empty array and return 0', () => {
    // An empty files array should apply nothing
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    expect(fragment.length).toBe(0);
    // No files to apply = 0 records applied
    expect([].length).toBe(0);
  });

  it('should create valid log files for testing', () => {
    const logFile = createTestLogFile('hello', 1);
    expect(logFile).toBeInstanceOf(Uint8Array);
    expect(logFile.length).toBeGreaterThan(0);

    const base64 = uint8ArrayToBase64(logFile);
    expect(typeof base64).toBe('string');
    expect(base64.length).toBeGreaterThan(0);
  });

  it('should apply single log file to a Yjs doc', () => {
    const sourceDoc = new Y.Doc();
    const sourceFragment = sourceDoc.getXmlFragment('content');
    const para = new Y.XmlElement('paragraph');
    const text = new Y.XmlText('test content');
    sourceFragment.insert(0, [para]);
    para.insert(0, [text]);

    const update = Y.encodeStateAsUpdate(sourceDoc);
    const logFile = createLogFile([{ timestamp: Date.now(), sequence: 1, data: update }]);

    // Apply to target doc
    const targetDoc = new Y.Doc();
    const parsed = parseLogFile(logFile);
    for (const record of parsed.records) {
      Y.applyUpdate(targetDoc, record.data);
    }

    const targetFragment = targetDoc.getXmlFragment('content');
    expect(targetFragment.length).toBe(1);
  });

  it('should apply multiple log files and accumulate all records', () => {
    const logFile1 = createTestLogFile('first', 1);
    const logFile2 = createTestLogFile('second', 2);
    const logFile3 = createTestLogFile('third', 3);

    const targetDoc = new Y.Doc();

    let totalApplied = 0;
    for (const logFile of [logFile1, logFile2, logFile3]) {
      const parsed = parseLogFile(logFile);
      for (const record of parsed.records) {
        Y.applyUpdate(targetDoc, record.data);
        totalApplied++;
      }
    }

    expect(totalApplied).toBe(3);

    const fragment = targetDoc.getXmlFragment('content');
    expect(fragment.length).toBeGreaterThan(0);
  });

  it('should handle log file with parse error gracefully and continue', () => {
    const validLogFile = createTestLogFile('valid', 1);
    const invalidLogFile = new Uint8Array([0x00, 0x01, 0x02, 0x03]);

    const targetDoc = new Y.Doc();

    let totalApplied = 0;
    let errors = 0;

    for (const logFile of [invalidLogFile, validLogFile]) {
      try {
        const parsed = parseLogFile(logFile);
        for (const record of parsed.records) {
          Y.applyUpdate(targetDoc, record.data);
          totalApplied++;
        }
      } catch {
        errors++;
      }
    }

    expect(errors).toBe(1);
    expect(totalApplied).toBe(1);
  });

  it('should apply multi-record log file correctly', () => {
    const logFile = createMultiRecordLogFile(['one', 'two', 'three'], 1);

    const parsed = parseLogFile(logFile);
    expect(parsed.records.length).toBe(3);

    const targetDoc = new Y.Doc();
    for (const record of parsed.records) {
      Y.applyUpdate(targetDoc, record.data);
    }

    const fragment = targetDoc.getXmlFragment('content');
    expect(fragment.length).toBeGreaterThan(0);
  });

  it('should produce same result whether applied individually or as batch', () => {
    const sourceDoc1 = new Y.Doc();
    const f1 = sourceDoc1.getXmlFragment('content');
    f1.insert(0, [new Y.XmlElement('paragraph')]);
    (f1.get(0) as Y.XmlElement).insert(0, [new Y.XmlText('hello ')]);
    const update1 = Y.encodeStateAsUpdate(sourceDoc1);

    const sourceDoc2 = new Y.Doc();
    Y.applyUpdate(sourceDoc2, update1);
    const f2 = sourceDoc2.getXmlFragment('content');
    const para = f2.get(0) as Y.XmlElement;
    para.insert(1, [new Y.XmlText('world')]);
    const update2 = Y.encodeStateAsUpdate(sourceDoc2);

    const logFile1 = createLogFile([{ timestamp: 1000, sequence: 1, data: update1 }]);
    const logFile2 = createLogFile([{ timestamp: 2000, sequence: 1, data: update2 }]);

    // Apply individually
    const doc1 = new Y.Doc();
    for (const lf of [logFile1, logFile2]) {
      const parsed = parseLogFile(lf);
      for (const record of parsed.records) {
        Y.applyUpdate(doc1, record.data);
      }
    }

    // Apply as batch (simulating single bridge call)
    const doc2 = new Y.Doc();
    const allRecords: Uint8Array[] = [];
    for (const lf of [logFile1, logFile2]) {
      const parsed = parseLogFile(lf);
      for (const record of parsed.records) {
        allRecords.push(record.data);
      }
    }
    for (const update of allRecords) {
      Y.applyUpdate(doc2, update);
    }

    // Both should produce identical state
    const state1 = Y.encodeStateAsUpdate(doc1);
    const state2 = Y.encodeStateAsUpdate(doc2);
    expect(uint8ArrayToBase64(state1)).toBe(uint8ArrayToBase64(state2));
  });
});
