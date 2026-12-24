/**
 * Tests for FolderLink Extension
 *
 * Tests that folder link decorations are properly rendered in the editor.
 * Folder links use the syntax [[F:folderId|Path / Name]] and display as styled chips.
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import {
  FolderLinkExtension,
  clearFolderLinkCache,
  findFolderLinkMatch,
  findFolderLinkEndingAt,
  findFolderLinkStartingAt,
} from '../FolderLink';
import { waitForCondition, flushPromises } from '../../../../__tests__/test-utils';

// Full-length folder IDs (26-char base32)
const FOLDER_ID_1 = '7zjn42r72k7cgzy589m7jy7f7f';
const FOLDER_ID_2 = 'aaaaaaaaaaaaaaaaaaaaaaaaa2';
const FOLDER_ID_DELETED = 'deletedfolderaaaaaaaaaaaaa';

// Sample folder data for testing
const TEST_FOLDER = {
  id: FOLDER_ID_1,
  name: 'Projects',
  path: 'Work / Projects',
  sdId: 'test-sd',
  sdName: 'Work',
};

const TEST_FOLDER_2 = {
  id: FOLDER_ID_2,
  name: 'Archive',
  path: 'Work / Archive',
  sdId: 'test-sd',
  sdName: 'Work',
};

const mockElectronAPI = {
  link: {
    getFolderById: jest.fn().mockImplementation((folderId: string) => {
      if (folderId === FOLDER_ID_1) {
        return Promise.resolve(TEST_FOLDER);
      }
      if (folderId === FOLDER_ID_2) {
        return Promise.resolve(TEST_FOLDER_2);
      }
      if (folderId === FOLDER_ID_DELETED) {
        return Promise.resolve(null);
      }
      return Promise.resolve(null);
    }),
    searchFoldersForAutocomplete: jest.fn().mockResolvedValue([TEST_FOLDER, TEST_FOLDER_2]),
  },
  folder: {
    onSelected: jest.fn().mockReturnValue(() => {}),
    onUpdated: jest.fn().mockReturnValue(() => {}),
    emitSelected: jest.fn().mockResolvedValue(undefined),
  },
};

if (!global.window) {
  // @ts-expect-error - mocking global
  global.window = {};
}
// @ts-expect-error - mocking electronAPI
global.window.electronAPI = mockElectronAPI;

describe('FolderLink Extension', () => {
  let editor: Editor;

  beforeEach(() => {
    clearFolderLinkCache();
    jest.clearAllMocks();
  });

  afterEach(() => {
    if (editor) {
      editor.destroy();
    }
  });

  /**
   * Helper to count folder link widget elements in the DOM
   */
  function countFolderLinkWidgets(): number {
    return editor.view.dom.querySelectorAll('.folder-link').length;
  }

  /**
   * Helper to count hidden folder link text elements
   */
  function countHiddenLinks(): number {
    return editor.view.dom.querySelectorAll('.folder-link-hidden').length;
  }

  describe('folder link detection', () => {
    it('should detect and decorate a basic folder link', async () => {
      editor = new Editor({
        extensions: [StarterKit, FolderLinkExtension],
        content: `<p>See folder [[F:${FOLDER_ID_1}|Work / Projects]]</p>`,
      });

      await waitForCondition(() => countFolderLinkWidgets() === 1);

      expect(countFolderLinkWidgets()).toBe(1);
      expect(countHiddenLinks()).toBe(1);
    });

    it('should detect multiple folder links in the same paragraph', async () => {
      editor = new Editor({
        extensions: [StarterKit, FolderLinkExtension],
        content: `<p>[[F:${FOLDER_ID_1}|Work / A]] and [[F:${FOLDER_ID_2}|Work / B]]</p>`,
      });

      await waitForCondition(() => countFolderLinkWidgets() === 2);

      expect(countFolderLinkWidgets()).toBe(2);
      expect(countHiddenLinks()).toBe(2);
    });

    it('should detect folder links across multiple paragraphs', async () => {
      editor = new Editor({
        extensions: [StarterKit, FolderLinkExtension],
        content: `<p>First [[F:${FOLDER_ID_1}|A]]</p><p>Second [[F:${FOLDER_ID_2}|B]]</p>`,
      });

      await waitForCondition(() => countFolderLinkWidgets() === 2);

      expect(countFolderLinkWidgets()).toBe(2);
    });

    it('should NOT detect task links (T: prefix)', async () => {
      editor = new Editor({
        extensions: [StarterKit, FolderLinkExtension],
        content: `<p>Task link [[T:${FOLDER_ID_1}|My Task]]</p>`,
      });

      await flushPromises();

      expect(countFolderLinkWidgets()).toBe(0);
    });

    it('should NOT detect inter-note links (no prefix)', async () => {
      editor = new Editor({
        extensions: [StarterKit, FolderLinkExtension],
        content: '<p>Note link [[abcdefghijklmnopqrstuvwxyz|My Note]]</p>',
      });

      await flushPromises();

      expect(countFolderLinkWidgets()).toBe(0);
    });

    it('should handle case-insensitive F: prefix', async () => {
      editor = new Editor({
        extensions: [StarterKit, FolderLinkExtension],
        content: `<p>Lowercase [[f:${FOLDER_ID_1}|Work / Projects]]</p>`,
      });

      await waitForCondition(() => countFolderLinkWidgets() === 1);

      expect(countFolderLinkWidgets()).toBe(1);
    });
  });

  describe('folder link data attributes', () => {
    it('should set data-folder-id attribute', async () => {
      editor = new Editor({
        extensions: [StarterKit, FolderLinkExtension],
        content: `<p>[[F:${FOLDER_ID_1}|Work / Projects]]</p>`,
      });

      await waitForCondition(() => countFolderLinkWidgets() === 1);

      const widget = editor.view.dom.querySelector('.folder-link');
      expect(widget).not.toBeNull();
      expect(widget?.getAttribute('data-folder-id')).toBe(FOLDER_ID_1);
    });
  });

  describe('keyboard accessibility', () => {
    it('should have tabindex="0" for keyboard focus', async () => {
      editor = new Editor({
        extensions: [StarterKit, FolderLinkExtension],
        content: `<p>[[F:${FOLDER_ID_1}|Work / Projects]]</p>`,
      });

      await waitForCondition(() => countFolderLinkWidgets() === 1);

      const widget = editor.view.dom.querySelector('.folder-link');
      expect(widget).not.toBeNull();
      expect(widget?.getAttribute('tabindex')).toBe('0');
    });

    it('should have role="link" for screen readers', async () => {
      editor = new Editor({
        extensions: [StarterKit, FolderLinkExtension],
        content: `<p>[[F:${FOLDER_ID_1}|Work / Projects]]</p>`,
      });

      await waitForCondition(() => countFolderLinkWidgets() === 1);

      const widget = editor.view.dom.querySelector('.folder-link');
      expect(widget).not.toBeNull();
      expect(widget?.getAttribute('role')).toBe('link');
    });
  });

  describe('folder data fetching', () => {
    it('should fetch folder data using folderId via link.getFolderById()', async () => {
      editor = new Editor({
        extensions: [StarterKit, FolderLinkExtension],
        content: `<p>[[F:${FOLDER_ID_1}|Work / Projects]]</p>`,
      });

      await waitForCondition(() => mockElectronAPI.link.getFolderById.mock.calls.length > 0);

      expect(mockElectronAPI.link.getFolderById).toHaveBeenCalledWith(FOLDER_ID_1);
    });

    it('should display the path from the fetched folder data', async () => {
      editor = new Editor({
        extensions: [StarterKit, FolderLinkExtension],
        content: `<p>[[F:${FOLDER_ID_1}|Work / Projects]]</p>`,
      });

      await waitForCondition(() => {
        const w = editor.view.dom.querySelector('.folder-link');
        return w !== null && w.textContent !== null && w.textContent.includes('Projects');
      });

      const widget = editor.view.dom.querySelector('.folder-link');
      expect(widget?.textContent).toContain('Projects');
    });

    it('should show broken state for deleted/missing folder', async () => {
      editor = new Editor({
        extensions: [StarterKit, FolderLinkExtension],
        content: `<p>[[F:${FOLDER_ID_DELETED}|Old Folder]]</p>`,
      });

      // Wait for the broken state to appear after the fetch returns null
      await waitForCondition(() => {
        const w = editor.view.dom.querySelector('.folder-link');
        return (
          w?.classList.contains('folder-link--broken') === true ||
          w?.getAttribute('data-broken') === 'true'
        );
      });

      const widget = editor.view.dom.querySelector('.folder-link');
      expect(widget).not.toBeNull();
      expect(
        widget?.classList.contains('folder-link--broken') ||
          widget?.getAttribute('data-broken') === 'true'
      ).toBe(true);
    });
  });

  describe('decoration stability', () => {
    it('should not duplicate widgets when typing nearby', async () => {
      editor = new Editor({
        extensions: [StarterKit, FolderLinkExtension],
        content: `<p>text [[F:${FOLDER_ID_1}|Work / Projects]]</p>`,
      });

      await waitForCondition(() => countFolderLinkWidgets() === 1);
      expect(countFolderLinkWidgets()).toBe(1);

      editor.commands.setTextSelection(1);
      editor.commands.insertContent('prefix ');

      await waitForCondition(() => countFolderLinkWidgets() === 1);

      expect(countFolderLinkWidgets()).toBe(1);
    });
  });
});

