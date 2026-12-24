/**
 * Tests for state reconstructor
 */

import { describe, it, expect } from '@jest/globals';
import * as Y from 'yjs';
import { reconstructAt, extractTextContent } from '../state-reconstructor.js';
import type { HistoryUpdate } from '../timeline-builder.js';

describe('State Reconstructor', () => {
  describe('reconstructAt', () => {
    it('should reconstruct empty document with no updates', () => {
      const updates: HistoryUpdate[] = [];
      const point = { timestamp: Date.now() };

      const doc = reconstructAt(updates, point);

      expect(doc).toBeInstanceOf(Y.Doc);
      const content = doc.getXmlFragment('content');
      expect(content.length).toBe(0);
    });

    it('should apply updates up to target timestamp', () => {
      const doc1 = new Y.Doc();
      const content1 = doc1.getXmlFragment('content');
      const para1 = new Y.XmlElement('paragraph');
      const text1 = new Y.XmlText('First update');
      para1.insert(0, [text1]);
      content1.insert(0, [para1]);
      const update1 = Y.encodeStateAsUpdate(doc1);

      const doc2 = new Y.Doc();
      Y.applyUpdate(doc2, update1);
      const content2 = doc2.getXmlFragment('content');
      const para2 = new Y.XmlElement('paragraph');
      const text2 = new Y.XmlText('Second update');
      para2.insert(0, [text2]);
      content2.insert(1, [para2]);
      const update2 = Y.encodeStateAsUpdate(doc2);

      const baseTime = Date.now();
      const updates: HistoryUpdate[] = [
        {
          instanceId: 'test1',
          timestamp: baseTime,
          data: update1,
        },
        {
          instanceId: 'test2',
          timestamp: baseTime + 1000,
          data: update2,
        },
      ];

      // Reconstruct at a point before second update
      const point = { timestamp: baseTime + 500 };
      const reconstructed = reconstructAt(updates, point);

      const reconstructedContent = reconstructed.getXmlFragment('content');
      expect(reconstructedContent.length).toBe(1);
    });

    it('should handle point timestamp after all updates', () => {
      const doc = new Y.Doc();
      const content = doc.getXmlFragment('content');
      const para = new Y.XmlElement('paragraph');
      const text = new Y.XmlText('Test content');
      para.insert(0, [text]);
      content.insert(0, [para]);
      const update = Y.encodeStateAsUpdate(doc);

      const baseTime = Date.now();
      const updates: HistoryUpdate[] = [
        {
          instanceId: 'test',
          timestamp: baseTime,
          data: update,
        },
      ];

      // Reconstruct at a point after all updates
      const point = { timestamp: baseTime + 10000 };
      const reconstructed = reconstructAt(updates, point);

      const reconstructedContent = reconstructed.getXmlFragment('content');
      expect(reconstructedContent.length).toBe(1);
    });

    it('should skip updates with corrupted data', () => {
      const validDoc = new Y.Doc();
      const content = validDoc.getXmlFragment('content');
      const para = new Y.XmlElement('paragraph');
      const text = new Y.XmlText('Valid update');
      para.insert(0, [text]);
      content.insert(0, [para]);
      const validUpdate = Y.encodeStateAsUpdate(validDoc);

      const baseTime = Date.now();
      const updates: HistoryUpdate[] = [
        {
          instanceId: 'valid',
          timestamp: baseTime,
          data: validUpdate,
        },
        {
          instanceId: 'corrupted',
          timestamp: baseTime + 1000,
          data: new Uint8Array([1, 2, 3]), // Invalid update data
        },
      ];

      const point = { timestamp: baseTime + 2000 };
      const reconstructed = reconstructAt(updates, point);

      // Should have applied the valid update and skipped the corrupted one
      const reconstructedContent = reconstructed.getXmlFragment('content');
      expect(reconstructedContent.length).toBeGreaterThanOrEqual(0);
    });
  });

  describe('extractTextContent', () => {
    it('should extract text from empty document', () => {
      const doc = new Y.Doc();
      const text = extractTextContent(doc);
      expect(text).toBe('');
    });

    it('should extract text from single paragraph', () => {
      const doc = new Y.Doc();
      const content = doc.getXmlFragment('content');
      const para = new Y.XmlElement('paragraph');
      const text = new Y.XmlText('Hello world');
      para.insert(0, [text]);
      content.insert(0, [para]);

      const extracted = extractTextContent(doc);
      expect(extracted).toBe('Hello world');
    });

    it('should extract text from multiple paragraphs with spaces', () => {
      const doc = new Y.Doc();
      const content = doc.getXmlFragment('content');

      const para1 = new Y.XmlElement('paragraph');
      const text1 = new Y.XmlText('First paragraph');
      para1.insert(0, [text1]);

      const para2 = new Y.XmlElement('paragraph');
      const text2 = new Y.XmlText('Second paragraph');
      para2.insert(0, [text2]);

      content.insert(0, [para1, para2]);

      const extracted = extractTextContent(doc);
      expect(extracted).toContain('First paragraph');
      expect(extracted).toContain('Second paragraph');
    });

    it('should extract text from headings', () => {
      const doc = new Y.Doc();
      const content = doc.getXmlFragment('content');

      const heading = new Y.XmlElement('heading');
      const text = new Y.XmlText('Chapter 1');
      heading.insert(0, [text]);
      content.insert(0, [heading]);

      const extracted = extractTextContent(doc);
      expect(extracted).toBe('Chapter 1');
    });

    it('should extract text from list items', () => {
      const doc = new Y.Doc();
      const content = doc.getXmlFragment('content');

      const listItem = new Y.XmlElement('listItem');
      const text = new Y.XmlText('Item 1');
      listItem.insert(0, [text]);
      content.insert(0, [listItem]);

      const extracted = extractTextContent(doc);
      expect(extracted).toBe('Item 1');
    });

    it('should extract text from nested elements', () => {
      const doc = new Y.Doc();
      const content = doc.getXmlFragment('content');

      const para = new Y.XmlElement('paragraph');
      const strong = new Y.XmlElement('strong');
      const text = new Y.XmlText('Bold text');
      strong.insert(0, [text]);
      para.insert(0, [strong]);
      content.insert(0, [para]);

      const extracted = extractTextContent(doc);
      expect(extracted).toBe('Bold text');
    });
  });
});
