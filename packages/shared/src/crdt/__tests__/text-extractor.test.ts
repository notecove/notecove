/**
 * Text Extraction Tests
 *
 * Tests for extracting plain text and snippets from Yjs documents.
 */

import * as Y from 'yjs';
import {
  extractTextFromFragment,
  extractSnippet,
  extractTextAndSnippet,
} from '../text-extractor.js';

describe('extractTextFromFragment', () => {
  it('should separate paragraphs with newlines', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('test');

    const p1 = new Y.XmlElement('paragraph');
    p1.insert(0, [new Y.XmlText('First paragraph')]);

    const p2 = new Y.XmlElement('paragraph');
    p2.insert(0, [new Y.XmlText('Second paragraph')]);

    const p3 = new Y.XmlElement('paragraph');
    p3.insert(0, [new Y.XmlText('Third paragraph')]);

    fragment.insert(0, [p1, p2, p3]);

    const text = extractTextFromFragment(fragment);
    expect(text).toBe('First paragraph\nSecond paragraph\nThird paragraph');
  });

  it('should separate headings with newlines', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('test');

    const h1 = new Y.XmlElement('heading');
    h1.insert(0, [new Y.XmlText('Main Title')]);

    const p = new Y.XmlElement('paragraph');
    p.insert(0, [new Y.XmlText('Some content')]);

    fragment.insert(0, [h1, p]);

    const text = extractTextFromFragment(fragment);
    expect(text).toBe('Main Title\nSome content');
  });

  it('should preserve internal newlines in code blocks', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('test');

    const p = new Y.XmlElement('paragraph');
    p.insert(0, [new Y.XmlText('Before code')]);

    const code = new Y.XmlElement('codeBlock');
    code.insert(0, [new Y.XmlText('line 1\nline 2\nline 3')]);

    const p2 = new Y.XmlElement('paragraph');
    p2.insert(0, [new Y.XmlText('After code')]);

    fragment.insert(0, [p, code, p2]);

    const text = extractTextFromFragment(fragment);
    expect(text).toBe('Before code\nline 1\nline 2\nline 3\nAfter code');
  });

  it('should handle nested elements (bold, italic, etc.)', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('test');

    const p = new Y.XmlElement('paragraph');
    const text1 = new Y.XmlText('Hello ');
    const bold = new Y.XmlElement('bold');
    bold.insert(0, [new Y.XmlText('world')]);
    const text2 = new Y.XmlText('!');
    p.insert(0, [text1, bold, text2]);

    fragment.insert(0, [p]);

    const text = extractTextFromFragment(fragment);
    expect(text).toBe('Hello world!');
  });

  it('should handle empty fragment', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('test');

    const text = extractTextFromFragment(fragment);
    expect(text).toBe('');
  });

  it('should handle empty paragraphs', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('test');

    const p1 = new Y.XmlElement('paragraph');
    p1.insert(0, [new Y.XmlText('First')]);

    const p2 = new Y.XmlElement('paragraph');
    // Empty paragraph

    const p3 = new Y.XmlElement('paragraph');
    p3.insert(0, [new Y.XmlText('Third')]);

    fragment.insert(0, [p1, p2, p3]);

    const text = extractTextFromFragment(fragment);
    expect(text).toBe('First\n\nThird');
  });

  it('should separate bullet list items with newlines', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('test');

    const bulletList = new Y.XmlElement('bulletList');

    const li1 = new Y.XmlElement('listItem');
    const p1 = new Y.XmlElement('paragraph');
    p1.insert(0, [new Y.XmlText('First item')]);
    li1.insert(0, [p1]);

    const li2 = new Y.XmlElement('listItem');
    const p2 = new Y.XmlElement('paragraph');
    p2.insert(0, [new Y.XmlText('Second item')]);
    li2.insert(0, [p2]);

    const li3 = new Y.XmlElement('listItem');
    const p3 = new Y.XmlElement('paragraph');
    p3.insert(0, [new Y.XmlText('Third item')]);
    li3.insert(0, [p3]);

    bulletList.insert(0, [li1, li2, li3]);
    fragment.insert(0, [bulletList]);

    const text = extractTextFromFragment(fragment);
    expect(text).toBe('First item\nSecond item\nThird item');
  });

  it('should separate ordered list items with newlines', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('test');

    const orderedList = new Y.XmlElement('orderedList');

    const li1 = new Y.XmlElement('listItem');
    const p1 = new Y.XmlElement('paragraph');
    p1.insert(0, [new Y.XmlText('Step one')]);
    li1.insert(0, [p1]);

    const li2 = new Y.XmlElement('listItem');
    const p2 = new Y.XmlElement('paragraph');
    p2.insert(0, [new Y.XmlText('Step two')]);
    li2.insert(0, [p2]);

    orderedList.insert(0, [li1, li2]);
    fragment.insert(0, [orderedList]);

    const text = extractTextFromFragment(fragment);
    expect(text).toBe('Step one\nStep two');
  });

  it('should not include next list item text in tags from previous item', () => {
    // Regression test: bullet list where a tag appears at the end of one item
    // followed by a time-like string at the start of the next item.
    // Bug: "10:30-11:00 — Drew #monthly" + "11:30-11:55 ..." produced "#monthly11"
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('test');

    const bulletList = new Y.XmlElement('bulletList');

    const items = [
      '10:00-10:30 — hold',
      '10:30-11:00 — Drew #monthly',
      '11:30-11:55 — Drew / Tobias #monthly',
      '12:00-13:00 — Lunch',
    ];

    items.forEach((text) => {
      const li = new Y.XmlElement('listItem');
      const p = new Y.XmlElement('paragraph');
      p.insert(0, [new Y.XmlText(text)]);
      li.insert(0, [p]);
      bulletList.insert(bulletList.length, [li]);
    });

    fragment.insert(0, [bulletList]);

    const fullText = extractTextFromFragment(fragment);
    // Each item must be on its own line — no cross-item concatenation
    expect(fullText).toBe(
      '10:00-10:30 — hold\n10:30-11:00 — Drew #monthly\n11:30-11:55 — Drew / Tobias #monthly\n12:00-13:00 — Lunch'
    );
    // Tags must not bleed into adjacent items
    expect(fullText).not.toContain('#monthly11');
    expect(fullText).not.toContain('#monthly12');
  });

  it('should separate blockquote paragraphs with newlines', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('test');

    const blockquote = new Y.XmlElement('blockquote');
    const p1 = new Y.XmlElement('paragraph');
    p1.insert(0, [new Y.XmlText('Quoted line one')]);
    const p2 = new Y.XmlElement('paragraph');
    p2.insert(0, [new Y.XmlText('Quoted line two')]);
    blockquote.insert(0, [p1, p2]);
    fragment.insert(0, [blockquote]);

    const text = extractTextFromFragment(fragment);
    expect(text).toBe('Quoted line one\nQuoted line two');
  });

  it('should handle task list items', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('test');

    const task1 = new Y.XmlElement('taskItem');
    task1.insert(0, [new Y.XmlText('Buy groceries')]);

    const task2 = new Y.XmlElement('taskItem');
    task2.insert(0, [new Y.XmlText('Walk the dog')]);

    fragment.insert(0, [task1, task2]);

    const text = extractTextFromFragment(fragment);
    expect(text).toBe('Buy groceries\nWalk the dog');
  });

  it('should handle top-level XmlText nodes', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('test');

    // Add XmlText directly to fragment (not wrapped in element)
    const text1 = new Y.XmlText('First line');
    const text2 = new Y.XmlText('Second line');

    fragment.insert(0, [text1, text2]);

    const text = extractTextFromFragment(fragment);
    expect(text).toBe('First line\nSecond line');
  });

  it('should emit placeholder for notecoveImage atom nodes', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('test');

    const h1 = new Y.XmlElement('heading');
    h1.insert(0, [new Y.XmlText('Title')]);

    const img = new Y.XmlElement('notecoveImage');
    img.setAttribute('imageId', 'abc123');

    fragment.insert(0, [h1, img]);

    const text = extractTextFromFragment(fragment);
    expect(text).toBe('Title\n[image]');
  });

  it('should emit placeholder for notecovePdf atom nodes', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('test');

    const h1 = new Y.XmlElement('heading');
    h1.insert(0, [new Y.XmlText('Title')]);

    const pdf = new Y.XmlElement('notecovePdf');
    pdf.setAttribute('attachmentId', 'pdf123');

    fragment.insert(0, [h1, pdf]);

    const text = extractTextFromFragment(fragment);
    expect(text).toBe('Title\n[pdf]');
  });

  it('should emit placeholder for notecoveVideo atom nodes', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('test');

    const h1 = new Y.XmlElement('heading');
    h1.insert(0, [new Y.XmlText('Title')]);

    const video = new Y.XmlElement('notecoveVideo');
    video.setAttribute('attachmentId', 'vid123');

    fragment.insert(0, [h1, video]);

    const text = extractTextFromFragment(fragment);
    expect(text).toBe('Title\n[video]');
  });

  it('should emit placeholder for oembedUnfurl atom nodes', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('test');

    const h1 = new Y.XmlElement('heading');
    h1.insert(0, [new Y.XmlText('Title')]);

    const embed = new Y.XmlElement('oembedUnfurl');
    embed.setAttribute('url', 'https://example.com');

    fragment.insert(0, [h1, embed]);

    const text = extractTextFromFragment(fragment);
    expect(text).toBe('Title\n[embed]');
  });

  it('should produce non-empty contentPreview for attachment-only body', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('test');

    const h1 = new Y.XmlElement('heading');
    h1.insert(0, [new Y.XmlText('Task Title')]);

    const img = new Y.XmlElement('notecoveImage');
    img.setAttribute('imageId', 'img456');

    fragment.insert(0, [h1, img]);

    const { contentPreview } = extractTextAndSnippet(fragment, 200);
    expect(contentPreview).toBe('[image]');
    expect(contentPreview.trim()).not.toBe('');
  });

  it('should handle mixed text and attachment nodes', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('test');

    const p1 = new Y.XmlElement('paragraph');
    p1.insert(0, [new Y.XmlText('Some text')]);

    const img = new Y.XmlElement('notecoveImage');

    const p2 = new Y.XmlElement('paragraph');
    p2.insert(0, [new Y.XmlText('More text')]);

    fragment.insert(0, [p1, img, p2]);

    const text = extractTextFromFragment(fragment);
    expect(text).toBe('Some text\n[image]\nMore text');
  });

  it('should handle mixed XmlElement and XmlText nodes', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('test');

    const p = new Y.XmlElement('paragraph');
    p.insert(0, [new Y.XmlText('Paragraph text')]);

    const directText = new Y.XmlText('Direct text');

    fragment.insert(0, [p, directText]);

    const text = extractTextFromFragment(fragment);
    expect(text).toBe('Paragraph text\nDirect text');
  });
});