/**
 * Tests for folder link autocomplete trigger detection
 */
describe('findFolderLinkMatch', () => {
  let editor: Editor;

  afterEach(() => {
    if (editor) {
      editor.destroy();
    }
  });

  function getSuggestionMatch(): ReturnType<typeof findFolderLinkMatch> {
    const { state } = editor;
    const { selection } = state;
    const $position = state.doc.resolve(selection.from);
    return findFolderLinkMatch($position);
  }

  describe('trigger detection', () => {
    it('should match [[F: at cursor position', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: '<p>[[F:</p>',
      });
      editor.commands.setTextSelection(5);

      const match = getSuggestionMatch();
      expect(match).not.toBeNull();
      expect(match?.query).toBe('');
      expect(match?.range.from).toBe(1);
      expect(match?.range.to).toBe(5);
    });

    it('should match [[f: (lowercase) at cursor position', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: '<p>[[f:</p>',
      });
      editor.commands.setTextSelection(5);

      const match = getSuggestionMatch();
      expect(match).not.toBeNull();
      expect(match?.query).toBe('');
    });

    it('should include query text after [[F:', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: '<p>[[F:Work</p>',
      });
      editor.commands.setTextSelection(9);

      const match = getSuggestionMatch();
      expect(match).not.toBeNull();
      expect(match?.query).toBe('Work');
    });

    it('should match with preceding text', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: '<p>See folder [[F:Proj</p>',
      });
      // "See folder " = 11 chars, "[" at pos 12, cursor after "Proj" = 1 + 19 = 20
      editor.commands.setTextSelection(20);

      const match = getSuggestionMatch();
      expect(match).not.toBeNull();
      expect(match?.query).toBe('Proj');
      expect(match?.range.from).toBe(12); // Position of [[
    });
  });

  describe('non-matches', () => {
    it('should NOT match [[ without F:', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: '<p>[[query</p>',
      });
      editor.commands.setTextSelection(8);

      const match = getSuggestionMatch();
      expect(match).toBeNull();
    });

    it('should NOT match [[T: (task prefix)', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: '<p>[[T:query</p>',
      });
      editor.commands.setTextSelection(9);

      const match = getSuggestionMatch();
      expect(match).toBeNull();
    });

    it('should NOT match completed [[F:xxx|path]] (with closing brackets)', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: `<p>[[F:${FOLDER_ID_1}|Work / Projects]]</p>`,
      });
      const endPos = 5 + FOLDER_ID_1.length + '|Work / Projects]]'.length;
      editor.commands.setTextSelection(endPos);

      const match = getSuggestionMatch();
      expect(match).toBeNull();
    });

    it('should NOT match empty content', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: '<p></p>',
      });

      const match = getSuggestionMatch();
      expect(match).toBeNull();
    });

    it('should NOT match when cursor sits inside an already-complete [[F:xxx|path]] link', () => {
      // Regression: raw [[F:...]] syntax can remain in the document (e.g. visually hidden
      // behind a rendered chip). A selection change landing mid-link must not reopen autocomplete.
      editor = new Editor({
        extensions: [StarterKit],
        content: `<p>[[F:${FOLDER_ID_1}|Work / Projects]]</p>`,
      });
      const midPos = 1 + '[[F:'.length + 3;
      editor.commands.setTextSelection(midPos);

      const match = getSuggestionMatch();
      expect(match).toBeNull();
    });
  });
});

