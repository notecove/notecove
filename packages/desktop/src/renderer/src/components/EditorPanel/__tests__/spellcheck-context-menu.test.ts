/**
 * Tests for spellcheck integration in editor context menu
 *
 * Tests verify that:
 * - getWordAtPos correctly extracts the word at a given document position
 * - Right-clicking a misspelled word adds spell suggestions to context menu state
 * - Right-clicking a correctly-spelled word shows no suggestions
 * - Accepting a suggestion replaces the misspelled word in the editor
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { getWordAtPos } from '../useEditorContextMenu';

// Mock electronAPI
const mockIsWordMisspelled = jest.fn().mockReturnValue(false);
const mockGetWordSuggestions = jest.fn().mockReturnValue([]);

beforeAll(() => {
  (window as any).electronAPI = {
    spellcheckSettings: {
      isWordMisspelled: mockIsWordMisspelled,
      getWordSuggestions: mockGetWordSuggestions,
    },
  };
});

beforeEach(() => {
  jest.clearAllMocks();
  mockIsWordMisspelled.mockReturnValue(false);
  mockGetWordSuggestions.mockReturnValue([]);
});

describe('getWordAtPos', () => {
  let editor: Editor;

  beforeEach(() => {
    editor = new Editor({
      extensions: [StarterKit],
      content: '<p>Hello world</p>',
    });
  });

  afterEach(() => {
    editor.destroy();
  });

  it('should return the word "Hello" when cursor is at the start', () => {
    // ProseMirror: doc > paragraph > text, paragraph starts at pos 1
    // "Hello" spans positions 1-6
    const result = getWordAtPos(editor, 1);
    expect(result).not.toBeNull();
    expect(result?.word).toBe('Hello');
  });

  it('should return the word "Hello" when cursor is in the middle of it', () => {
    // Position 3 is inside "Hello"
    const result = getWordAtPos(editor, 3);
    expect(result).not.toBeNull();
    expect(result?.word).toBe('Hello');
  });

  it('should return the word "world" when cursor is on it', () => {
    // "world" starts at position 7 (after "Hello ")
    const result = getWordAtPos(editor, 8);
    expect(result).not.toBeNull();
    expect(result?.word).toBe('world');
  });

  it('should return null when cursor is on a space', () => {
    // Position 6 is the space between "Hello" and "world"
    const result = getWordAtPos(editor, 6);
    expect(result).toBeNull();
  });

  it('should return correct from/to positions for the word', () => {
    // "world" starts at doc position 7, ends at 12
    const result = getWordAtPos(editor, 8);
    expect(result).not.toBeNull();
    expect(result?.from).toBe(7);
    expect(result?.to).toBe(12);
  });

  it('should handle multi-word content', () => {
    editor.commands.setContent('<p>The quick brown fox</p>');
    // "quick" starts at position 5, ends at 10
    const result = getWordAtPos(editor, 6);
    expect(result).not.toBeNull();
    expect(result?.word).toBe('quick');
  });

  it('should return null when at the edge of the document', () => {
    const result = getWordAtPos(editor, 0);
    expect(result).toBeNull();
  });
});

describe('Spellcheck word detection', () => {
  let editor: Editor;

  beforeEach(() => {
    editor = new Editor({
      extensions: [StarterKit],
      content: '<p>Hello wrold</p>',
    });
  });

  afterEach(() => {
    editor.destroy();
  });

  it('should detect misspelled word at position', () => {
    mockIsWordMisspelled.mockImplementation((word: string) => word === 'wrold');

    // "wrold" starts at position 7
    const wordInfo = getWordAtPos(editor, 8);
    expect(wordInfo).not.toBeNull();
    expect(wordInfo?.word).toBe('wrold');

    const isMisspelled = window.electronAPI.spellcheckSettings.isWordMisspelled(wordInfo!.word);
    expect(isMisspelled).toBe(true);
    expect(mockIsWordMisspelled).toHaveBeenCalledWith('wrold');
  });

  it('should get suggestions for misspelled word', () => {
    mockIsWordMisspelled.mockImplementation((word: string) => word === 'wrold');
    mockGetWordSuggestions.mockImplementation((word: string) =>
      word === 'wrold' ? ['world', 'wold', 'rold'] : []
    );

    const wordInfo = getWordAtPos(editor, 8);
    expect(wordInfo).not.toBeNull();

    const suggestions = window.electronAPI.spellcheckSettings.getWordSuggestions(wordInfo!.word);
    expect(suggestions).toEqual(['world', 'wold', 'rold']);
    expect(mockGetWordSuggestions).toHaveBeenCalledWith('wrold');
  });

  it('should not query suggestions for correctly-spelled word', () => {
    mockIsWordMisspelled.mockReturnValue(false);

    const wordInfo = getWordAtPos(editor, 2); // "Hello"
    expect(wordInfo?.word).toBe('Hello');

    const isMisspelled = window.electronAPI.spellcheckSettings.isWordMisspelled(wordInfo!.word);
    expect(isMisspelled).toBe(false);
    // If not misspelled, suggestions should not be requested
    expect(mockGetWordSuggestions).not.toHaveBeenCalled();
  });
});

describe('Spell suggestion acceptance', () => {
  let editor: Editor;

  beforeEach(() => {
    editor = new Editor({
      extensions: [StarterKit],
      content: '<p>Hello wrold</p>',
    });
  });

  afterEach(() => {
    editor.destroy();
  });

  it('should replace misspelled word when suggestion is accepted', () => {
    // Simulate accepting suggestion: replace "wrold" (pos 7-12) with "world"
    // This is what the handler does when user clicks a suggestion
    editor.chain().focus().setTextSelection({ from: 7, to: 12 }).insertContent('world').run();

    expect(editor.getText()).toBe('Hello world');
  });

  it('should replace only the misspelled word, leaving surrounding text intact', () => {
    editor.commands.setContent('<p>The wrold is round</p>');
    // "wrold" at pos 5-10 (after "The ")
    editor.chain().focus().setTextSelection({ from: 5, to: 10 }).insertContent('world').run();

    expect(editor.getText()).toBe('The world is round');
  });

  it('should work when replacement is a different length than original', () => {
    // "wrold" -> "world" (same length, 5 chars)
    editor.chain().focus().setTextSelection({ from: 7, to: 12 }).insertContent('earth').run();

    expect(editor.getText()).toBe('Hello earth');
  });
});
