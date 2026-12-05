import { render, screen, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { CustomColumnConfig } from '../CustomColumnConfig';
import { StateColumnConfig } from '../StateColumnConfig';
import { BoardSettingsDialog } from '../BoardSettingsDialog';

const sort = JSON.stringify({ criteria: [{ key: 'priority', direction: 'asc' }] });

function choose(label: string, option: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: label }));
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: option }));
}

describe('CustomColumnConfig sort', () => {
  const columns = [{ id: 'c1', name: 'Urgent', order: 0 }] as never;

  it('shows the sort editor next to the filter and saves a chosen sort on the column', () => {
    const onChange = jest.fn();
    render(<CustomColumnConfig columns={columns} onChange={onChange} states={[]} types={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit filter for Urgent' }));
    choose('Sort by', 'Priority');
    expect(onChange).toHaveBeenCalledWith([{ id: 'c1', name: 'Urgent', order: 0, sort }]);
  });

  it('removes the sort key when the sort is cleared', () => {
    const onChange = jest.fn();
    const sorted = [{ id: 'c1', name: 'Urgent', order: 0, sort }] as never;
    render(<CustomColumnConfig columns={sorted} onChange={onChange} states={[]} types={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit filter for Urgent' }));
    choose('Sort by', 'No sort');
    const saved = (onChange.mock.calls[0][0] as Array<Record<string, unknown>>)[0]!;
    expect('sort' in saved).toBe(false);
  });

  it('mentions the sort in the column summary', () => {
    const sorted = [{ id: 'c1', name: 'Urgent', order: 0, sort }] as never;
    render(<CustomColumnConfig columns={sorted} onChange={jest.fn()} states={[]} types={[]} />);
    expect(screen.getByText(/sorted by priority/i)).toBeInTheDocument();
  });
});

describe('StateColumnConfig sort', () => {
  const states = [{ id: 's1', name: 'Todo', color: '#888', order: 0 }] as never;
  const columns = [{ id: 's1', name: 'Todo', stateId: 's1', order: 0 }] as never;

  it('lets a state column be sorted', () => {
    const onChange = jest.fn();
    render(<StateColumnConfig columns={columns} states={states} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sort cards in Todo' }));
    choose('Sort by', 'Created');
    expect(onChange).toHaveBeenCalledWith([
      {
        id: 's1',
        name: 'Todo',
        stateId: 's1',
        order: 0,
        sort: JSON.stringify({ criteria: [{ key: 'created', direction: 'asc' }] }),
      },
    ]);
  });

  it('removes the sort key when cleared', () => {
    const onChange = jest.fn();
    const sorted = [{ id: 's1', name: 'Todo', stateId: 's1', order: 0, sort }] as never;
    render(<StateColumnConfig columns={sorted} states={states} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sort cards in Todo' }));
    choose('Sort by', 'No sort');
    expect('sort' in (onChange.mock.calls[0][0] as Array<object>)[0]!).toBe(false);
  });

  it('lets a state column be sorted by state, and persists it', () => {
    const onChange = jest.fn();
    render(<StateColumnConfig columns={columns} states={states} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sort cards in Todo' }));
    choose('Sort by', 'State');
    expect(onChange).toHaveBeenCalledWith([
      {
        id: 's1',
        name: 'Todo',
        stateId: 's1',
        order: 0,
        sort: JSON.stringify({ criteria: [{ key: 'state', direction: 'asc' }] }),
      },
    ]);
  });
});

describe('BoardSettingsDialog sort', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'electronAPI', {
      value: { tag: { getAll: jest.fn().mockResolvedValue([]) } },
      writable: true,
      configurable: true,
    });
  });

  const board = (columns: unknown[]) =>
    ({ id: 'b1', name: 'Custom', boardType: 'custom', columns }) as never;

  const renderDialog = (b: never, onSave: jest.Mock) =>
    render(
      <BoardSettingsDialog
        open
        onClose={jest.fn()}
        actions={{ onSave }}
        board={b}
        states={[]}
        types={[]}
        projectId="p1"
      />
    );

  it('sends sort "" for a column whose sort was removed, so the CRDT key is deleted', () => {
    const onSave = jest.fn();
    renderDialog(board([{ id: 'c1', name: 'Urgent', order: 0, sort }]), onSave);
    fireEvent.click(screen.getByRole('button', { name: 'Edit filter for Urgent' }));
    choose('Sort by', 'No sort');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave.mock.calls[0][0].columns[0].sort).toBe('');
  });

  it('leaves columns that never had a sort untouched', () => {
    const onSave = jest.fn();
    renderDialog(board([{ id: 'c1', name: 'Urgent', order: 0 }]), onSave);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect('sort' in onSave.mock.calls[0][0].columns[0]).toBe(false);
  });

  it('passes a changed sort through as is', () => {
    const onSave = jest.fn();
    renderDialog(board([{ id: 'c1', name: 'Urgent', order: 0, sort }]), onSave);
    fireEvent.click(screen.getByRole('button', { name: 'Edit filter for Urgent' }));
    choose('Sort by direction', 'Lowest first');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(JSON.parse(onSave.mock.calls[0][0].columns[0].sort)).toEqual({
      criteria: [{ key: 'priority', direction: 'desc' }],
    });
  });

  it('does not send sort "" when creating a board', () => {
    const onSave = jest.fn();
    render(
      <BoardSettingsDialog
        open
        onClose={jest.fn()}
        actions={{ onSave }}
        states={[{ id: 's1', name: 'Todo', color: '#888', order: 0 } as never]}
        types={[]}
        projectId="p1"
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect('sort' in onSave.mock.calls[0][0].columns[0]).toBe(false);
  });
});