/**
 * Tests for folder link find helpers (used for keyboard handling)
 */
describe('FolderLink find helpers', () => {
  let editor: Editor;

  afterEach(() => {
    if (editor) {
      editor.destroy();
    }
  });

  const linkText = `[[F:${FOLDER_ID_1}|Work / Projects]]`;

  describe('findFolderLinkEndingAt', () => {
    it('should find a folder link ending at the given position', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: `<p>foo ${linkText}</p>`,
      });

      const result = findFolderLinkEndingAt(editor.state.doc, 5 + linkText.length);

      expect(result).not.toBeNull();
      expect(result!.from).toBe(5);
      expect(result!.to).toBe(5 + linkText.length);
    });

    it('should return null when no folder link ends at position', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: '<p>foo bar</p>',
      });

      const result = findFolderLinkEndingAt(editor.state.doc, 4);
      expect(result).toBeNull();
    });
  });

  describe('findFolderLinkStartingAt', () => {
    it('should find a folder link starting at the given position', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: `<p>foo ${linkText}</p>`,
      });

      const result = findFolderLinkStartingAt(editor.state.doc, 5);

      expect(result).not.toBeNull();
      expect(result!.from).toBe(5);
      expect(result!.to).toBe(5 + linkText.length);
    });

    it('should return null when no folder link starts at position', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: '<p>foo bar</p>',
      });

      const result = findFolderLinkStartingAt(editor.state.doc, 1);
      expect(result).toBeNull();
    });
  });
});

