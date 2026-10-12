/**
 * CommentLinkAutocomplete accessibility tests (WCAG 1.3.1, 4.1.2, 4.1.3)
 */

import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { CommentLinkAutocomplete } from '../CommentLinkAutocomplete';

const notes = [
  { id: 'n1', title: 'Meeting notes', folderPath: 'Work' },
  { id: 'n2', title: 'Meal plan', folderPath: 'Home' },
];

describe('CommentLinkAutocomplete accessibility', () => {
  beforeEach(() => {
    (window as unknown as { electronAPI: unknown }).electronAPI = {
      link: { searchNotesForAutocomplete: jest.fn().mockResolvedValue(notes) },
      task: { search: jest.fn().mockResolvedValue([]) },
    };
  });

  const renderIt = async () => {
    const anchor = document.createElement('div');
    document.body.appendChild(anchor);
    await act(async () => {
      render(
        <CommentLinkAutocomplete
          query="me"
          isTask={false}
          onSelectNote={jest.fn()}
          onSelectTask={jest.fn()}
          onClose={jest.fn()}
          anchorEl={anchor}
        />
      );
    });
    await waitFor(() => {
      expect(screen.getAllByRole('option')).toHaveLength(2);
    });
  };

  it('exposes a named listbox of options', async () => {
    await renderIt();
    expect(screen.getByRole('listbox', { name: 'Note suggestions' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Meeting notes/ })).toBeInTheDocument();
  });

  it('marks the active option selected and moves it with the arrow keys', async () => {
    await renderIt();
    expect(screen.getAllByRole('option')[0]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(document, { key: 'ArrowDown' });
    await waitFor(() => {
      expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true');
    });
  });

  it('announces the count and the active suggestion', async () => {
    await renderIt();
    expect(screen.getByRole('status')).toHaveTextContent('2 suggestions. Meeting notes selected.');
  });
});
