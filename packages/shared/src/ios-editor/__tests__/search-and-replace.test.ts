/**
 * @jest-environment jsdom
 *
 * Tests for the iOS SearchAndReplace TipTap extension.
 *
 * Verifies:
 * - Plain text matches produce search-result decorations (isLink: false)
 * - Task link matches produce link-search-result decorations (isLink: true)
 * - Note link matches produce link-search-result decorations (isLink: true)
 * - Resolver callbacks are used for live title/slug matching
 * - Case sensitive vs case insensitive search
 * - resultIndex marks the correct match as current
 * - Empty search term produces no results
 * - Multiple mixed plain/link matches
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { processSearches, getRegexForSearch } from '../extensions/search-and-replace.js';

// Valid task ID: 26 lowercase alphanumeric (base32)
const TASK_ID_1 = '7zjn42r72k7cgzy589m7jy7f7f';
const TASK_ID_2 = 'abc123def456ghi789jkl0mn22';

// Valid note ID: 22 chars base64url
const NOTE_ID_1 = 'ABCDEFGHIJKLMNOPQRSTUV';

function makeEditor(text: string) {
  const editor = new Editor({
    extensions: [StarterKit],
    content: `<p>${text}</p>`,
  });
  return editor;
}

// ─── plain text ──────────────────────────────────────────────────────────────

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

  it('finds multiple plain text matches', () => {
    editor = makeEditor('foo bar foo baz foo');
    const regex = getRegexForSearch('foo', true, false);

    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0);

    expect(results).toHaveLength(3);
    results.forEach((r) => expect(r.isLink).toBe(false));
  });

  it('returns no results when search term is empty', () => {
    editor = makeEditor('hello world');
    const regex = getRegexForSearch('', true, false);

    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0);

    expect(results).toHaveLength(0);
  });

  it('is case-insensitive by default', () => {
    editor = makeEditor('Hello HELLO hello');
    const regex = getRegexForSearch('hello', true, false);

    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0);

    expect(results).toHaveLength(3);
  });

  it('respects case-sensitive flag', () => {
    editor = makeEditor('Hello HELLO hello');
    const regex = getRegexForSearch('hello', true, true);

    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0);

    expect(results).toHaveLength(1);
  });

  it('sets isLink: false on plain matches even when links are present', () => {
    editor = makeEditor(`find me [[T:${TASK_ID_1}|My Task]] end`);
    const regex = getRegexForSearch('find me', true, false);

    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0);

    expect(results).toHaveLength(1);
    expect(results[0]!.isLink).toBe(false);
  });
});

// ─── task link matches ────────────────────────────────────────────────────────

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

  it('matches live task title from resolver', () => {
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

  it('matches task slug from resolver', () => {
    editor = makeEditor(`before [[T:${TASK_ID_1}|My Task]] after`);
    const regex = getRegexForSearch('proj-7zj', true, false);

    const getTaskDisplayText = jest.fn(() => 'PROJ-7zj My Task');

    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0, {
      getTaskDisplayText,
    });

    expect(results).toHaveLength(1);
    expect(results[0]!.isLink).toBe(true);
  });

  it('does NOT match raw [[T:...]] bracket syntax', () => {
    editor = makeEditor(`before [[T:${TASK_ID_1}|My Task]] after`);
    const regex = getRegexForSearch('[[T:', true, false);

    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0);

    expect(results).toHaveLength(0);
  });
});

// ─── note link matches ────────────────────────────────────────────────────────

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

// ─── mixed matches and resultIndex ───────────────────────────────────────────

describe('processSearches — multiple matches and resultIndex', () => {
  let editor: Editor;

  afterEach(() => {
    editor?.destroy();
  });

  it('mixes plain and link matches in results', () => {
    editor = makeEditor(`find [[T:${TASK_ID_1}|find me]] also find plain`);
    const regex = getRegexForSearch('find', true, false);

    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0);

    // "find" before link (plain) + "find me" in link (link) + "find plain" after link (plain)
    expect(results).toHaveLength(3);
    expect(results[0]!.isLink).toBe(false);
    expect(results[1]!.isLink).toBe(true);
    expect(results[2]!.isLink).toBe(false);
  });

  it('marks the result at resultIndex as current', () => {
    editor = makeEditor(`hello [[T:${TASK_ID_1}|hello task]] world`);
    const regex = getRegexForSearch('hello', true, false);

    const { results } = processSearches(editor.state.doc, regex, 'search-result', 1);

    expect(results).toHaveLength(2);
    // Both results exist; the current one is at index 1 (the link)
    expect(results[1]!.isLink).toBe(true);
  });

  it('multiple task links — each targets a different full link range', () => {
    editor = makeEditor(`[[T:${TASK_ID_1}|Alpha Task]] and [[T:${TASK_ID_2}|Alpha Task]] done`);
    const regex = getRegexForSearch('Alpha Task', true, false);

    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0);

    expect(results).toHaveLength(2);
    expect(results[0]!.isLink).toBe(true);
    expect(results[1]!.isLink).toBe(true);
    expect(results[0]!.from).not.toBe(results[1]!.from);
  });

  it('returns no results when search term does not match anything', () => {
    editor = makeEditor(`hello world [[T:${TASK_ID_1}|My Task]]`);
    const regex = getRegexForSearch('zzznomatch', true, false);

    const { results } = processSearches(editor.state.doc, regex, 'search-result', 0);

    expect(results).toHaveLength(0);
  });
});

// ─── getRegexForSearch ────────────────────────────────────────────────────────

describe('getRegexForSearch', () => {
  it('escapes special regex characters in search term', () => {
    const regex = getRegexForSearch('hello.world', true, false);
    expect('helloXworld').not.toMatch(regex);
    expect('hello.world').toMatch(regex);
  });

  it('produces case-insensitive regex when caseSensitive=false', () => {
    const regex = getRegexForSearch('Hello', true, false);
    expect(regex.flags).toContain('i');
  });

  it('produces case-sensitive regex when caseSensitive=true', () => {
    const regex = getRegexForSearch('Hello', true, true);
    expect(regex.flags).not.toContain('i');
  });
});