describe('extractSnippet', () => {
  it('should skip first line (title) and return rest', () => {
    const text = 'Title Line\nFirst content line\nSecond content line';
    const snippet = extractSnippet(text, 200);
    expect(snippet).toBe('First content line\nSecond content line');
  });

  it('should skip empty lines after title', () => {
    const text = 'Title Line\n\n\nActual content here';
    const snippet = extractSnippet(text, 200);
    expect(snippet).toBe('Actual content here');
  });

  it('should limit snippet length', () => {
    const text = 'Title\nThis is a very long content line that should be truncated';
    const snippet = extractSnippet(text, 20);
    expect(snippet).toBe('This is a very long ');
  });

  it('should return empty for single line (title only)', () => {
    const text = 'Just a title';
    const snippet = extractSnippet(text, 200);
    expect(snippet).toBe('');
  });

  it('should return empty for title with only empty lines after', () => {
    const text = 'Title\n\n\n   \n';
    const snippet = extractSnippet(text, 200);
    expect(snippet).toBe('');
  });

  it('should handle text with no newlines', () => {
    const text = 'Single line of text';
    const snippet = extractSnippet(text, 200);
    expect(snippet).toBe('');
  });

  it('should collapse multiple empty lines in snippet', () => {
    const text = 'Title\nFirst line\n\n\nSecond line';
    const snippet = extractSnippet(text, 200);
    expect(snippet).toBe('First line\nSecond line');
  });

  it('should replace task links [[T:id|title]] with title text', () => {
    const text = 'Title\nSee [[T:7zjn42r72k7cgzy589m7jy7f7f|Fix login bug]] for details';
    const snippet = extractSnippet(text, 200);
    expect(snippet).toBe('See Fix login bug for details');
  });

  it('should replace note links [[id|title]] with title text', () => {
    const text = 'Title\nCheck [[550e8400-e29b-41d4-a716-446655440000|My Note]] out';
    const snippet = extractSnippet(text, 200);
    expect(snippet).toBe('Check My Note out');
  });

  it('should replace multiple links in snippet', () => {
    const text =
      'Title\n[[T:7zjn42r72k7cgzy589m7jy7f7f|Task A]] and [[550e8400-e29b-41d4-a716-446655440000|Note B]]';
    const snippet = extractSnippet(text, 200);
    expect(snippet).toBe('Task A and Note B');
  });

  it('should replace [[N:id|title]] note links with title text', () => {
    const text = 'Title\nCheck [[N:550e8400-e29b-41d4-a716-446655440000|My Note]] out';
    const snippet = extractSnippet(text, 200);
    expect(snippet).toBe('Check My Note out');
  });

  it('should replace [[n:id|title]] note links (lowercase prefix) with title text', () => {
    const text = 'Title\nSee [[n:01jf2b3c4d5e6f7g8h9i0j1k2m|Another Note]] here';
    const snippet = extractSnippet(text, 200);
    expect(snippet).toBe('See Another Note here');
  });

  it('should replace [[N:id|title]] alongside other link types', () => {
    const text =
      'Title\n[[T:7zjn42r72k7cgzy589m7jy7f7f|Task A]] and [[N:550e8400-e29b-41d4-a716-446655440000|Note B]]';
    const snippet = extractSnippet(text, 200);
    expect(snippet).toBe('Task A and Note B');
  });

  it('should replace folder links [[F:id|path]] with path text', () => {
    const text = 'Title\nSee [[F:ctw05knh008hm1b92cyevmd8az|Claude/my-feature]] here';
    const snippet = extractSnippet(text, 200);
    expect(snippet).toBe('See Claude/my-feature here');
  });

  it('should replace [[f:id|path]] folder links (lowercase prefix) with path text', () => {
    const text = 'Title\nFiles in [[f:ctw05knh008hm1b92cyevmd8az|Work/Projects]]';
    const snippet = extractSnippet(text, 200);
    expect(snippet).toBe('Files in Work/Projects');
  });

  it('should replace note links with heading anchors [[id#h_abc|title]] with title text', () => {
    const text =
      'Title\nSee [[550e8400-e29b-41d4-a716-446655440000#h_ab1cd2ef|Section Title]] for more';
    const snippet = extractSnippet(text, 200);
    expect(snippet).toBe('See Section Title for more');
  });

  it('should replace same-note heading links [[#h_abc|title]] with title text', () => {
    const text = 'Title\nJump to [[#h_ab1cd2ef|My Heading]] now';
    const snippet = extractSnippet(text, 200);
    expect(snippet).toBe('Jump to My Heading now');
  });

  it('should replace all link types in a mixed snippet', () => {
    const text =
      'Title\n[[T:7zjn42r72k7cgzy589m7jy7f7f|Task A]], [[550e8400-e29b-41d4-a716-446655440000|Note B]], [[N:01jf2b3c4d5e6f7g8h9i0j1k2m|Note C]], [[F:ctw05knh008hm1b92cyevmd8az|Folder D]]';
    const snippet = extractSnippet(text, 200);
    expect(snippet).toBe('Task A, Note B, Note C, Folder D');
  });

  it('should not skip first line when skipTitle is false (task content)', () => {
    const text = '[[550e8400-e29b-41d4-a716-446655440000|Some Note]]';
    const snippet = extractSnippet(text, 200, false);
    expect(snippet).toBe('Some Note');
  });

  it('should return all lines when skipTitle is false', () => {
    const text = 'First line\nSecond line\nThird line';
    const snippet = extractSnippet(text, 200, false);
    expect(snippet).toBe('First line\nSecond line\nThird line');
  });

  it('should still filter empty lines when skipTitle is false', () => {
    const text = '\n\nActual content\n\nMore content';
    const snippet = extractSnippet(text, 200, false);
    expect(snippet).toBe('Actual content\nMore content');
  });
});

