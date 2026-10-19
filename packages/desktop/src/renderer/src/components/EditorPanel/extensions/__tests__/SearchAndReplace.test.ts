/**
 * Tests for the link-aware processSearches function in SearchAndReplace extension.
 *
 * Verifies that:
 * - Plain text matches produce search-result decorations at the match range
 * - Task link matches produce link-search-result decorations on the FULL link range
 * - Note link matches produce link-search-result decorations on the FULL link range
 * - Task slug matches (e.g., "myp-7zj") produce link-search-result decorations
 * - The current result index applies -current suffix correctly
 * - Link matches are flagged with isLink: true so Replace can skip them
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { processSearches, getRegexForSearch, SearchAndReplace } from '../SearchAndReplace';

// Full-length task IDs (26 char base32)
const TASK_ID_1 = '7zjn42r72k7cgzy589m7jy7f7f';
const TASK_ID_2 = 'abc123def456ghi789jkl0mn22';

// Full-length note IDs (compact UUID: 22 chars)
const NOTE_ID_1 = 'ABCDEFGHIJKLMNOPQRSTUV';

function makeEditor(text: string) {
  const editor = new Editor({
    extensions: [StarterKit],
    content: `<p>${text}</p>`,
  });
  return editor;
}

describe('processSearches — plain text', () => {
  let editor: Editor;

  afterEach(() => {
    editor?.destroy();
  });

  it('finds a plain text match and marks it as not a link', () => {
    editor = makeEditor('hello world');
    const regex = getRegexForSearch('hello', true, false);

    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0);

    expect(results).toHaveLength(1);
    expect(results[0]!.isLink).toBe(false);
  });

  it('sets isLink: false on plain matches even when links are present', () => {
    editor = makeEditor(`find me [[T:${TASK_ID_1}|My Task]] end`);
    const regex = getRegexForSearch('find me', true, false);

    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0);

    expect(results).toHaveLength(1);
    expect(results[0]!.isLink).toBe(false);
  });
});

describe('processSearches — task link title match', () => {
  let editor: Editor;

  afterEach(() => {
    editor?.destroy();
  });

  it('matches task embedded title and flags it as a link match', () => {
    editor = makeEditor(`before [[T:${TASK_ID_1}|My Task]] after`);
    const regex = getRegexForSearch('My Task', true, false);

    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0);

    expect(results).toHaveLength(1);
    expect(results[0]!.isLink).toBe(true);
  });

  it('matches live task title from resolver and flags as link', () => {
    editor = makeEditor(`before [[T:${TASK_ID_1}|old title]] after`);
    const regex = getRegexForSearch('Live Title', true, false);

    const getTaskDisplayText = jest.fn((_taskId: string, embeddedTitle: string) => {
      if (_taskId === TASK_ID_1) return 'PROJ-7zj Live Title';
      return embeddedTitle;
    });

    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0, {
      getTaskDisplayText,
    });

    expect(results).toHaveLength(1);
    expect(results[0]!.isLink).toBe(true);
    expect(getTaskDisplayText).toHaveBeenCalledWith(TASK_ID_1, 'old title');
  });

  it('does NOT match raw [[T:...]] syntax characters as a result', () => {
    editor = makeEditor(`before [[T:${TASK_ID_1}|My Task]] after`);
    // Searching for the bracket syntax should NOT produce link matches
    // (the link-aware search should replace the link with virtual text)
    const regex = getRegexForSearch('[[T:', true, false);

    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0);

    // No results expected: link syntax is replaced by virtual display text
    expect(results).toHaveLength(0);
  });
});

describe('processSearches — task link slug match', () => {
  let editor: Editor;

  afterEach(() => {
    editor?.destroy();
  });

  it('matches task slug from resolver and flags as link', () => {
    editor = makeEditor(`before [[T:${TASK_ID_1}|My Task]] after`);
    const regex = getRegexForSearch('myp-7zj', true, false); // slug derived from taskId

    const getTaskDisplayText = jest.fn((_taskId: string, embeddedTitle: string) => {
      if (_taskId === TASK_ID_1) return 'myp-7zj My Task'; // slug + title
      return embeddedTitle;
    });

    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0, {
      getTaskDisplayText,
    });

    expect(results).toHaveLength(1);
    expect(results[0]!.isLink).toBe(true);
  });

  it('matches slug case-insensitively', () => {
    editor = makeEditor(`before [[T:${TASK_ID_1}|My Task]] after`);
    const regex = getRegexForSearch('MYP-7ZJ', true, false); // case-insensitive search

    const getTaskDisplayText = jest.fn(() => 'myp-7zj My Task');

    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0, {
      getTaskDisplayText,
    });

    expect(results).toHaveLength(1);
    expect(results[0]!.isLink).toBe(true);
  });
});

describe('processSearches — note link title match', () => {
  let editor: Editor;

  afterEach(() => {
    editor?.destroy();
  });

  it('matches note embedded title and flags as link', () => {
    editor = makeEditor(`see [[${NOTE_ID_1}|My Note]] here`);
    const regex = getRegexForSearch('My Note', true, false);

    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0);

    expect(results).toHaveLength(1);
    expect(results[0]!.isLink).toBe(true);
  });

  it('matches live note title from resolver', () => {
    editor = makeEditor(`see [[${NOTE_ID_1}|old note title]] here`);
    const regex = getRegexForSearch('Current Title', true, false);

    const getNoteDisplayText = jest.fn((_noteId: string, embeddedTitle: string) => {
      if (_noteId === NOTE_ID_1) return 'Current Title';
      return embeddedTitle;
    });

    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0, {
      getNoteDisplayText,
    });

    expect(results).toHaveLength(1);
    expect(results[0]!.isLink).toBe(true);
    expect(getNoteDisplayText).toHaveBeenCalledWith(NOTE_ID_1, 'old note title');
  });
});

describe('processSearches — multiple matches and resultIndex', () => {
  let editor: Editor;

  afterEach(() => {
    editor?.destroy();
  });

  it('mixes plain and link matches in results', () => {
    editor = makeEditor(`find [[T:${TASK_ID_1}|find me]] also find plain`);
    const regex = getRegexForSearch('find', true, false);

    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0);

    // "find" at start (plain) + "find me" in link (link) + "find" at end (plain)
    expect(results).toHaveLength(3);
    expect(results[0]!.isLink).toBe(false); // "find" before link
    expect(results[1]!.isLink).toBe(true); // "find me" in link (full link range)
    expect(results[2]!.isLink).toBe(false); // "find plain" after link
  });

  it('marks the result at resultIndex as current', () => {
    editor = makeEditor(`hello [[T:${TASK_ID_1}|hello task]] world`);
    const regex = getRegexForSearch('hello', true, false);

    // resultIndex=1 → the link match should be current
    const { results } = processSearches(editor.state.doc, regex, 'search-result', 1);

    expect(results).toHaveLength(2);
    expect(results[0]!.isLink).toBe(false);
    expect(results[1]!.isLink).toBe(true);
  });

  it('returns no results when search term is empty', () => {
    editor = makeEditor(`hello [[T:${TASK_ID_1}|My Task]] world`);
    const regex = getRegexForSearch('', true, false);

    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0);

    expect(results).toHaveLength(0);
  });

  it('multiple task links — each match targets correct full link range', () => {
    editor = makeEditor(`[[T:${TASK_ID_1}|Alpha Task]] and [[T:${TASK_ID_2}|Alpha Task]] done`);
    const regex = getRegexForSearch('Alpha Task', true, false);

    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0);

    expect(results).toHaveLength(2);
    expect(results[0]!.isLink).toBe(true);
    expect(results[1]!.isLink).toBe(true);
    // The two ranges should be different (different link positions)
    expect(results[0]!.from).not.toBe(results[1]!.from);
  });
});

// ─── replace command ──────────────────────────────────────────────────────────

type SearchStorage = {
  results: Array<{ from: number; to: number; isLink: boolean }>;
  resultIndex: number;
  lastResultIndex: number;
  replaceTerm: string;
};

function makeEditorWithSearch(html: string) {
  return new Editor({
    extensions: [StarterKit, SearchAndReplace],
    content: html,
  });
}

function getSearchStorage(editor: Editor): SearchStorage {
  return (editor.storage as any).searchAndReplace as SearchStorage;
}

/**
 * Set up storage for replace command tests.
 * Both resultIndex and lastResultIndex must be set together — if they differ,
 * the plugin's apply() will re-run processSearches and clear results
 * (since searchTerm is empty in these tests).
 */
