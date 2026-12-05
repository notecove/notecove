import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { BoardSettingsDialog } from '../BoardSettingsDialog';
import type { KanbanBoardConfig } from '@notecove/shared';

beforeEach(() => {
  Object.defineProperty(window, 'electronAPI', {
    value: { tag: { getAll: jest.fn().mockResolvedValue([]) } },
    writable: true,
    configurable: true,
  });
});

const stateBoard: KanbanBoardConfig = {
  id: 'b1',
  name: 'Workflow',
  boardType: 'state-based',
  columns: [
    { id: 'todo', name: 'To Do', stateId: 'todo', color: '#111', order: 0 },
    { id: 'done', name: 'Done', stateId: 'done', color: '#222', order: 1 },
  ],
};

const customBoard: KanbanBoardConfig = {
  id: 'b2',
  name: 'Custom Board',
  boardType: 'custom',
  columns: [
    { id: 'c1', name: 'Urgent', color: '#f00', order: 0 },
    { id: 'c2', name: 'Other', order: 1 },
  ],
};

const states = [
  { id: 'todo', name: 'To Do', color: '#111', isTerminal: false, order: 0 },
  { id: 'done', name: 'Done', color: '#222', isTerminal: true, order: 1 },
];

describe('BoardSettingsDialog duplicate', () => {
  it('does not show a Duplicate Board button when creating a new board', () => {
    render(
      <BoardSettingsDialog
        open
        onClose={jest.fn()}
        actions={{ onSave: jest.fn(), onDuplicate: jest.fn() }}
        states={states}
        projectId="p1"
      />
    );
    expect(screen.queryByRole('button', { name: 'Duplicate Board' })).not.toBeInTheDocument();
  });

  it('duplicates a state-based board with a fresh id and "Copy of" name', () => {
    const onDuplicate = jest.fn();
    const onSave = jest.fn();
    const onClose = jest.fn();
    render(
      <BoardSettingsDialog
        open
        onClose={onClose}
        actions={{ onSave, onDuplicate }}
        board={stateBoard}
        states={states}
        projectId="p1"
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate Board' }));

    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
    expect(onDuplicate).toHaveBeenCalledTimes(1);
    const cloned: KanbanBoardConfig = onDuplicate.mock.calls[0][0];
    expect(cloned.id).not.toBe(stateBoard.id);
    expect(cloned.name).toBe('Copy of Workflow');
    expect(cloned.boardType).toBe('state-based');
    expect(cloned.columns).toHaveLength(2);
    for (const col of cloned.columns) {
      expect(col.id).toBe(col.stateId);
    }
    expect(cloned.columns.map((c) => c.stateId)).toEqual(['todo', 'done']);
  });

  it('duplicates a custom board with fresh column ids but preserved column fields', () => {
    const onDuplicate = jest.fn();
    render(
      <BoardSettingsDialog
        open
        onClose={jest.fn()}
        actions={{ onSave: jest.fn(), onDuplicate }}
        board={customBoard}
        states={states}
        projectId="p1"
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate Board' }));

    const cloned: KanbanBoardConfig = onDuplicate.mock.calls[0][0];
    expect(cloned.name).toBe('Copy of Custom Board');
    expect(cloned.boardType).toBe('custom');
    expect(cloned.columns).toHaveLength(2);
    const sourceIds = new Set(customBoard.columns.map((c) => c.id));
    for (const col of cloned.columns) {
      expect(sourceIds.has(col.id)).toBe(false);
    }
    expect(cloned.columns.map((c) => c.name)).toEqual(['Urgent', 'Other']);
    expect(cloned.columns[0]?.color).toBe('#f00');
  });

  it('does not mutate the source board when duplicating', () => {
    const before = JSON.stringify(stateBoard);
    render(
      <BoardSettingsDialog
        open
        onClose={jest.fn()}
        actions={{ onSave: jest.fn(), onDuplicate: jest.fn() }}
        board={stateBoard}
        states={states}
        projectId="p1"
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate Board' }));
    expect(JSON.stringify(stateBoard)).toBe(before);
  });
});
