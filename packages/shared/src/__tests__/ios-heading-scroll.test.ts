/**
 * @jest-environment jsdom
 *
 * iOS Heading Scroll Integration Tests
 *
 * Tests that verify heading scroll functionality works correctly on iOS:
 * - Headings have data-heading-id attributes
 * - querySelector can find headings by ID
 * - Heading IDs work with inter-note links
 */

import { EditorState } from '@tiptap/pm/state';
import { EditorView } from '@tiptap/pm/view';
import { Schema } from '@tiptap/pm/model';
import { getSchema } from '@tiptap/core';
import { StarterKit } from '@tiptap/starter-kit';
import { CollapsibleHeading } from '../extensions/ios-collapsible-heading';
import { generateHeadingId, isValidHeadingId } from '../utils/heading-extractor';

describe('iOS Heading Scroll Integration', () => {
  let schema: Schema;
  let view: EditorView;

  beforeEach(() => {
    // Create schema with CollapsibleHeading (same as iOS editor)
    schema = getSchema([
      StarterKit.configure({
        heading: false, // Disable default heading
      }),
      CollapsibleHeading.configure({
        levels: [1, 2, 3],
      }),
    ]);

    // Create a container for the editor view
    const container = document.createElement('div');
    document.body.appendChild(container);

    // Create editor state with empty document
    const state = EditorState.create({
      schema,
      doc: schema.node('doc', null, [schema.node('paragraph')]),
    });

    // Create editor view
    view = new EditorView(container, {
      state,
    });
  });

  afterEach(() => {
    view.destroy();
    document.body.innerHTML = '';
  });

  describe('data-heading-id Attribute', () => {
    it('should add data-heading-id attribute to headings', () => {
      const headingId = generateHeadingId();

      // Insert a heading with an ID
      const tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('heading', { level: 1, id: headingId }, [schema.text('Test Heading')])
      );
      view.dispatch(tr);

      // Check if the DOM has data-heading-id attribute
      const headingElement = view.dom.querySelector('h1');
      expect(headingElement).toBeTruthy();
      expect(headingElement?.getAttribute('data-heading-id')).toBe(headingId);
    });

    it('should work with all heading levels', () => {
      const id1 = generateHeadingId();
      const id2 = generateHeadingId();
      const id3 = generateHeadingId();

      const tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('doc', null, [
          schema.node('heading', { level: 1, id: id1 }, [schema.text('H1')]),
          schema.node('heading', { level: 2, id: id2 }, [schema.text('H2')]),
          schema.node('heading', { level: 3, id: id3 }, [schema.text('H3')]),
        ])
      );
      view.dispatch(tr);

      const h1 = view.dom.querySelector('h1');
      const h2 = view.dom.querySelector('h2');
      const h3 = view.dom.querySelector('h3');

      expect(h1?.getAttribute('data-heading-id')).toBe(id1);
      expect(h2?.getAttribute('data-heading-id')).toBe(id2);
      expect(h3?.getAttribute('data-heading-id')).toBe(id3);
    });
  });

  describe('querySelector Compatibility', () => {
    it('should be findable by querySelector with data-heading-id', () => {
      const headingId = generateHeadingId();

      const tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('heading', { level: 1, id: headingId }, [schema.text('Findable Heading')])
      );
      view.dispatch(tr);

      // This is how Swift code finds headings
      const found = view.dom.querySelector(`[data-heading-id="${headingId}"]`);
      expect(found).toBeTruthy();
      expect(found?.tagName).toBe('H1');
      expect(found?.textContent).toBe('Findable Heading');
    });

    it('should find correct heading among multiple', () => {
      const targetId = generateHeadingId();

      const tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('doc', null, [
          schema.node('heading', { level: 1, id: generateHeadingId() }, [schema.text('H1')]),
          schema.node('heading', { level: 2, id: targetId }, [schema.text('Target')]),
          schema.node('heading', { level: 3, id: generateHeadingId() }, [schema.text('H3')]),
        ])
      );
      view.dispatch(tr);

      const found = view.dom.querySelector(`[data-heading-id="${targetId}"]`);
      expect(found?.textContent).toBe('Target');
      expect(found?.tagName).toBe('H2');
    });
  });

  describe('Heading ID Format Validation', () => {
    it('should use valid heading ID format (h_XXXXXXXX)', () => {
      const headingId = generateHeadingId();

      const tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('heading', { level: 1, id: headingId }, [schema.text('Test')])
      );
      view.dispatch(tr);

      const heading = view.state.doc.firstChild;
      const id = heading?.attrs['id'] as string;

      expect(isValidHeadingId(id)).toBe(true);
      expect(id).toMatch(/^h_[A-Za-z0-9_-]{8}$/);
    });
  });

  describe('Integration with Inter-Note Links', () => {
    it('should support same-note heading links ([[#h_id]])', () => {
      const headingId = generateHeadingId();

      const tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('doc', null, [
          schema.node('paragraph', null, [schema.text(`Link to #${headingId}`)]),
          schema.node('heading', { level: 1, id: headingId }, [schema.text('Target Heading')]),
        ])
      );
      view.dispatch(tr);

      // Verify heading can be found by its ID
      const found = view.dom.querySelector(`[data-heading-id="${headingId}"]`);
      expect(found).toBeTruthy();
      expect(found?.textContent).toBe('Target Heading');
    });

    it('should support cross-note heading links ([[note-id#h_id]])', () => {
      // This tests the heading ID part of cross-note links
      const headingId = generateHeadingId();
      const noteId = '7zjn42r72k7cgzy589m7jy7f7f'; // Base32 note ID

      const tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('doc', null, [
          schema.node('paragraph', null, [schema.text(`Link to ${noteId}#${headingId}`)]),
          schema.node('heading', { level: 2, id: headingId }, [schema.text('Cross-Note Target')]),
        ])
      );
      view.dispatch(tr);

      // Verify heading exists and can be found
      const found = view.dom.querySelector(`[data-heading-id="${headingId}"]`);
      expect(found).toBeTruthy();
      expect(found?.textContent).toBe('Cross-Note Target');
    });
  });

  describe('ID Format Compatibility', () => {
    // These tests verify heading IDs work with all note ID formats
    it('should work with Full EntityId note IDs', () => {
      const headingId = generateHeadingId();
      const noteId = '550e8400-e29b-41d4-a716-446655440000'; // Full EntityId (36 chars)

      const tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('heading', { level: 1, id: headingId }, [schema.text('EntityId Note Heading')])
      );
      view.dispatch(tr);

      // Can combine note ID + heading ID format
      const linkFormat = `[[${noteId}#${headingId}]]`;
      expect(linkFormat).toMatch(/\[\[[0-9a-f-]{36}#h_[A-Za-z0-9_-]{8}\]\]/);
    });

    it('should work with Base32 note IDs', () => {
      const headingId = generateHeadingId();
      const noteId = '7zjn42r72k7cgzy589m7jy7f7f'; // Base32 (26 chars)

      const tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('heading', { level: 1, id: headingId }, [schema.text('Base32 Note Heading')])
      );
      view.dispatch(tr);

      const linkFormat = `[[${noteId}#${headingId}]]`;
      expect(linkFormat).toMatch(/\[\[[0-9a-z]{26}#h_[A-Za-z0-9_-]{8}\]\]/);
    });

    it('should work with Compact EntityId note IDs', () => {
      const headingId = generateHeadingId();
      const noteId = 'VQ6EAOKbQdSnFkRmVUQAAA'; // Compact EntityId (22 chars, case-sensitive)

      const tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('heading', { level: 1, id: headingId }, [
          schema.text('Compact EntityId Note Heading'),
        ])
      );
      view.dispatch(tr);

      const linkFormat = `[[${noteId}#${headingId}]]`;
      expect(linkFormat).toMatch(/\[\[[A-Za-z0-9_-]{22}#h_[A-Za-z0-9_-]{8}\]\]/);
    });
  });

  describe('Scroll Target Behavior', () => {
    it('should have stable heading IDs for reliable scrolling', () => {
      const headingId = generateHeadingId();

      // Create heading
      let tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('heading', { level: 1, id: headingId }, [schema.text('Stable Heading')])
      );
      view.dispatch(tr);

      const initialId = view.state.doc.firstChild?.attrs['id'];

      // Modify heading text
      tr = view.state.tr.insertText('Modified ', 1);
      view.dispatch(tr);

      // ID should remain the same
      const modifiedId = view.state.doc.firstChild?.attrs['id'];
      expect(modifiedId).toBe(initialId);
      expect(modifiedId).toBe(headingId);
    });

    it('should maintain heading ID across document serialization', () => {
      const headingId = generateHeadingId();

      const tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('heading', { level: 1, id: headingId }, [schema.text('Serializable Heading')])
      );
      view.dispatch(tr);

      // Serialize and deserialize
      const json = view.state.doc.toJSON();
      const restoredDoc = schema.nodeFromJSON(json);

      // ID should be preserved
      expect(restoredDoc.firstChild?.attrs['id']).toBe(headingId);
    });
  });
});
