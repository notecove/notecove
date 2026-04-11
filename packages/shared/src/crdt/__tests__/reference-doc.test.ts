/**
 * Tests for ReferenceDoc - per-item CRDT document for a single reference record
 */

import * as Y from 'yjs';
import { ReferenceDoc, type ReferenceRecord, type CreateReferenceInput } from '../reference-doc.js';

describe('ReferenceDoc', () => {
  const testId = 'reftest00000000000000000001';
  const testSdId = 'sdtest000000000000000000001';

  const makeInput = (
    overrides?: Partial<CreateReferenceInput>
  ): CreateReferenceInput & { id: string } => ({
    id: testId,
    sdId: testSdId,
    citekey: 'smith2023',
    title: 'A Study of Foo',
    authors: ['Smith, Alice', 'Jones, Bob'],
    year: 2023,
    abstract: 'We study foo and find it interesting.',
    journal: 'Journal of Foo Studies',
    doi: '10.1234/foo.2023',
    url: 'https://doi.org/10.1234/foo.2023',
    type: 'article',
    tags: ['foo', 'bar'],
    sourceFile: 'bibliography.bib',
    ...overrides,
  });

  describe('constructor and static methods', () => {
    it('should create empty reference doc', () => {
      const doc = new ReferenceDoc();
      expect(doc.doc).toBeInstanceOf(Y.Doc);
      expect(doc.isInitialized()).toBe(false);
      expect(doc.getRecord()).toBeNull();
    });

    it('should create with existing Y.Doc', () => {
      const existingDoc = new Y.Doc();
      const doc = new ReferenceDoc(existingDoc);
      expect(doc.doc).toBe(existingDoc);
    });

    it('should create via static create method', () => {
      const doc = ReferenceDoc.create();
      expect(doc.isInitialized()).toBe(false);
    });

    it('should create from update', () => {
      const doc1 = ReferenceDoc.create();
      doc1.initialize(makeInput());

      const update = Y.encodeStateAsUpdate(doc1.doc);

      const doc2 = ReferenceDoc.fromUpdate(update);
      expect(doc2.isInitialized()).toBe(true);
      expect(doc2.getRecord()?.citekey).toBe('smith2023');
    });
  });

  describe('initialize', () => {
    it('should initialize all fields correctly', () => {
      const doc = ReferenceDoc.create();
      const before = Date.now();
      doc.initialize(makeInput());
      const after = Date.now();

      const record = doc.getRecord();
      expect(record).not.toBeNull();
      expect(record!.id).toBe(testId);
      expect(record!.sdId).toBe(testSdId);
      expect(record!.citekey).toBe('smith2023');
      expect(record!.title).toBe('A Study of Foo');
      expect(record!.authors).toEqual(['Smith, Alice', 'Jones, Bob']);
      expect(record!.year).toBe(2023);
      expect(record!.abstract).toBe('We study foo and find it interesting.');
      expect(record!.journal).toBe('Journal of Foo Studies');
      expect(record!.doi).toBe('10.1234/foo.2023');
      expect(record!.url).toBe('https://doi.org/10.1234/foo.2023');
      expect(record!.type).toBe('article');
      expect(record!.tags).toEqual(['foo', 'bar']);
      expect(record!.sourceFile).toBe('bibliography.bib');
      expect(record!.created).toBeGreaterThanOrEqual(before);
      expect(record!.created).toBeLessThanOrEqual(after);
      expect(record!.modified).toBe(record!.created);
      expect(record!.deleted).toBe(false);
    });

    it('should handle null year', () => {
      const doc = ReferenceDoc.create();
      doc.initialize(makeInput({ year: null }));
      expect(doc.getRecord()?.year).toBeNull();
    });

    it('should handle empty optional fields', () => {
      const doc = ReferenceDoc.create();
      doc.initialize(makeInput({ abstract: '', doi: '', url: '', sourceFile: '', tags: [] }));
      const record = doc.getRecord()!;
      expect(record.abstract).toBe('');
      expect(record.doi).toBe('');
      expect(record.tags).toEqual([]);
    });

    it('should mark as initialized after initialize()', () => {
      const doc = ReferenceDoc.create();
      expect(doc.isInitialized()).toBe(false);
      doc.initialize(makeInput());
      expect(doc.isInitialized()).toBe(true);
    });
  });

  describe('update', () => {
    it('should update individual fields', () => {
      const doc = ReferenceDoc.create();
      doc.initialize(makeInput());

      doc.update({ title: 'Updated Title', year: 2024 });

      const record = doc.getRecord()!;
      expect(record.title).toBe('Updated Title');
      expect(record.year).toBe(2024);
      expect(record.citekey).toBe('smith2023'); // unchanged
    });

    it('should update modified timestamp on update', () => {
      const doc = ReferenceDoc.create();
      doc.initialize(makeInput());
      const originalModified = doc.getRecord()!.modified;

      // Small delay to ensure timestamp difference
      jest.useFakeTimers();
      jest.advanceTimersByTime(100);
      doc.update({ title: 'New Title' });
      jest.useRealTimers();

      expect(doc.getRecord()!.modified).toBeGreaterThan(originalModified);
    });

    it('should update array fields (authors, tags)', () => {
      const doc = ReferenceDoc.create();
      doc.initialize(makeInput());

      doc.update({ authors: ['Brown, Carol'], tags: ['baz'] });

      const record = doc.getRecord()!;
      expect(record.authors).toEqual(['Brown, Carol']);
      expect(record.tags).toEqual(['baz']);
    });
  });

  describe('markDeleted', () => {
    it('should set deleted flag', () => {
      const doc = ReferenceDoc.create();
      doc.initialize(makeInput());
      expect(doc.getRecord()!.deleted).toBe(false);

      doc.markDeleted();

      expect(doc.getRecord()!.deleted).toBe(true);
    });

    it('should update modified timestamp on delete', () => {
      const doc = ReferenceDoc.create();
      doc.initialize(makeInput());
      const originalModified = doc.getRecord()!.modified;

      jest.useFakeTimers();
      jest.advanceTimersByTime(100);
      doc.markDeleted();
      jest.useRealTimers();

      expect(doc.getRecord()!.modified).toBeGreaterThan(originalModified);
    });
  });

  describe('CRDT serialization and merge', () => {
    it('should serialize and deserialize via encodeStateAsUpdate', () => {
      const doc1 = ReferenceDoc.create();
      doc1.initialize(makeInput());

      const update = doc1.encodeStateAsUpdate();
      const doc2 = ReferenceDoc.fromUpdate(update);

      expect(doc2.getRecord()).toEqual(doc1.getRecord());
    });

    it('should merge updates from two instances (last-write-wins for Y.Map)', () => {
      const doc1 = ReferenceDoc.create();
      doc1.initialize(makeInput());

      const doc2 = ReferenceDoc.fromUpdate(doc1.encodeStateAsUpdate());

      doc1.update({ title: 'Title from doc1' });
      doc2.update({ title: 'Title from doc2' });

      // Merge both ways
      Y.applyUpdate(doc1.doc, Y.encodeStateAsUpdate(doc2.doc));
      Y.applyUpdate(doc2.doc, Y.encodeStateAsUpdate(doc1.doc));

      // Both should converge to the same value (Yjs LWW semantics)
      expect(doc1.getRecord()!.title).toBe(doc2.getRecord()!.title);
    });
  });

  describe('destroy', () => {
    it('should not throw when destroyed', () => {
      const doc = ReferenceDoc.create();
      doc.initialize(makeInput());
      expect(() => doc.destroy()).not.toThrow();
    });
  });
});
