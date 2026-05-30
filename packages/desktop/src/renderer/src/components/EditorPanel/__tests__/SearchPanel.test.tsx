/**
 * SearchPanel Tests
 */

import { render } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { Editor } from '@tiptap/react';
import { SearchPanel } from '../SearchPanel';

function createMockEditor(overrides: Record<string, unknown> = {}): Editor {
  return {
    commands: {
      setSearchTerm: jest.fn(),
      setCaseSensitive: jest.fn(),
      nextSearchResult: jest.fn(),
      previousSearchResult: jest.fn(),
      resetIndex: jest.fn(),
      setReplaceTerm: jest.fn(),
      replace: jest.fn(),
      replaceAll: jest.fn(),
    },
    storage: { searchAndReplace: { results: [], resultIndex: 0 } },
    on: jest.fn(),
    off: jest.fn(),
    isDestroyed: false,
    ...overrides,
  } as unknown as Editor;
}

describe('SearchPanel', () => {
  describe('cleanup on unmount', () => {
    it('clears the search term when unmounted with a live editor', () => {
      const editor = createMockEditor({ isDestroyed: false });
      const { unmount } = render(
        <SearchPanel
          editor={editor}
          onClose={jest.fn()}
          searchTerm=""
          onSearchTermChange={jest.fn()}
        />
      );

      unmount();

      expect(editor.commands.setSearchTerm).toHaveBeenCalledWith('');
    });

    it('does not call editor.commands.setSearchTerm when editor is destroyed', () => {
      const editor = createMockEditor({ isDestroyed: true });
      const { unmount } = render(
        <SearchPanel
          editor={editor}
          onClose={jest.fn()}
          searchTerm=""
          onSearchTermChange={jest.fn()}
        />
      );

      unmount();

      // Must NOT call setSearchTerm when the editor is already destroyed —
      // doing so would throw because commandManager is null after editor.destroy().
      expect(editor.commands.setSearchTerm).not.toHaveBeenCalled();
    });
  });
});
