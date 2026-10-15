/**
 * WindowSwitcherDialog Tests (GH #41)
 *
 * Cmd/Ctrl+Shift+K: searchable, keyboard-driven list of open windows.
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { WindowSwitcherDialog } from '../WindowSwitcherDialog';
import { setWindowElectronAPI } from '../../../__tests__/test-utils';

const mockList = jest.fn();
const mockRaise = jest.fn().mockResolvedValue(true);

const entries = [
  { id: 1, title: 'Groceries', kind: 'main', focused: true },
  { id: 2, title: 'Taxes 2026', kind: 'note', focused: false },
  { id: 3, title: 'Roadmap', kind: 'project', focused: false },
  { id: 4, title: 'Attachments Browser', kind: 'attachments', focused: false },
];

const onClose = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  mockList.mockResolvedValue(entries);
  setWindowElectronAPI({ windows: { list: mockList, raise: mockRaise } });
});

async function openDialog(): Promise<HTMLElement> {
  render(<WindowSwitcherDialog open onClose={onClose} />);
  await screen.findByText('Taxes 2026');
  return screen.getByRole('combobox');
}

describe('WindowSwitcherDialog', () => {
  it('renders nothing when closed', () => {
    render(<WindowSwitcherDialog open={false} onClose={onClose} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mockList).not.toHaveBeenCalled();
  });

  it('lists every window with its type tag', async () => {
    await openDialog();
    expect(screen.getAllByRole('option')).toHaveLength(4);
    expect(screen.getByText('Roadmap')).toBeInTheDocument();
    expect(screen.getByText('Project')).toBeInTheDocument();
    expect(screen.getByText('Note')).toBeInTheDocument();
  });

  it('filters by title as you type (case-insensitive)', async () => {
    const input = await openDialog();
    fireEvent.change(input, { target: { value: 'tAx' } });
    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(1);
    expect(options[0]).toHaveTextContent('Taxes 2026');
  });

  it('does not filter on the type tag', async () => {
    const input = await openDialog();
    fireEvent.change(input, { target: { value: 'project' } });
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByRole('status')).toHaveTextContent('No matching windows');
  });

  it('starts on the first window that is not the current one', async () => {
    await openDialog();
    const options = screen.getAllByRole('option');
    expect(options[1]).toHaveAttribute('aria-selected', 'true');
    expect(options[0]).toHaveAttribute('aria-selected', 'false');
  });

  it('moves the selection with the arrow keys and Enter raises that window', async () => {
    const input = await openDialog();
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(screen.getAllByRole('option')[2]).toHaveAttribute('aria-selected', 'true');
    expect(input).toHaveAttribute('aria-activedescendant', screen.getAllByRole('option')[2]!.id);
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => {
      expect(mockRaise).toHaveBeenCalledWith(3);
    });
    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
  });

  it('does not run past either end of the list', async () => {
    const input = await openDialog();
    for (let i = 0; i < 10; i++) fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(screen.getAllByRole('option')[3]).toHaveAttribute('aria-selected', 'true');
    for (let i = 0; i < 10; i++) fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(screen.getAllByRole('option')[0]).toHaveAttribute('aria-selected', 'true');
  });

  it('raises the first match when Enter is pressed after filtering', async () => {
    const input = await openDialog();
    fireEvent.change(input, { target: { value: 'road' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => {
      expect(mockRaise).toHaveBeenCalledWith(3);
    });
  });

  it('raises a window when its row is clicked', async () => {
    await openDialog();
    fireEvent.click(screen.getByText('Attachments Browser'));
    await waitFor(() => {
      expect(mockRaise).toHaveBeenCalledWith(4);
    });
    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
  });

  it('stays open and refreshes the list when the chosen window is gone (review 4)', async () => {
    const input = await openDialog();
    mockRaise.mockResolvedValueOnce(false);
    mockList.mockResolvedValue(entries.filter((e) => e.id !== 2));
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => {
      expect(screen.queryByText('Taxes 2026')).not.toBeInTheDocument();
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getAllByRole('option')).toHaveLength(3);
  });

  it('closes on Escape without raising anything', async () => {
    const input = await openDialog();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
    expect(mockRaise).not.toHaveBeenCalled();
  });

  it('does nothing on Enter when nothing matches', async () => {
    const input = await openDialog();
    fireEvent.change(input, { target: { value: 'zzz' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(mockRaise).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('announces the number of matching windows', async () => {
    const input = await openDialog();
    fireEvent.change(input, { target: { value: 's' } });
    // "Groceries", "Taxes 2026" and "Attachments Browser" contain an "s"
    expect(await screen.findByText('3 windows')).toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'tax' } });
    expect(await screen.findByText('1 window')).toBeInTheDocument();
  });
});
