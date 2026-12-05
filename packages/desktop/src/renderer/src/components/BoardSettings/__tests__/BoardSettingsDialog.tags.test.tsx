import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { BoardSettingsDialog } from '../BoardSettingsDialog';

const mockGetAll = jest.fn();

beforeEach(() => {
  mockGetAll.mockReset().mockResolvedValue([{ id: '1', name: 'urgent' }]);
  Object.defineProperty(window, 'electronAPI', {
    value: { tag: { getAll: mockGetAll } },
    writable: true,
    configurable: true,
  });
});

const customBoard = {
  id: 'b1',
  name: 'Custom',
  boardType: 'custom',
  columns: [{ id: 'c1', name: 'Urgent', color: '#f00', order: 0 }],
} as never;

const stateBoard = { ...(customBoard as object), boardType: 'state-based' } as never;

describe('BoardSettingsDialog tags', () => {
  it('lets a custom column filter on the loaded hashtags', async () => {
    render(
      <BoardSettingsDialog
        open
        onClose={jest.fn()}
        actions={{ onSave: jest.fn() }}
        board={customBoard}
        states={[]}
        types={[]}
        projectId="p1"
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit filter for Urgent' }));
    expect(
      await screen.findByRole('button', { name: '#urgent, not selected' })
    ).toBeInTheDocument();
  });

  it('does not load tags for a state-based board', async () => {
    render(
      <BoardSettingsDialog
        open
        onClose={jest.fn()}
        actions={{ onSave: jest.fn() }}
        board={stateBoard}
        states={[]}
        types={[]}
        projectId="p1"
      />
    );
    await waitFor(() => {
      expect(screen.getByText(/Columns map to workflow states/)).toBeInTheDocument();
    });
    expect(mockGetAll).not.toHaveBeenCalled();
  });
});
