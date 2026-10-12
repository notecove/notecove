/**
 * MentionAutocomplete accessibility tests (WCAG 1.3.1, 4.1.2, 4.1.3)
 *
 * The suggestion popup is not in the tab order (focus stays in the comment box), so screen reader
 * users need the options exposed as a listbox, the active option marked selected, and the result
 * count announced.
 */

import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MentionAutocomplete } from '../MentionAutocomplete';

const users = [
  { profileId: 'p1', handle: '@alice', name: 'Alice Anders' },
  { profileId: 'p2', handle: '@alina', name: 'Alina Berg' },
];

describe('MentionAutocomplete accessibility', () => {
  beforeEach(() => {
    (window as unknown as { electronAPI: unknown }).electronAPI = {
      mention: { getUsers: jest.fn().mockResolvedValue(users) },
    };
  });

  const renderIt = async () => {
    const anchor = document.createElement('div');
    document.body.appendChild(anchor);
    await act(async () => {
      render(
        <MentionAutocomplete
          query="al"
          onSelect={jest.fn()}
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
    expect(screen.getByRole('listbox', { name: 'Mention suggestions' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Alice Anders/ })).toBeInTheDocument();
  });

  it('marks the active option selected and moves it with the arrow keys', async () => {
    await renderIt();
    const [first, second] = screen.getAllByRole('option');
    expect(first).toHaveAttribute('aria-selected', 'true');
    expect(second).toHaveAttribute('aria-selected', 'false');
    fireEvent.keyDown(document, { key: 'ArrowDown' });
    await waitFor(() => {
      expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true');
    });
  });

  it('announces the number of suggestions and the active one in a polite status region', async () => {
    await renderIt();
    expect(screen.getByRole('status')).toHaveTextContent('2 suggestions. Alice Anders selected.');
  });
});
