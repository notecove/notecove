/**
 * Tests for InterNoteLink decoration handling
 *
 * Tests that decorations are properly managed during document edits,
 * specifically that widget decorations don't duplicate when typing.
 *
 * Bug: When typing in a note with checkboxes and wikilinks, each keystroke
 * caused the wikilink widget to visually duplicate.
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { InterNoteLink, clearNoteTitleCache } from '../InterNoteLink';
import { TriStateTaskItem } from '../TriStateTaskItem';
import { waitForCondition, flushPromises } from '../../../../__tests__/test-utils';

// Sample EntityId for testing - matches the LINK_PATTERN format
const TEST_UUID = '550e8400-e29b-41d4-a716-446655440000';
const TEST_UUID_2 = '660e8400-e29b-41d4-a716-446655440001';
const NEAR_MISS_NOTE_ID = 'rd811a679g0r4dtpa6b7rxdsnag'; // 27 chars — invalid length
const HEADING_ID = 'h_abcd1234';

// Mock window.electronAPI for InterNoteLink extension
const mockElectronAPI = {
  link: {
    searchNotesForAutocomplete: jest.fn().mockResolvedValue([
      { id: TEST_UUID, title: 'Test Note' },
      { id: TEST_UUID_2, title: 'Another Note' },
    ]),
    getHeadingsForNote: jest.fn().mockImplementation((noteId: string) => {
      if (noteId === TEST_UUID) {
        return Promise.resolve([{ id: HEADING_ID, text: 'Section One', level: 2 }]);
      }
      return Promise.resolve([]);
    }),
  },
  note: {
    getMetadata: jest.fn().mockImplementation((noteId: string) => {
      if (noteId === TEST_UUID) {
        return Promise.resolve({
          noteId: TEST_UUID,
          sdId: 'test-sd',
          title: 'Test Note',
          folderId: '',
          createdAt: Date.now(),
          modifiedAt: Date.now(),
          deleted: false,
        });
      } else if (noteId === TEST_UUID_2) {
        return Promise.resolve({
          noteId: TEST_UUID_2,
          sdId: 'test-sd',
          title: 'Another Note',
          folderId: '',
          createdAt: Date.now(),
          modifiedAt: Date.now(),
          deleted: false,
        });
      }
      return Promise.reject(new Error('Note not found'));
    }),
    findByIdPrefix: jest.fn().mockImplementation((partialId: string) => {
      if (partialId.startsWith('rd81')) {
        return Promise.resolve([
          {
            id: '7zjn42r72k7cgzy589m7jy7f7f',
            title: 'Suggested Note',
            sdId: 'test-sd',
            folderId: null,
            created: Date.now(),
            modified: Date.now(),
            deleted: false,
            pinned: false,
            contentPreview: '',
            contentText: '',
          },
        ]);
      }
      return Promise.resolve([]);
    }),
  },
};

if (!global.window) {
  // @ts-expect-error - mocking global
  global.window = {};
}
// @ts-expect-error - mocking electronAPI
global.window.electronAPI = mockElectronAPI;

describe('InterNoteLink Decoration Management', () => {
  let editor: Editor;

  beforeEach(() => {
    clearNoteTitleCache();
    jest.clearAllMocks();
  });

  afterEach(() => {
    if (editor) {
      editor.destroy();
    }
  });

  /**
   * Helper to count link widget elements in the DOM
   */
  function countLinkWidgets(): number {
    return editor.view.dom.querySelectorAll('.inter-note-link').length;
  }

  /**
   * Helper to type text at the current cursor position
   */
  function typeText(text: string) {
    editor.commands.insertContent(text);
  }

  describe('widget decoration count stability', () => {
    it('should have exactly one widget decoration per link after initial render', async () => {
      editor = new Editor({
        extensions: [
          StarterKit,
          InterNoteLink.configure({
            suggestion: { items: async () => [] },
          }),
        ],
        content: `<p>text [[${TEST_UUID}|Test Note]]</p>`,
      });

      // Wait for async title fetch
      await waitForCondition(() => countLinkWidgets() === 1);

      // Should have exactly 1 widget element
      expect(countLinkWidgets()).toBe(1);
    });

    it('should maintain one widget per link when typing before the link', async () => {
      editor = new Editor({
        extensions: [
          StarterKit,
          InterNoteLink.configure({
            suggestion: { items: async () => [] },
          }),
        ],
        content: `<p>sometext [[${TEST_UUID}|Test Note]]</p>`,
      });

      // Wait for async title fetch
      await waitForCondition(() => countLinkWidgets() === 1);

      // Position cursor at start of "sometext" (after paragraph open)
      editor.commands.setTextSelection(1);

      // Verify initial state: 1 widget
      expect(countLinkWidgets()).toBe(1);

      // Type a character
      typeText('a');
      await waitForCondition(() => countLinkWidgets() === 1);

      // Should still have exactly 1 widget
      expect(countLinkWidgets()).toBe(1);

      // Type another character
      typeText('b');
      await waitForCondition(() => countLinkWidgets() === 1);

      // Should still have exactly 1 widget
      expect(countLinkWidgets()).toBe(1);
    });

    it('should maintain one widget per link when typing in a task item before a link', async () => {
      // This is the exact repro scenario from the bug report:
      // # Repro Note
      // [ ] sometext
      // [ ] [[Repro Note]]
      // [[Repro Note]]
      //
      // Position cursor before "sometext" and type - link on another line duplicates

      editor = new Editor({
        extensions: [
          StarterKit,
          TriStateTaskItem,
          InterNoteLink.configure({
            suggestion: { items: async () => [] },
          }),
        ],
        content: '',
      });

      // Set content with task items and a link (simulating the repro scenario)
      // Using bulletList with taskItem children
      editor.commands.setContent(`
        <ul>
          <li data-type="taskItem" data-checked="unchecked"><p>sometext</p></li>
          <li data-type="taskItem" data-checked="unchecked"><p>[[${TEST_UUID}|Test Note]]</p></li>
        </ul>
        <p>[[${TEST_UUID}|Test Note]]</p>
      `);

      // Wait for async title fetch
      await waitForCondition(() => countLinkWidgets() === 2);

      // Should have 2 widgets (one for each link)
      expect(countLinkWidgets()).toBe(2);

      // Find position at start of "sometext" - need to navigate into the first task item's paragraph
      // Structure: doc > bulletList > taskItem > paragraph > text
      const doc = editor.state.doc;
      let targetPos = 1;

      // Find the text node containing "sometext"
      doc.descendants((node, pos) => {
        if (node.isText && node.text?.includes('sometext')) {
          targetPos = pos;
          return false;
        }
        return true;
      });

      // Position cursor at start of "sometext"
      editor.commands.setTextSelection(targetPos);

      // Type a character - this is where the bug manifests
      typeText('x');
      await waitForCondition(() => countLinkWidgets() === 2);

      // BUG: Without fix, this count would be > 2 due to widget duplication
      expect(countLinkWidgets()).toBe(2);

      // Type another character - each keystroke was adding more duplicates
      typeText('y');
      await waitForCondition(() => countLinkWidgets() === 2);

      // Should still have exactly 2 widgets
      expect(countLinkWidgets()).toBe(2);
    });

    it('should handle multiple links correctly when typing', async () => {
      editor = new Editor({
        extensions: [
          StarterKit,
          InterNoteLink.configure({
            suggestion: { items: async () => [] },
          }),
        ],
        content: `<p>text [[${TEST_UUID}|Test Note]] more [[${TEST_UUID_2}|Another Note]]</p>`,
      });

      // Wait for async title fetch
      await waitForCondition(() => countLinkWidgets() === 2);

      // Verify initial state: 2 widgets (one per link)
      expect(countLinkWidgets()).toBe(2);

      // Position cursor at start
      editor.commands.setTextSelection(1);

      // Type multiple characters
      typeText('abc');
      await waitForCondition(() => countLinkWidgets() === 2);

      // Should still have exactly 2 widget elements
      expect(countLinkWidgets()).toBe(2);
    });

    it('should render [[N:id|title]] note link alias as a decoration', async () => {
      editor = new Editor({
        extensions: [
          StarterKit,
          InterNoteLink.configure({
            suggestion: { items: async () => [] },
          }),
        ],
        content: `<p>text [[N:${TEST_UUID}|Test Note]]</p>`,
      });

      // Wait for async title fetch
      await waitForCondition(() => countLinkWidgets() === 1);

      expect(countLinkWidgets()).toBe(1);
    });

    it('should render [[N:id|title]] and [[id|title]] links in the same document', async () => {
      editor = new Editor({
        extensions: [
          StarterKit,
          InterNoteLink.configure({
            suggestion: { items: async () => [] },
          }),
        ],
        content: `<p>[[${TEST_UUID}|Test Note]] and [[N:${TEST_UUID_2}|Another Note]]</p>`,
      });

      // Wait for async title fetch
      await waitForCondition(() => countLinkWidgets() === 2);

      expect(countLinkWidgets()).toBe(2);
    });

    it('should fetch and display heading text for [[N:id#heading|title]] (GH #114)', async () => {
      editor = new Editor({
        extensions: [
          StarterKit,
          InterNoteLink.configure({
            suggestion: { items: async () => [] },
          }),
        ],
        content: `<p>text [[N:${TEST_UUID}#${HEADING_ID}|Test Note]]</p>`,
      });

      await waitForCondition(() => countLinkWidgets() === 1);
      await waitForCondition(
        () => editor.view.dom.querySelector('.inter-note-link')?.textContent !== '[[Test Note]]'
      );

      const widget = editor.view.dom.querySelector('.inter-note-link');
      expect(widget?.textContent).toBe('[[Test Note#Section One]]');
      expect(widget?.getAttribute('data-heading-id')).toBe(HEADING_ID);
    });

    it('marks the heading broken for [[N:id#heading|title]] when the heading is missing (GH #114)', async () => {
      editor = new Editor({
        extensions: [
          StarterKit,
          InterNoteLink.configure({
            suggestion: { items: async () => [] },
          }),
        ],
        content: `<p>text [[N:${TEST_UUID}#h_zzzzzzzz|Test Note]]</p>`,
      });

      await waitForCondition(
        () => editor.view.dom.querySelector('.inter-note-link-heading-broken') !== null
      );

      const widget = editor.view.dom.querySelector('.inter-note-link-heading-broken');
      expect(widget?.textContent).toBe('[[Test Note#[heading not found]]]');
    });

    it('should handle typing between consecutive links', async () => {
      editor = new Editor({
        extensions: [
          StarterKit,
          InterNoteLink.configure({
            suggestion: { items: async () => [] },
          }),
        ],
        content: `<p>[[${TEST_UUID}|Test Note]][[${TEST_UUID_2}|Another Note]]</p>`,
      });

      // Wait for async title fetch
      await waitForCondition(() => countLinkWidgets() === 2);

      // Verify initial state
      expect(countLinkWidgets()).toBe(2);

      // Find position between the two links (after first link)
      const linkLength = `[[${TEST_UUID}|Test Note]]`.length;
      const posAfterFirstLink = 1 + linkLength;
      editor.commands.setTextSelection(posAfterFirstLink);

      // Type a space between them
      typeText(' ');
      await waitForCondition(() => countLinkWidgets() === 2);

      // Should still have exactly 2 widgets
      expect(countLinkWidgets()).toBe(2);
    });
  });

  describe('Near-miss note link detection', () => {
    it('should render a near-miss warning for a bare link with invalid ID length', async () => {
      editor = new Editor({
        extensions: [StarterKit, InterNoteLink],
        content: `<p>See [[${NEAR_MISS_NOTE_ID}|My Note]]</p>`,
      });

      await flushPromises();

      const nearMissWidgets = editor.view.dom.querySelectorAll('.note-link-near-miss');
      expect(nearMissWidgets.length).toBe(1);
    });

    it('should render a near-miss warning for [[N:invalid-id|title]]', async () => {
      editor = new Editor({
        extensions: [StarterKit, InterNoteLink],
        content: `<p>See [[N:${NEAR_MISS_NOTE_ID}|My Note]]</p>`,
      });

      await flushPromises();

      const nearMissWidgets = editor.view.dom.querySelectorAll('.note-link-near-miss');
      expect(nearMissWidgets.length).toBe(1);
    });

    it('should have data-note-id attribute with the near-miss ID', async () => {
      editor = new Editor({
        extensions: [StarterKit, InterNoteLink],
        content: `<p>See [[${NEAR_MISS_NOTE_ID}|My Note]]</p>`,
      });

      await flushPromises();

      const widget = editor.view.dom.querySelector('.note-link-near-miss');
      expect(widget).not.toBeNull();
      expect(widget!.getAttribute('data-note-id')).toBe(NEAR_MISS_NOTE_ID);
    });
  });

  describe('title resolution for uncached notes', () => {
    it('replaces "Loading..." with the fetched title when the note is in the initial content', async () => {
      // Not prefetched (e.g. outside the autocomplete prefetch's result limit), so the
      // title must come from the async getMetadata fallback and trigger a re-render.
      editor = new Editor({
        extensions: [
          StarterKit,
          InterNoteLink.configure({
            suggestion: { items: async () => [] },
          }),
        ],
        content: `<p>see [[${TEST_UUID_2}|stale title]]</p>`,
      });

      await waitForCondition(
        () =>
          editor.view.dom
            .querySelector('.inter-note-link')
            ?.textContent?.includes('Another Note') === true
      );

      const widget = editor.view.dom.querySelector('.inter-note-link');
      expect(widget?.textContent).toContain('Another Note');
      expect(widget?.textContent).not.toContain('Loading...');
    });
  });

  describe('title resolution across editor instances (shared cache)', () => {
    function makeEditor(content: string): Editor {
      return new Editor({
        extensions: [
          StarterKit,
          InterNoteLink.configure({ suggestion: { items: async () => [] } }),
        ],
        content,
      });
    }

    function deferMetadata(): { resolve: () => void } {
      let release: () => void = () => undefined;
      mockElectronAPI.note.getMetadata.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = () =>
              resolve({
                noteId: TEST_UUID_2,
                sdId: 'test-sd',
                title: 'Another Note',
                folderId: '',
                createdAt: Date.now(),
                modifiedAt: Date.now(),
                deleted: false,
              });
          })
      );
      return { resolve: () => release() };
    }

    function linkText(e: Editor): string | undefined {
      return e.view.dom.querySelector('.inter-note-link')?.textContent ?? undefined;
    }

    it('updates a second editor that relied on the first editor fetching the title', async () => {
      const metadata = deferMetadata();
      const content = `<p>see [[${TEST_UUID_2}|stale]]</p>`;

      // Editor A starts the fetch; editor B sees the pending cache entry and does not fetch.
      const editorA = makeEditor(content);
      editor = makeEditor(content);
      expect(linkText(editor)).toContain('Loading...');

      metadata.resolve();

      await waitForCondition(() => linkText(editor)?.includes('Another Note') === true);
      expect(linkText(editor)).toContain('Another Note');
      editorA.destroy();
    });

    it('updates the surviving editor when the editor that started the fetch is destroyed (StrictMode remount)', async () => {
      const metadata = deferMetadata();
      const content = `<p>see [[${TEST_UUID_2}|stale]]</p>`;

      const first = makeEditor(content);
      first.destroy();
      editor = makeEditor(content);

      metadata.resolve();

      await waitForCondition(() => linkText(editor)?.includes('Another Note') === true);
      expect(linkText(editor)).toContain('Another Note');
    });
  });
});
