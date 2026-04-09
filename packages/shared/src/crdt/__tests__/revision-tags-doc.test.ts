import * as Y from 'yjs';
import { NoteDoc } from '../note-doc.js';
import { RevisionTagsDoc } from '../revision-tags-doc.js';
import type { EntityId } from '../../types.js';

describe('RevisionTagsDoc', () => {
  const noteId = 'test-note-rev-tags' as EntityId;

  function makeNoteDoc(): NoteDoc {
    return new NoteDoc(noteId);
  }

  function makeSampleStateVector(doc?: Y.Doc): Uint8Array {
    const d = doc ?? new Y.Doc();
    return Y.encodeStateVector(d);
  }

  afterEach(() => {
    // no persistent state to clean up
  });

  describe('createTag', () => {
    it('should create a tag and return a non-empty id', () => {
      const noteDoc = makeNoteDoc();
      const tagsDoc = new RevisionTagsDoc(noteDoc);
      const sv = makeSampleStateVector();

      const tagId = tagsDoc.createTag('Before refactor', sv);

      expect(tagId).toBeTruthy();
      expect(typeof tagId).toBe('string');

      noteDoc.destroy();
    });

    it('should store name, stateVector, and createdAt on the tag', () => {
      const noteDoc = makeNoteDoc();
      const tagsDoc = new RevisionTagsDoc(noteDoc);
      const sv = makeSampleStateVector();
      const before = Date.now();

      const tagId = tagsDoc.createTag('Release candidate', sv);
      const tags = tagsDoc.getTags();
      const tag = tags.find((t) => t.id === tagId);

      expect(tag).toBeDefined();
      expect(tag!.name).toBe('Release candidate');
      expect(tag!.stateVector).toEqual(sv);
      expect(tag!.createdAt).toBeGreaterThanOrEqual(before);
      expect(tag!.createdAt).toBeLessThanOrEqual(Date.now());

      noteDoc.destroy();
    });

    it('should create multiple independent tags', () => {
      const noteDoc = makeNoteDoc();
      const tagsDoc = new RevisionTagsDoc(noteDoc);
      const sv1 = makeSampleStateVector();
      const sv2 = makeSampleStateVector();

      const id1 = tagsDoc.createTag('v1', sv1);
      const id2 = tagsDoc.createTag('v2', sv2);

      expect(id1).not.toBe(id2);
      expect(tagsDoc.getTags()).toHaveLength(2);

      noteDoc.destroy();
    });
  });

  describe('getTags', () => {
    it('should return empty array when no tags exist', () => {
      const noteDoc = makeNoteDoc();
      const tagsDoc = new RevisionTagsDoc(noteDoc);

      expect(tagsDoc.getTags()).toEqual([]);

      noteDoc.destroy();
    });

    it('should return all created tags', () => {
      const noteDoc = makeNoteDoc();
      const tagsDoc = new RevisionTagsDoc(noteDoc);

      tagsDoc.createTag('alpha', makeSampleStateVector());
      tagsDoc.createTag('beta', makeSampleStateVector());
      tagsDoc.createTag('gamma', makeSampleStateVector());

      expect(tagsDoc.getTags()).toHaveLength(3);

      noteDoc.destroy();
    });

    it('should return tags sorted by createdAt ascending', () => {
      const noteDoc = makeNoteDoc();
      const tagsDoc = new RevisionTagsDoc(noteDoc);

      tagsDoc.createTag('first', makeSampleStateVector());
      tagsDoc.createTag('second', makeSampleStateVector());

      const tags = tagsDoc.getTags();
      expect(tags[0]!.name).toBe('first');
      expect(tags[1]!.name).toBe('second');

      noteDoc.destroy();
    });
  });

  describe('updateTagName', () => {
    it('should rename an existing tag', () => {
      const noteDoc = makeNoteDoc();
      const tagsDoc = new RevisionTagsDoc(noteDoc);
      const tagId = tagsDoc.createTag('draft', makeSampleStateVector());

      tagsDoc.updateTagName(tagId, 'final');

      const tag = tagsDoc.getTags().find((t) => t.id === tagId);
      expect(tag!.name).toBe('final');

      noteDoc.destroy();
    });

    it('should not affect other tags when renaming', () => {
      const noteDoc = makeNoteDoc();
      const tagsDoc = new RevisionTagsDoc(noteDoc);
      const id1 = tagsDoc.createTag('keep me', makeSampleStateVector());
      const id2 = tagsDoc.createTag('rename me', makeSampleStateVector());

      tagsDoc.updateTagName(id2, 'renamed');

      const tag1 = tagsDoc.getTags().find((t) => t.id === id1);
      expect(tag1!.name).toBe('keep me');

      noteDoc.destroy();
    });

    it('should throw if tag does not exist', () => {
      const noteDoc = makeNoteDoc();
      const tagsDoc = new RevisionTagsDoc(noteDoc);

      expect(() => tagsDoc.updateTagName('nonexistent-id', 'name')).toThrow();

      noteDoc.destroy();
    });
  });

  describe('deleteTag', () => {
    it('should remove a tag', () => {
      const noteDoc = makeNoteDoc();
      const tagsDoc = new RevisionTagsDoc(noteDoc);
      const tagId = tagsDoc.createTag('to be deleted', makeSampleStateVector());

      tagsDoc.deleteTag(tagId);

      expect(tagsDoc.getTags()).toHaveLength(0);

      noteDoc.destroy();
    });

    it('should not affect other tags when deleting', () => {
      const noteDoc = makeNoteDoc();
      const tagsDoc = new RevisionTagsDoc(noteDoc);
      const id1 = tagsDoc.createTag('keep', makeSampleStateVector());
      const id2 = tagsDoc.createTag('delete', makeSampleStateVector());

      tagsDoc.deleteTag(id2);

      const remaining = tagsDoc.getTags();
      expect(remaining).toHaveLength(1);
      expect(remaining[0]!.id).toBe(id1);

      noteDoc.destroy();
    });

    it('should throw if tag does not exist', () => {
      const noteDoc = makeNoteDoc();
      const tagsDoc = new RevisionTagsDoc(noteDoc);

      expect(() => tagsDoc.deleteTag('nonexistent-id')).toThrow();

      noteDoc.destroy();
    });
  });

  describe('CRDT sync behaviour', () => {
    it('should sync tags between two docs sharing the same Y.Doc', () => {
      // Simulate two instances sharing the same underlying Y.Doc (after sync)
      const sharedYDoc = new Y.Doc({ guid: noteId });
      const noteDoc1 = new NoteDoc(noteId, sharedYDoc);
      const noteDoc2 = new NoteDoc(noteId, sharedYDoc);

      const tagsDoc1 = new RevisionTagsDoc(noteDoc1);
      const tagsDoc2 = new RevisionTagsDoc(noteDoc2);

      tagsDoc1.createTag('shared tag', makeSampleStateVector());

      // Both views of the same Y.Doc should see the tag
      expect(tagsDoc2.getTags()).toHaveLength(1);
      expect(tagsDoc2.getTags()[0]!.name).toBe('shared tag');

      noteDoc1.destroy();
    });

    it('should merge tags from two independent docs via Y.js update', () => {
      const doc1 = new NoteDoc(noteId);
      const doc2 = new NoteDoc(noteId);
      const tags1 = new RevisionTagsDoc(doc1);
      const tags2 = new RevisionTagsDoc(doc2);

      tags1.createTag('from device A', makeSampleStateVector());
      tags2.createTag('from device B', makeSampleStateVector());

      // Sync doc1 → doc2
      const update1 = Y.encodeStateAsUpdate(doc1.doc);
      Y.applyUpdate(doc2.doc, update1);

      // Sync doc2 → doc1
      const update2 = Y.encodeStateAsUpdate(doc2.doc);
      Y.applyUpdate(doc1.doc, update2);

      // Both should have 2 tags
      expect(tags1.getTags()).toHaveLength(2);
      expect(tags2.getTags()).toHaveLength(2);

      doc1.destroy();
      doc2.destroy();
    });
  });
});