describe('extractTextAndSnippet', () => {
  it('should return both contentText and contentPreview', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('test');

    const h1 = new Y.XmlElement('heading');
    h1.insert(0, [new Y.XmlText('Document Title')]);

    const p1 = new Y.XmlElement('paragraph');
    p1.insert(0, [new Y.XmlText('First paragraph of content.')]);

    const p2 = new Y.XmlElement('paragraph');
    p2.insert(0, [new Y.XmlText('Second paragraph.')]);

    fragment.insert(0, [h1, p1, p2]);

    const { contentText, contentPreview } = extractTextAndSnippet(fragment, 200);

    expect(contentText).toBe('Document Title\nFirst paragraph of content.\nSecond paragraph.');
    expect(contentPreview).toBe('First paragraph of content.\nSecond paragraph.');
  });

  it('should not skip first line for task content (skipTitle=false)', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('test');

    // Task content: no title in fragment, just body
    const p1 = new Y.XmlElement('paragraph');
    p1.insert(0, [new Y.XmlText('Only body line')]);

    fragment.insert(0, [p1]);

    const { contentPreview } = extractTextAndSnippet(fragment, 200, false);
    expect(contentPreview).toBe('Only body line');
  });

  it('should handle document with empty paragraphs between content', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('test');

    const h1 = new Y.XmlElement('heading');
    h1.insert(0, [new Y.XmlText('Title')]);

    const empty = new Y.XmlElement('paragraph');

    const p = new Y.XmlElement('paragraph');
    p.insert(0, [new Y.XmlText('Content after empty paragraph')]);

    fragment.insert(0, [h1, empty, p]);

    const { contentPreview } = extractTextAndSnippet(fragment, 200);
    expect(contentPreview).toBe('Content after empty paragraph');
  });
});