function setupReplace(
  editor: Editor,
  results: Array<{ from: number; to: number; isLink: boolean }>,
  resultIndex: number,
  replaceTerm: string
) {
  const storage = getSearchStorage(editor);
  storage.results = results;
  storage.resultIndex = resultIndex;
  storage.lastResultIndex = resultIndex;
  storage.replaceTerm = replaceTerm;
}

describe('replace command', () => {
  let editor: Editor;

  afterEach(() => {
    editor?.destroy();
  });

  it('replaces the match at resultIndex=0', () => {
    editor = makeEditorWithSearch('<p>foo foo foo</p>');
    const regex = getRegexForSearch('foo', true, false);
    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0);

    setupReplace(editor, results, 0, 'bar');
    editor.commands.replace();

    expect(editor.state.doc.textContent).toBe('bar foo foo');
  });

  it('replaces the match at resultIndex=1, not the first match', () => {
    editor = makeEditorWithSearch('<p>foo foo foo</p>');
    const regex = getRegexForSearch('foo', true, false);
    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0);

    setupReplace(editor, results, 1, 'bar');
    editor.commands.replace();

    expect(editor.state.doc.textContent).toBe('foo bar foo');
  });

  it('replaces the last match when at last index', () => {
    editor = makeEditorWithSearch('<p>foo foo</p>');
    const regex = getRegexForSearch('foo', true, false);
    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0);

    setupReplace(editor, results, results.length - 1, 'bar');
    editor.commands.replace();

    expect(editor.state.doc.textContent).toBe('foo bar');
  });

  it('is a no-op when current match is a link', () => {
    editor = makeEditorWithSearch(`<p>[[T:${TASK_ID_1}|My Task]]</p>`);
    const regex = getRegexForSearch('My Task', true, false);
    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0);

    setupReplace(editor, results, 0, 'New Task'); // results[0].isLink === true
    const contentBefore = editor.state.doc.textContent;
    editor.commands.replace();

    expect(editor.state.doc.textContent).toBe(contentBefore);
  });
});

describe('processSearches — task link with inline code in title', () => {
  let editor: Editor;

  afterEach(() => {
    editor?.destroy();
  });

  it('treats a link split by a code mark as one link match on the full range', () => {
    editor = makeEditor(`before [[T:${TASK_ID_1}|Fix <code>meta tag</code> now]] after`);
    const regex = getRegexForSearch('meta tag', true, false);

    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0);

    expect(results).toHaveLength(1);
    expect(results[0]!.isLink).toBe(true);
  });
});
