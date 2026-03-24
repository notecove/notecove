/**
 * Tests for computeTextDiff utility.
 *
 * computeTextDiff(docA, docB) produces a DiffResult describing character-level
 * changes between two Yjs document states. Used by the history diff view.
 */

import * as Y from 'yjs';
import { computeTextDiff, type DiffHunk, type DiffResult } from '../diff.js';

function makeDocWithText(text: string): Y.Doc {
  const doc = new Y.Doc();
  const content = doc.getXmlFragment('content');
  const para = new Y.XmlElement('paragraph');
  const textNode = new Y.XmlText();
  textNode.insert(0, text);
  para.insert(0, [textNode]);
  content.insert(0, [para]);
  return doc;
}

function makeDocWithParagraphs(paragraphs: string[]): Y.Doc {
  const doc = new Y.Doc();
  const content = doc.getXmlFragment('content');
  for (const text of paragraphs) {
    const para = new Y.XmlElement('paragraph');
    const textNode = new Y.XmlText();
    textNode.insert(0, text);
    para.insert(0, [textNode]);
    content.insert(0, [para]);
  }
  return doc;
}

describe('computeTextDiff', () => {
  it('returns empty hunks for identical documents', () => {
    const docA = makeDocWithText('Hello world');
    const docB = makeDocWithText('Hello world');

    const result = computeTextDiff(docA, docB);

    expect(result.hunks).toHaveLength(0);
    expect(result.textA).toBe('Hello world');
    expect(result.textB).toBe('Hello world');
  });

  it('detects a simple insertion', () => {
    const docA = makeDocWithText('Hello world');
    const docB = makeDocWithText('Hello beautiful world');

    const result = computeTextDiff(docA, docB);

    expect(result.hunks.length).toBeGreaterThan(0);
    const insertions = result.hunks.filter((h) => h.type === 'insert');
    expect(insertions.length).toBeGreaterThan(0);
    const insertedText = insertions.map((h) => h.text).join('');
    expect(insertedText).toContain('beautiful ');
  });

  it('detects a simple deletion', () => {
    const docA = makeDocWithText('Hello beautiful world');
    const docB = makeDocWithText('Hello world');

    const result = computeTextDiff(docA, docB);

    const deletions = result.hunks.filter((h) => h.type === 'delete');
    expect(deletions.length).toBeGreaterThan(0);
    const deletedText = deletions.map((h) => h.text).join('');
    expect(deletedText).toContain('beautiful ');
  });

  it('detects a replacement (delete + insert)', () => {
    const docA = makeDocWithText('The quick brown fox');
    const docB = makeDocWithText('The slow red fox');

    const result = computeTextDiff(docA, docB);

    const types = result.hunks.map((h) => h.type);
    expect(types).toContain('delete');
    expect(types).toContain('insert');
  });

  it('returns correct textA and textB', () => {
    const docA = makeDocWithParagraphs(['First line', 'Second line']);
    const docB = makeDocWithParagraphs(['First line', 'Changed line']);

    const result = computeTextDiff(docA, docB);

    expect(result.textA).toContain('First line');
    expect(result.textA).toContain('Second line');
    expect(result.textB).toContain('First line');
    expect(result.textB).toContain('Changed line');
  });

  it('handles empty docA (pure insertion)', () => {
    const docA = new Y.Doc(); // empty
    const docB = makeDocWithText('New content');

    const result = computeTextDiff(docA, docB);

    const insertions = result.hunks.filter((h) => h.type === 'insert');
    const insertedText = insertions.map((h) => h.text).join('');
    expect(insertedText).toContain('New content');
  });

  it('handles empty docB (pure deletion)', () => {
    const docA = makeDocWithText('Old content');
    const docB = new Y.Doc(); // empty

    const result = computeTextDiff(docA, docB);

    const deletions = result.hunks.filter((h) => h.type === 'delete');
    const deletedText = deletions.map((h) => h.text).join('');
    expect(deletedText).toContain('Old content');
  });

  it('returns markdownA and markdownB strings', () => {
    const docA = makeDocWithText('Hello world');
    const docB = makeDocWithText('Hello beautiful world');

    const result = computeTextDiff(docA, docB);

    expect(typeof result.markdownA).toBe('string');
    expect(typeof result.markdownB).toBe('string');
    expect(result.markdownA).toContain('Hello world');
    expect(result.markdownB).toContain('Hello beautiful world');
  });

  it('each hunk has required fields', () => {
    const docA = makeDocWithText('Hello world');
    const docB = makeDocWithText('Hello beautiful world');

    const result = computeTextDiff(docA, docB);

    for (const hunk of result.hunks) {
      expect(hunk).toHaveProperty('type');
      expect(['insert', 'delete', 'equal']).toContain(hunk.type);
      expect(hunk).toHaveProperty('text');
      expect(typeof hunk.text).toBe('string');
    }
  });
});
