/**
 * Import Service - Mark Preservation Tests
 *
 * Tests that bold/code/italic marks survive the full import pipeline,
 * including the wikilink resolution pass that reads CRDT content back
 * to ProseMirror JSON and re-writes it.
 *
 * Bug: The private yFragmentToProsemirrorJson method used toString()
 * (which includes XML formatting tags as literal text) instead of
 * toDelta() (which properly extracts formatting attributes).
 */

import * as Y from 'yjs';
import {
  markdownToProsemirrorWithMetadata,
  prosemirrorJsonToYXmlFragment,
  xmlFragmentToJson,
  type ProseMirrorNode,
} from '@notecove/shared';
import { prosemirrorToMarkdown } from '@notecove/shared';

describe('Import Service: mark preservation during wikilink resolution', () => {
  /**
   * Simulate the import service's wikilink resolution pass:
   * 1. Parse markdown to ProseMirror JSON
   * 2. Write to Yjs XmlFragment
   * 3. Read back to ProseMirror JSON (this is where the bug was)
   * 4. Write back to Yjs XmlFragment
   * 5. Read final content and verify marks are preserved
   */
  function simulateImportWithWikilinkResolution(markdown: string): {
    finalMarkdown: string;
    finalJson: ReturnType<typeof xmlFragmentToJson>;
  } {
    // Step 1-2: Import markdown into Yjs (same as ImportService.createNote)
    const { doc: pmJson } = markdownToProsemirrorWithMetadata(markdown);
    const yDoc = new Y.Doc();
    const fragment = yDoc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(pmJson, fragment);

    // Step 3: Read back to ProseMirror JSON (wikilink resolution pass)
    // This uses xmlFragmentToJson (the fix) instead of the buggy yFragmentToProsemirrorJson
    const roundtrippedJson = xmlFragmentToJson(fragment);

    // Step 4: Write back to Yjs (simulating the wikilink resolution re-write)
    yDoc.transact(() => {
      while (fragment.length > 0) {
        fragment.delete(0, 1);
      }
    });
    prosemirrorJsonToYXmlFragment(roundtrippedJson as unknown as ProseMirrorNode, fragment);

    // Step 5: Read final content
    const finalJson = xmlFragmentToJson(fragment);
    const finalMarkdown = prosemirrorToMarkdown(
      finalJson as Parameters<typeof prosemirrorToMarkdown>[0]
    );

    return { finalMarkdown, finalJson };
  }

  /**
   * Simulate the OLD buggy behavior using toString() + getAttributes()
   * to prove the bug exists.
   */
  function buggyYFragmentToProsemirrorJson(fragment: Y.XmlFragment): ProseMirrorNode {
    const convertNode = (node: Y.XmlElement | Y.XmlText): unknown => {
      if (node instanceof Y.XmlText) {
        const text = node.toString() as string; // BUG: includes <bold> tags
        const marks: unknown[] = [];
        const attrs = node.getAttributes(); // BUG: per-node attrs, not per-delta
        if (attrs['bold']) marks.push({ type: 'bold' });
        if (attrs['italic']) marks.push({ type: 'italic' });
        if (attrs['code']) marks.push({ type: 'code' });
        return marks.length > 0 ? { type: 'text', text, marks } : { type: 'text', text };
      }
      const type = node.nodeName;
      const attrs = node.getAttributes();
      const content: unknown[] = [];
      node.forEach((child) => {
        content.push(convertNode(child));
      });
      const result: Record<string, unknown> = { type };
      if (Object.keys(attrs).length > 0) result['attrs'] = attrs;
      if (content.length > 0) result['content'] = content;
      return result;
    };

    const content: unknown[] = [];
    fragment.forEach((node) => {
      content.push(convertNode(node));
    });
    return { type: 'doc', content } as ProseMirrorNode;
  }

  it('should preserve bold marks after roundtrip through Yjs (buggy path fails)', () => {
    const markdown = '# Test\n\n**bold text** and normal text';

    // Create Yjs content
    const { doc: pmJson } = markdownToProsemirrorWithMetadata(markdown);
    const yDoc = new Y.Doc();
    const fragment = yDoc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(pmJson, fragment);

    // Read back with the BUGGY method
    const buggyJson = buggyYFragmentToProsemirrorJson(fragment);
    const buggyMarkdown = prosemirrorToMarkdown(
      buggyJson as Parameters<typeof prosemirrorToMarkdown>[0]
    );

    // The buggy method produces <bold> tags as literal text
    expect(buggyMarkdown).toContain('<bold>');

    // Read back with the CORRECT method
    const correctJson = xmlFragmentToJson(fragment);
    const correctMarkdown = prosemirrorToMarkdown(
      correctJson as Parameters<typeof prosemirrorToMarkdown>[0]
    );

    // The correct method preserves **bold** marks
    expect(correctMarkdown).toContain('**bold text**');
    expect(correctMarkdown).not.toContain('<bold>');
  });

  it('should preserve code marks after roundtrip through Yjs (buggy path fails)', () => {
    const markdown = '# Test\n\n`code text` and normal text';

    const { doc: pmJson } = markdownToProsemirrorWithMetadata(markdown);
    const yDoc = new Y.Doc();
    const fragment = yDoc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(pmJson, fragment);

    // Buggy method produces <code> tags as literal text
    const buggyJson = buggyYFragmentToProsemirrorJson(fragment);
    const buggyMarkdown = prosemirrorToMarkdown(
      buggyJson as Parameters<typeof prosemirrorToMarkdown>[0]
    );
    expect(buggyMarkdown).toContain('<code>');

    // Correct method preserves `code` marks
    const correctJson = xmlFragmentToJson(fragment);
    const correctMarkdown = prosemirrorToMarkdown(
      correctJson as Parameters<typeof prosemirrorToMarkdown>[0]
    );
    expect(correctMarkdown).toContain('`code text`');
    expect(correctMarkdown).not.toContain('<code>');
  });

  it('should preserve all mark types after full import+resolution simulation', () => {
    const markdown = [
      '# Feature Doc',
      '',
      '**Bold text** and `code text` and *italic text* here.',
      '',
      'Task link: [[T:abc123|My Task]]',
      '',
      'More **bold** content.',
    ].join('\n');

    const { finalMarkdown } = simulateImportWithWikilinkResolution(markdown);

    expect(finalMarkdown).toContain('**Bold text**');
    expect(finalMarkdown).toContain('`code text`');
    expect(finalMarkdown).toContain('*italic text*');
    expect(finalMarkdown).toContain('**bold**');
    expect(finalMarkdown).not.toContain('<bold>');
    expect(finalMarkdown).not.toContain('<code>');
    expect(finalMarkdown).not.toContain('<italic>');
  });
});