/**
 * Tests for FolderLink keyboard handling (atomic backspace/delete/arrow)
 */
describe('FolderLink Keyboard Handling', () => {
  let editor: Editor;

  beforeEach(() => {
    clearFolderLinkCache();
    jest.clearAllMocks();
  });

  afterEach(() => {
    if (editor) {
      editor.destroy();
    }
  });

  const linkText = `[[F:${FOLDER_ID_1}|Work / Projects]]`;

  function getSelection() {
    const { selection } = editor.state;
    return { from: selection.from, to: selection.to, empty: selection.empty };
  }

  function pressBackspace() {
    const event = new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true });
    editor.view.dom.dispatchEvent(event);
  }

  function pressDelete() {
    const event = new KeyboardEvent('keydown', { key: 'Delete', bubbles: true });
    editor.view.dom.dispatchEvent(event);
  }

  function pressLeft() {
    const event = new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true });
    editor.view.dom.dispatchEvent(event);
  }

  function pressRight() {
    const event = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true });
    editor.view.dom.dispatchEvent(event);
  }

  describe('Backspace behavior', () => {
    it('should select the folder link when cursor is immediately after ]]', () => {
      editor = new Editor({
        extensions: [StarterKit, FolderLinkExtension],
        content: `<p>foo ${linkText}</p>`,
      });

      const linkEnd = 5 + linkText.length;
      editor.commands.setTextSelection(linkEnd);

      pressBackspace();

      const sel = getSelection();
      expect(sel.empty).toBe(false);
      expect(sel.from).toBe(5);
      expect(sel.to).toBe(linkEnd);
    });

    it('should delete folder link when pressed twice (select then delete)', () => {
      editor = new Editor({
        extensions: [StarterKit, FolderLinkExtension],
        content: `<p>foo ${linkText}</p>`,
      });

      const linkEnd = 5 + linkText.length;
      editor.commands.setTextSelection(linkEnd);

      pressBackspace();
      expect(getSelection().empty).toBe(false);

      pressBackspace();

      expect(editor.state.doc.textContent).toBe('foo ');
    });
  });

  describe('Delete behavior', () => {
    it('should select the folder link when cursor is immediately before [[', () => {
      editor = new Editor({
        extensions: [StarterKit, FolderLinkExtension],
        content: `<p>foo ${linkText}</p>`,
      });

      editor.commands.setTextSelection(5);

      pressDelete();

      const sel = getSelection();
      expect(sel.empty).toBe(false);
      expect(sel.from).toBe(5);
      expect(sel.to).toBe(5 + linkText.length);
    });
  });

  describe('Arrow key navigation', () => {
    it('should skip over folder link when pressing Left arrow after link', () => {
      editor = new Editor({
        extensions: [StarterKit, FolderLinkExtension],
        content: `<p>foo ${linkText}</p>`,
      });

      const linkEnd = 5 + linkText.length;
      editor.commands.setTextSelection(linkEnd);

      pressLeft();

      expect(getSelection().from).toBe(5);
    });

    it('should skip over folder link when pressing Right arrow before link', () => {
      editor = new Editor({
        extensions: [StarterKit, FolderLinkExtension],
        content: `<p>foo ${linkText}</p>`,
      });

      editor.commands.setTextSelection(5);

      pressRight();

      expect(getSelection().from).toBe(5 + linkText.length);
    });
  });
});

describe('FolderLink hover title', () => {
  let editor: Editor;
  let scrollWidth: jest.SpyInstance;
  let clientWidth: jest.SpyInstance;

  beforeEach(() => {
    clearFolderLinkCache();
    scrollWidth = jest.spyOn(HTMLElement.prototype, 'scrollWidth', 'get');
    clientWidth = jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400);
  });

  afterEach(() => {
    editor.destroy();
    scrollWidth.mockRestore();
    clientWidth.mockRestore();
  });

  async function chip(): Promise<HTMLElement> {
    editor = new Editor({
      extensions: [StarterKit, FolderLinkExtension],
      content: `<p>[[F:${FOLDER_ID_1}|Work / Projects]]</p>`,
    });
    await waitForCondition(
      () => editor.view.dom.querySelector('.folder-link')?.textContent === 'Work / Projects'
    );
    return editor.view.dom.querySelector<HTMLElement>('.folder-link')!;
  }

  it('shows the full folder path on hover when the chip is clipped', async () => {
    scrollWidth.mockReturnValue(600);
    const el = await chip();
    el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(el.getAttribute('title')).toBe('Work / Projects');
  });

  it('adds no title when the chip is not clipped', async () => {
    scrollWidth.mockReturnValue(400);
    const el = await chip();
    el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(el.hasAttribute('title')).toBe(false);
  });
});
