/**
 * @jest-environment jsdom
 *
 * iOS Heading Link Navigation E2E Tests
 *
 * Tests that verify same-note heading links navigate to the correct heading,
 * not to themselves.
 */

import { EditorState } from '@tiptap/pm/state';
import { EditorView } from '@tiptap/pm/view';
import { Schema } from '@tiptap/pm/model';
import { getSchema } from '@tiptap/core';
import { StarterKit } from '@tiptap/starter-kit';
import { CollapsibleHeading } from '../extensions/ios-collapsible-heading';
import { generateHeadingId } from '../utils/heading-extractor';

describe('iOS Heading Link Navigation E2E', () => {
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

  describe('Same-Note Heading Link Navigation', () => {
    it('should create distinct heading IDs for different headings', () => {
      const heading1Id = generateHeadingId();
      const heading2Id = generateHeadingId();
      const heading3Id = generateHeadingId();

      // Verify IDs are unique
      expect(heading1Id).not.toBe(heading2Id);
      expect(heading2Id).not.toBe(heading3Id);
      expect(heading1Id).not.toBe(heading3Id);

      // Create a document with multiple headings and a link
      const tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('doc', null, [
          schema.node('heading', { level: 1, id: heading1Id }, [schema.text('First Heading')]),
          schema.node('paragraph', null, [schema.text('Some content')]),
          schema.node('heading', { level: 2, id: heading2Id }, [schema.text('Second Heading')]),
          schema.node('paragraph', null, [schema.text(`Link to second: [[#${heading2Id}]]`)]),
          schema.node('heading', { level: 2, id: heading3Id }, [schema.text('Third Heading')]),
        ])
      );
      view.dispatch(tr);

      // Verify all headings have correct IDs in DOM
      const h1 = view.dom.querySelector('h1');
      const h2s = view.dom.querySelectorAll('h2');

      expect(h1?.getAttribute('data-heading-id')).toBe(heading1Id);
      expect(h2s[0]?.getAttribute('data-heading-id')).toBe(heading2Id);
      expect(h2s[1]?.getAttribute('data-heading-id')).toBe(heading3Id);

      // Verify querySelector can find each heading uniquely
      const foundH1 = view.dom.querySelector(`[data-heading-id="${heading1Id}"]`);
      const foundH2 = view.dom.querySelector(`[data-heading-id="${heading2Id}"]`);
      const foundH3 = view.dom.querySelector(`[data-heading-id="${heading3Id}"]`);

      expect(foundH1?.textContent).toBe('First Heading');
      expect(foundH2?.textContent).toBe('Second Heading');
      expect(foundH3?.textContent).toBe('Third Heading');
    });

    it('should extract correct heading ID from [[#h_id]] link text', () => {
      const targetHeadingId = generateHeadingId();

      // Create a document with a link
      const tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('doc', null, [
          schema.node('heading', { level: 1, id: generateHeadingId() }, [
            schema.text('Current Section'),
          ]),
          schema.node('paragraph', null, [schema.text(`Link: [[#${targetHeadingId}]]`)]),
          schema.node('heading', { level: 2, id: targetHeadingId }, [
            schema.text('Target Section'),
          ]),
        ])
      );
      view.dispatch(tr);

      // Find the link text in the paragraph
      const paragraph = view.state.doc.child(1);
      const linkText = paragraph.textContent;

      // Extract heading ID from link
      const linkPattern = /\[\[#(h_[A-Za-z0-9_-]{8})\]\]/;
      const match = linkPattern.exec(linkText);

      expect(match).not.toBeNull();
      expect(match![1]).toBe(targetHeadingId);

      // Verify the target heading exists and can be found
      const targetElement = view.dom.querySelector(`[data-heading-id="${targetHeadingId}"]`);
      expect(targetElement).not.toBeNull();
      expect(targetElement?.textContent).toBe('Target Section');
    });

    it('should not confuse heading that contains the link with the link target', () => {
      const containingHeadingId = generateHeadingId();
      const targetHeadingId = generateHeadingId();

      // Create a document where a heading contains a link to another heading
      const tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('doc', null, [
          schema.node('heading', { level: 1, id: containingHeadingId }, [
            schema.text(`See [[#${targetHeadingId}]]`),
          ]),
          schema.node('paragraph', null, [schema.text('Some content')]),
          schema.node('heading', { level: 2, id: targetHeadingId }, [
            schema.text('Target Section'),
          ]),
        ])
      );
      view.dispatch(tr);

      // Verify both headings exist with different IDs
      const containingHeading = view.dom.querySelector(
        `[data-heading-id="${containingHeadingId}"]`
      );
      const targetHeading = view.dom.querySelector(`[data-heading-id="${targetHeadingId}"]`);

      expect(containingHeading).not.toBeNull();
      expect(targetHeading).not.toBeNull();
      expect(containingHeadingId).not.toBe(targetHeadingId);

      // The containing heading should have the link text
      expect(containingHeading?.textContent).toContain(`[[#${targetHeadingId}]]`);

      // The target heading should be findable and distinct
      expect(targetHeading?.textContent).toBe('Target Section');
    });

    it('should handle multiple links to the same heading', () => {
      const targetHeadingId = generateHeadingId();

      const tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('doc', null, [
          schema.node('paragraph', null, [schema.text(`First link: [[#${targetHeadingId}]]`)]),
          schema.node('paragraph', null, [schema.text(`Second link: [[#${targetHeadingId}]]`)]),
          schema.node('heading', { level: 1, id: targetHeadingId }, [schema.text('Target')]),
        ])
      );
      view.dispatch(tr);

      // Verify there's only one heading with this ID
      const headings = view.dom.querySelectorAll(`[data-heading-id="${targetHeadingId}"]`);
      expect(headings.length).toBe(1);
      expect(headings[0].textContent).toBe('Target');
    });

    it('should preserve heading IDs when editing heading text', () => {
      const headingId = generateHeadingId();

      // Create heading
      let tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        schema.node('heading', { level: 1, id: headingId }, [schema.text('Original Text')])
      );
      view.dispatch(tr);

      // Verify initial ID
      let heading = view.dom.querySelector('h1');
      expect(heading?.getAttribute('data-heading-id')).toBe(headingId);

      // Edit the heading text
      tr = view.state.tr.insertText('Modified ', 1);
      view.dispatch(tr);

      // Verify ID is preserved
      heading = view.dom.querySelector('h1');
      expect(heading?.getAttribute('data-heading-id')).toBe(headingId);
      expect(heading?.textContent).toBe('Modified Original Text');
    });
  });

  describe('querySelector Specificity', () => {
    it('should find actual heading element, not link widget', () => {
      const headingId = generateHeadingId();

      // Simulate the bug: both a link widget and a heading have the same data-heading-id
      const container = document.createElement('div');

      // Create a link widget (SPAN with data-heading-id)
      const linkWidget = document.createElement('span');
      linkWidget.className = 'inter-note-link';
      linkWidget.setAttribute('data-heading-id', headingId);
      linkWidget.textContent = `[[#Target Heading]]`;
      container.appendChild(linkWidget);

      // Create the actual heading (H1 with data-heading-id)
      const actualHeading = document.createElement('h1');
      actualHeading.setAttribute('data-heading-id', headingId);
      actualHeading.textContent = 'Target Heading';
      container.appendChild(actualHeading);

      document.body.appendChild(container);

      // BUG: Generic selector finds the link widget first
      const buggyQuery = container.querySelector(`[data-heading-id="${headingId}"]`);
      expect(buggyQuery?.tagName).toBe('SPAN'); // Wrong!

      // FIX: Specific selector finds the actual heading
      const fixedQuery = container.querySelector(
        `h1[data-heading-id="${headingId}"], h2[data-heading-id="${headingId}"], h3[data-heading-id="${headingId}"]`
      );
      expect(fixedQuery?.tagName).toBe('H1'); // Correct!
      expect(fixedQuery?.textContent).toBe('Target Heading');

      document.body.removeChild(container);
    });

    it('should work with all heading levels', () => {
      const h1Id = generateHeadingId();
      const h2Id = generateHeadingId();
      const h3Id = generateHeadingId();

      const container = document.createElement('div');

      // Create link widgets for all heading levels
      ['h1', 'h2', 'h3'].forEach((level, i) => {
        const link = document.createElement('span');
        link.setAttribute('data-heading-id', [h1Id, h2Id, h3Id][i]);
        link.textContent = `[[#${level} heading]]`;
        container.appendChild(link);
      });

      // Create actual headings
      const h1 = document.createElement('h1');
      h1.setAttribute('data-heading-id', h1Id);
      h1.textContent = 'H1 Heading';
      container.appendChild(h1);

      const h2 = document.createElement('h2');
      h2.setAttribute('data-heading-id', h2Id);
      h2.textContent = 'H2 Heading';
      container.appendChild(h2);

      const h3 = document.createElement('h3');
      h3.setAttribute('data-heading-id', h3Id);
      h3.textContent = 'H3 Heading';
      container.appendChild(h3);

      document.body.appendChild(container);

      // Verify fixed query works for all levels
      const foundH1 = container.querySelector(
        `h1[data-heading-id="${h1Id}"], h2[data-heading-id="${h1Id}"], h3[data-heading-id="${h1Id}"]`
      );
      const foundH2 = container.querySelector(
        `h1[data-heading-id="${h2Id}"], h2[data-heading-id="${h2Id}"], h3[data-heading-id="${h2Id}"]`
      );
      const foundH3 = container.querySelector(
        `h1[data-heading-id="${h3Id}"], h2[data-heading-id="${h3Id}"], h3[data-heading-id="${h3Id}"]`
      );

      expect(foundH1?.tagName).toBe('H1');
      expect(foundH1?.textContent).toBe('H1 Heading');

      expect(foundH2?.tagName).toBe('H2');
      expect(foundH2?.textContent).toBe('H2 Heading');

      expect(foundH3?.tagName).toBe('H3');
      expect(foundH3?.textContent).toBe('H3 Heading');

      document.body.removeChild(container);
    });
  });

  describe('Link Pattern Parsing', () => {
    it('should parse [[#h_id]] format correctly', () => {
      const headingId = 'h_abc12xyz';
      const linkText = `[[#${headingId}]]`;

      // Pattern from ios-editor.ts
      const pattern = /\[\[(?:#(h_[A-Za-z0-9_-]{8}))?\]\]/gi;
      const match = pattern.exec(linkText);

      expect(match).not.toBeNull();
      expect(match![1]).toBe(headingId);
    });

    it('should parse [[note-id#h_id]] format correctly', () => {
      const noteId = '7zjn42r72k7cgzy589m7jy7f7f';
      const headingId = 'h_abc12xyz';
      const linkText = `[[${noteId}#${headingId}]]`;

      // Full pattern from link-extractor.ts
      const pattern =
        /\[\[(?:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-z]{26}|[A-Za-z0-9_-]{22}))?(?:#(h_[A-Za-z0-9_-]{8}))?\]\]/gi;
      const match = pattern.exec(linkText);

      expect(match).not.toBeNull();
      expect(match![1]).toBe(noteId);
      expect(match![2]).toBe(headingId);
    });

    it('should handle malformed heading IDs gracefully', () => {
      const badLinks = [
        '[[#]]', // Empty heading
        '[[#invalid]]', // Wrong format
        '[[#h_]]', // Incomplete ID
        '[[##h_abc12xyz]]', // Double hash
      ];

      const pattern =
        /\[\[(?:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-z]{26}|[A-Za-z0-9_-]{22}))?(?:#(h_[A-Za-z0-9_-]{8}))?\]\]/gi;

      for (const link of badLinks) {
        const match = pattern.exec(link);
        // Should either not match or match[2] should be undefined
        if (match) {
          expect(match[2]).toBeUndefined();
        }
      }
    });
  });
});
