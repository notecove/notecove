/**
 * SearchPanel Tests
 */

import { render, screen } from '@testing-library/react';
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

  describe('screen reader announcements (WCAG 4.1.3)', () => {
    const renderWith = (results: unknown[], resultIndex: number, searchTerm: string) =>
      render(
        <SearchPanel
          editor={createMockEditor({ storage: { searchAndReplace: { results, resultIndex } } })}
          onClose={jest.fn()}
          searchTerm={searchTerm}
          onSearchTermChange={jest.fn()}
        />
      );

    it('announces the current match and total', () => {
      renderWith([{}, {}, {}], 1, 'a');
      expect(screen.getByRole('status')).toHaveTextContent('Match 2 of 3');
    });

    it('announces when there are no matches', () => {
      renderWith([], 0, 'zzz');
      expect(screen.getByRole('status')).toHaveTextContent('No matches');
    });

    it('keeps the live region mounted but empty without a search term', () => {
      renderWith([], 0, '');
      expect(screen.getByRole('status')).toBeEmptyDOMElement();
    });

    it('hides the visual 1/3 counter from assistive tech to avoid double speech', () => {
      renderWith([{}, {}, {}], 0, 'a');
      expect(screen.getByText('1/3')).toHaveAttribute('aria-hidden', 'true');
    });
  });
});
