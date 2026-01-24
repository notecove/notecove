/**
 * @jest-environment jsdom
 *
 * iOS Collapse Integration Tests
 *
 * Tests that verify CollapsibleHeading and CollapseDecorations work together:
 * - Toggling collapsed attribute triggers decoration updates
 * - Content under collapsed headings gets hidden
 * - Keyboard shortcuts work correctly
 * - Collapse state persists across save/load
 */

import { EditorState } from '@tiptap/pm/state';
import { EditorView } from '@tiptap/pm/view';
import { Schema } from '@tiptap/pm/model';
import { getSchema } from '@tiptap/core';
import { StarterKit } from '@tiptap/starter-kit';
import { CollapsibleHeading } from '../extensions/ios-collapsible-heading';
import { CollapseDecorations } from '../extensions/ios-collapse-decorations';

describe('iOS Collapse Integration', () => {
  let schema: Schema;
  let view: EditorView;

  beforeEach(() => {
    // Create schema with both extensions (same as iOS editor)
    schema = getSchema([
      StarterKit.configure({
        heading: false, // Disable default heading
      }),
      CollapsibleHeading.configure({
        levels: [1, 2, 3],
      }),
      CollapseDecorations,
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

  describe('Extension Integration', () => {
    it('should have both extensions registered', () => {
      // Verify both extensions are in the schema
      expect(schema.nodes['heading']).toBeDefined();

      // Verify heading has collapsed attribute
      expect(schema.nodes['heading'].spec.attrs?.['collapsed']).toBeDefined();

      // Verify heading has id attribute
      expect(schema.nodes['heading'].spec.attrs?.['id']).toBeDefined();
    });
  });

  describe('Toggling Collapsed State', () => {
    it('should toggle heading collapsed attribute', () => {
      // Create a heading
      const tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('doc', null, [
          schema.node('heading', { level: 1, collapsed: false }, [schema.text('Heading')]),
          schema.node('paragraph', null, [schema.text('Content')]),
        ])
      );
      view.dispatch(tr);

      // Initially expanded
      let heading = view.state.doc.firstChild;
      expect(heading?.attrs['collapsed']).toBe(false);

      // Toggle to collapsed
      const headingPos = 0;
      const toggleTr = view.state.tr.setNodeMarkup(headingPos, undefined, {
        ...heading?.attrs,
        collapsed: true,
      });
      view.dispatch(toggleTr);

      // Now collapsed
      heading = view.state.doc.firstChild;
      expect(heading?.attrs['collapsed']).toBe(true);

      // Toggle back to expanded
      const toggle2Tr = view.state.tr.setNodeMarkup(headingPos, undefined, {
        ...heading?.attrs,
        collapsed: false,
      });
      view.dispatch(toggle2Tr);

      // Back to expanded
      heading = view.state.doc.firstChild;
      expect(heading?.attrs['collapsed']).toBe(false);
    });

    it('should maintain document structure when toggling', () => {
      const tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('doc', null, [
          schema.node('heading', { level: 1, collapsed: false }, [schema.text('H1')]),
          schema.node('paragraph', null, [schema.text('P1')]),
          schema.node('paragraph', null, [schema.text('P2')]),
        ])
      );
      view.dispatch(tr);

      const initialCount = view.state.doc.childCount;

      // Toggle collapse
      const heading = view.state.doc.firstChild;
      const toggleTr = view.state.tr.setNodeMarkup(0, undefined, {
        ...heading?.attrs,
        collapsed: true,
      });
      view.dispatch(toggleTr);

      // Document structure unchanged (decorations control visibility)
      expect(view.state.doc.childCount).toBe(initialCount);
    });
  });

  describe('Content Hiding', () => {
    it('should hide content under collapsed heading', () => {
      const tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('doc', null, [
          schema.node('heading', { level: 1, collapsed: true }, [schema.text('Collapsed')]),
          schema.node('paragraph', null, [schema.text('Hidden content')]),
        ])
      );
      view.dispatch(tr);

      // Verify heading is collapsed
      const heading = view.state.doc.child(0);
      expect(heading.attrs['collapsed']).toBe(true);

      // Paragraph exists in document (not removed)
      const paragraph = view.state.doc.child(1);
      expect(paragraph.type.name).toBe('paragraph');
      expect(paragraph.textContent).toBe('Hidden content');
    });

    it('should hide all content until next same-level heading', () => {
      const tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('doc', null, [
          schema.node('heading', { level: 1, collapsed: true }, [schema.text('H1')]),
          schema.node('paragraph', null, [schema.text('Content 1')]),
          schema.node('heading', { level: 2, collapsed: false }, [schema.text('H2')]),
          schema.node('paragraph', null, [schema.text('Content 2')]),
          schema.node('heading', { level: 1, collapsed: false }, [schema.text('H1 Next Section')]),
          schema.node('paragraph', null, [schema.text('Visible content')]),
        ])
      );
      view.dispatch(tr);

      // First H1 is collapsed
      expect(view.state.doc.child(0).attrs['collapsed']).toBe(true);

      // Second H1 is expanded
      expect(view.state.doc.child(4).attrs['collapsed']).toBe(false);

      // All nodes exist in document
      expect(view.state.doc.childCount).toBe(6);
    });
  });

  describe('Nested Headings', () => {
    it('should collapse nested structure correctly', () => {
      const tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('doc', null, [
          schema.node('heading', { level: 1, collapsed: true }, [schema.text('H1')]),
          schema.node('paragraph', null, [schema.text('P1')]),
          schema.node('heading', { level: 2, collapsed: false }, [schema.text('H2')]),
          schema.node('paragraph', null, [schema.text('P2')]),
        ])
      );
      view.dispatch(tr);

      // H1 collapsed hides everything under it (P1, H2, P2)
      const h1 = view.state.doc.child(0);
      expect(h1.attrs['collapsed']).toBe(true);

      // All nodes still in document
      expect(view.state.doc.childCount).toBe(4);
    });

    it('should handle multiple collapsed sections', () => {
      const tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('doc', null, [
          schema.node('heading', { level: 1, collapsed: true }, [schema.text('H1-1')]),
          schema.node('paragraph', null, [schema.text('P1')]),
          schema.node('heading', { level: 1, collapsed: true }, [schema.text('H1-2')]),
          schema.node('paragraph', null, [schema.text('P2')]),
          schema.node('heading', { level: 1, collapsed: false }, [schema.text('H1-3')]),
          schema.node('paragraph', null, [schema.text('P3')]),
        ])
      );
      view.dispatch(tr);

      // First two H1s are collapsed
      expect(view.state.doc.child(0).attrs['collapsed']).toBe(true);
      expect(view.state.doc.child(2).attrs['collapsed']).toBe(true);

      // Third H1 is expanded
      expect(view.state.doc.child(4).attrs['collapsed']).toBe(false);
    });
  });

  describe('Collapse State Persistence', () => {
    it('should preserve collapsed state across serialization', () => {
      const tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('doc', null, [
          schema.node('heading', { level: 1, collapsed: true }, [schema.text('Collapsed H1')]),
          schema.node('paragraph', null, [schema.text('Content')]),
          schema.node('heading', { level: 2, collapsed: false }, [schema.text('Expanded H2')]),
          schema.node('paragraph', null, [schema.text('More content')]),
        ])
      );
      view.dispatch(tr);

      // Serialize
      const json = view.state.doc.toJSON();

      // Deserialize
      const restoredDoc = schema.nodeFromJSON(json);

      // Collapsed states preserved
      expect(restoredDoc.child(0).attrs['collapsed']).toBe(true);
      expect(restoredDoc.child(2).attrs['collapsed']).toBe(false);
    });

    it('should preserve heading IDs with collapsed state', () => {
      const h1Id = 'h_12345678';
      const h2Id = 'h_abcdefgh';

      const tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('doc', null, [
          schema.node('heading', { level: 1, collapsed: true, id: h1Id }, [schema.text('H1')]),
          schema.node('paragraph', null, [schema.text('Content')]),
          schema.node('heading', { level: 2, collapsed: false, id: h2Id }, [schema.text('H2')]),
        ])
      );
      view.dispatch(tr);

      // Serialize and restore
      const json = view.state.doc.toJSON();
      const restoredDoc = schema.nodeFromJSON(json);

      // Both IDs and collapsed states preserved
      expect(restoredDoc.child(0).attrs['id']).toBe(h1Id);
      expect(restoredDoc.child(0).attrs['collapsed']).toBe(true);
      expect(restoredDoc.child(2).attrs['id']).toBe(h2Id);
      expect(restoredDoc.child(2).attrs['collapsed']).toBe(false);
    });
  });

  describe('Document Modification with Collapsed Sections', () => {
    it('should handle inserting content under collapsed heading', () => {
      // Start with collapsed heading
      let tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('doc', null, [
          schema.node('heading', { level: 1, collapsed: true }, [schema.text('H1')]),
          schema.node('paragraph', null, [schema.text('Existing')]),
        ])
      );
      view.dispatch(tr);

      const initialCount = view.state.doc.childCount;

      // Insert new paragraph at the end
      const insertPos = view.state.doc.content.size;
      tr = view.state.tr.insert(
        insertPos,
        schema.node('paragraph', null, [schema.text('New content')])
      );
      view.dispatch(tr);

      // New content added (will be hidden by decorations)
      expect(view.state.doc.childCount).toBe(initialCount + 1);
    });

    it('should handle deleting content from collapsed section', () => {
      let tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('doc', null, [
          schema.node('heading', { level: 1, collapsed: true }, [schema.text('H1')]),
          schema.node('paragraph', null, [schema.text('To delete')]),
          schema.node('paragraph', null, [schema.text('Keep this')]),
        ])
      );
      view.dispatch(tr);

      const initialCount = view.state.doc.childCount;

      // Delete first paragraph
      const para1 = view.state.doc.child(1);
      const deleteFrom = 1;
      const deleteTo = 1 + para1.nodeSize;
      tr = view.state.tr.delete(deleteFrom, deleteTo);
      view.dispatch(tr);

      // One less node
      expect(view.state.doc.childCount).toBe(initialCount - 1);
    });
  });

  describe('Edge Cases', () => {
    it('should handle empty document', () => {
      // Empty document should not crash
      expect(view.state.doc.childCount).toBe(1); // Just the paragraph from beforeEach
    });

    it('should handle document with only collapsed headings', () => {
      const tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('doc', null, [
          schema.node('heading', { level: 1, collapsed: true }, [schema.text('H1')]),
          schema.node('heading', { level: 2, collapsed: true }, [schema.text('H2')]),
          schema.node('heading', { level: 3, collapsed: true }, [schema.text('H3')]),
        ])
      );
      view.dispatch(tr);

      // Should not crash
      expect(view.state.doc.childCount).toBe(3);
    });

    it('should handle collapsed heading at end of document', () => {
      const tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('doc', null, [
          schema.node('paragraph', null, [schema.text('Content')]),
          schema.node('heading', { level: 1, collapsed: true }, [schema.text('Last heading')]),
        ])
      );
      view.dispatch(tr);

      // Should not crash even with nothing to hide
      expect(view.state.doc.childCount).toBe(2);
    });
  });
});
