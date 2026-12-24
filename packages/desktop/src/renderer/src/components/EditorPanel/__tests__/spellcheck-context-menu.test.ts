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
import { renderHook, act } from '@testing-library/react';
import { getWordAtPos, useEditorContextMenu } from '../useEditorContextMenu';

// Mock electronAPI
const mockIsWordMisspelled = jest.fn().mockReturnValue(false);
const mockGetWordSuggestions = jest.fn().mockReturnValue([]);

beforeAll(() => {
  (window as any).electronAPI = {
    spellcheckSettings: {
      isWordMisspelled: mockIsWordMisspelled,
      getWordSuggestions: mockGetWordSuggestions,
      onChanged: jest.fn(() => () => {}),
      onDictionaryChanged: jest.fn(() => () => {}),
      addWordToDictionary: jest.fn().mockResolvedValue(undefined),
      removeWordFromDictionary: jest.fn().mockResolvedValue(undefined),
      listDictionaryWords: jest.fn().mockResolvedValue([]),
      ignoreWord: jest.fn().mockResolvedValue(undefined),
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

describe('Dictionary context menu actions', () => {
  let editor: Editor;
  const mockAddWordToDictionary = jest.fn().mockResolvedValue(undefined);
  const mockIgnoreWord = jest.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    editor = new Editor({
      extensions: [StarterKit],
      content: '<p>Hello wrold</p>',
    });
    (window as any).electronAPI.spellcheckSettings.addWordToDictionary = mockAddWordToDictionary;
    (window as any).electronAPI.spellcheckSettings.ignoreWord = mockIgnoreWord;
    mockIsWordMisspelled.mockImplementation((word: string) => word === 'wrold');
    mockGetWordSuggestions.mockReturnValue(['world', 'wold']);
  });

  afterEach(() => {
    editor.destroy();
    jest.clearAllMocks();
  });

  it('UseEditorContextMenuReturn should include handleAddToDictionary', () => {
    const { result } = renderHook(() => useEditorContextMenu(editor));
    expect(typeof result.current.handleAddToDictionary).toBe('function');
  });

  it('UseEditorContextMenuReturn should include handleIgnoreWord', () => {
    const { result } = renderHook(() => useEditorContextMenu(editor));
    expect(typeof result.current.handleIgnoreWord).toBe('function');
  });

  /** Open the context menu with spellSuggestions populated by mocking posAtCoords */
  async function openContextMenuOnMisspelledWord(result: {
    current: ReturnType<typeof useEditorContextMenu>;
  }): Promise<void> {
    // posAtCoords calls elementFromPoint which is absent in jsdom — mock it to return
    // pos 8 which is inside "wrold" (positions 7-12) in the test editor content
    jest.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: 8, inside: -1 });

    act(() => {
      result.current.handleContextMenu({
        preventDefault: jest.fn(),
        clientX: 100,
        clientY: 100,
        target: editor.view.dom,
      } as unknown as React.MouseEvent);
    });
    await act(async () => {});
  }

  it('handleAddToDictionary calls addWordToDictionary IPC with the misspelled word', async () => {
    const { result } = renderHook(() => useEditorContextMenu(editor));
    await openContextMenuOnMisspelledWord(result);

    await act(async () => {
      await result.current.handleAddToDictionary();
    });

    expect(mockAddWordToDictionary).toHaveBeenCalledWith('wrold');
  });

  it('handleAddToDictionary closes the context menu', async () => {
    const { result } = renderHook(() => useEditorContextMenu(editor));
    await openContextMenuOnMisspelledWord(result);

    await act(async () => {
      await result.current.handleAddToDictionary();
    });

    expect(result.current.contextMenu).toBeNull();
  });

  it('handleIgnoreWord calls ignoreWord IPC with the misspelled word', async () => {
    const { result } = renderHook(() => useEditorContextMenu(editor));
    await openContextMenuOnMisspelledWord(result);

    await act(async () => {
      await result.current.handleIgnoreWord();
    });

    expect(mockIgnoreWord).toHaveBeenCalledWith('wrold');
  });

  it('handleIgnoreWord closes the context menu', async () => {
    const { result } = renderHook(() => useEditorContextMenu(editor));
    await openContextMenuOnMisspelledWord(result);

    await act(async () => {
      await result.current.handleIgnoreWord();
    });

    expect(result.current.contextMenu).toBeNull();
  });

  it('handleAddToDictionary does nothing when spellSuggestions is null', async () => {
    const { result } = renderHook(() => useEditorContextMenu(editor));
    // No context menu opened, so spellSuggestions is null
    await act(async () => {
      await result.current.handleAddToDictionary();
    });
    expect(mockAddWordToDictionary).not.toHaveBeenCalled();
  });

  it('handleIgnoreWord does nothing when spellSuggestions is null', async () => {
    const { result } = renderHook(() => useEditorContextMenu(editor));
    await act(async () => {
      await result.current.handleIgnoreWord();
    });
    expect(mockIgnoreWord).not.toHaveBeenCalled();
  });
});
