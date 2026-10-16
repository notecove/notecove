/**
 * FilterBuilder Component Tests
 *
 * Tests for the blocker filter section of the kanban column filter UI.
 */

import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom';
import { FilterBuilder } from '../FilterBuilder';
import { parseFilter } from '@notecove/shared';

describe('FilterBuilder — blocker filter', () => {
  const noop = jest.fn();

  beforeEach(() => {
    noop.mockClear();
  });

  it('renders three individual blocker filter checkboxes', () => {
    render(<FilterBuilder filter={undefined} onChange={noop} />);
    expect(screen.getByLabelText('No blockers')).toBeInTheDocument();
    expect(screen.getByLabelText('All blockers completed')).toBeInTheDocument();
    expect(screen.getByLabelText('Has uncompleted blockers')).toBeInTheDocument();
  });

  it('all blocker checkboxes are unchecked when no filter', () => {
    render(<FilterBuilder filter={undefined} onChange={noop} />);
    expect(screen.getByLabelText('No blockers')).not.toBeChecked();
    expect(screen.getByLabelText('All blockers completed')).not.toBeChecked();
    expect(screen.getByLabelText('Has uncompleted blockers')).not.toBeChecked();
  });

  it('checks the correct boxes when filter has blockerFilter: [none]', () => {
    const filter = JSON.stringify({ blockerFilter: ['none'] });
    render(<FilterBuilder filter={filter} onChange={noop} />);
    expect(screen.getByLabelText('No blockers')).toBeChecked();
    expect(screen.getByLabelText('All blockers completed')).not.toBeChecked();
    expect(screen.getByLabelText('Has uncompleted blockers')).not.toBeChecked();
  });

  it('checks multiple boxes when filter has blockerFilter: [none, all-completed]', () => {
    const filter = JSON.stringify({ blockerFilter: ['none', 'all-completed'] });
    render(<FilterBuilder filter={filter} onChange={noop} />);
    expect(screen.getByLabelText('No blockers')).toBeChecked();
    expect(screen.getByLabelText('All blockers completed')).toBeChecked();
    expect(screen.getByLabelText('Has uncompleted blockers')).not.toBeChecked();
  });

  it('clicking No blockers checkbox adds none to blockerFilter', () => {
    render(<FilterBuilder filter={undefined} onChange={noop} />);
    fireEvent.click(screen.getByLabelText('No blockers'));
    expect(noop).toHaveBeenCalledWith(expect.stringContaining('"none"'));
    const parsed = parseFilter(noop.mock.calls[0][0]);
    expect(parsed?.blockerFilter).toContain('none');
  });

  it('clicking All blockers completed checkbox adds all-completed to blockerFilter', () => {
    render(<FilterBuilder filter={undefined} onChange={noop} />);
    fireEvent.click(screen.getByLabelText('All blockers completed'));
    const parsed = parseFilter(noop.mock.calls[0][0]);
    expect(parsed?.blockerFilter).toContain('all-completed');
  });

  it('clicking Has uncompleted blockers checkbox adds has-uncompleted to blockerFilter', () => {
    render(<FilterBuilder filter={undefined} onChange={noop} />);
    fireEvent.click(screen.getByLabelText('Has uncompleted blockers'));
    const parsed = parseFilter(noop.mock.calls[0][0]);
    expect(parsed?.blockerFilter).toContain('has-uncompleted');
  });

  it('unchecking the only checked box calls onChange with undefined', () => {
    const filter = JSON.stringify({ blockerFilter: ['none'] });
    render(<FilterBuilder filter={filter} onChange={noop} />);
    fireEvent.click(screen.getByLabelText('No blockers'));
    expect(noop).toHaveBeenCalledWith(undefined);
  });

  it('unchecking one of two checked boxes leaves the other', () => {
    const filter = JSON.stringify({ blockerFilter: ['none', 'all-completed'] });
    render(<FilterBuilder filter={filter} onChange={noop} />);
    fireEvent.click(screen.getByLabelText('No blockers'));
    const parsed = parseFilter(noop.mock.calls[0][0]);
    expect(parsed?.blockerFilter).not.toContain('none');
    expect(parsed?.blockerFilter).toContain('all-completed');
  });

  it('migrates old hasBlockers: true filter to has-uncompleted checkbox', () => {
    const filter = JSON.stringify({ hasBlockers: true });
    render(<FilterBuilder filter={filter} onChange={noop} />);
    expect(screen.getByLabelText('Has uncompleted blockers')).toBeChecked();
    expect(screen.getByLabelText('No blockers')).not.toBeChecked();
    expect(screen.getByLabelText('All blockers completed')).not.toBeChecked();
  });

  it('migrates old hasBlockers: false filter to none + all-completed checkboxes', () => {
    const filter = JSON.stringify({ hasBlockers: false });
    render(<FilterBuilder filter={filter} onChange={noop} />);
    expect(screen.getByLabelText('No blockers')).toBeChecked();
    expect(screen.getByLabelText('All blockers completed')).toBeChecked();
    expect(screen.getByLabelText('Has uncompleted blockers')).not.toBeChecked();
  });
});

describe('FilterBuilder — hashtag filter', () => {
  const noop = jest.fn();
  const tags = ['#urgent', '#1.1', '#review'];

  beforeEach(() => {
    noop.mockClear();
  });

  it('renders no Tags section when tags prop is not provided', () => {
    render(<FilterBuilder filter={undefined} onChange={noop} />);
    expect(screen.queryByText('Tags')).not.toBeInTheDocument();
  });

  it('renders Tags section with checkboxes when tags prop is provided', () => {
    render(<FilterBuilder filter={undefined} onChange={noop} tags={tags} />);
    expect(screen.getByText('Tags')).toBeInTheDocument();
    expect(screen.getByLabelText('#urgent')).toBeInTheDocument();
    expect(screen.getByLabelText('#1.1')).toBeInTheDocument();
    expect(screen.getByLabelText('#review')).toBeInTheDocument();
  });

  it('all tag checkboxes are unchecked when filter has no tagIds', () => {
    render(<FilterBuilder filter={undefined} onChange={noop} tags={tags} />);
    expect(screen.getByLabelText('#urgent')).not.toBeChecked();
    expect(screen.getByLabelText('#1.1')).not.toBeChecked();
    expect(screen.getByLabelText('#review')).not.toBeChecked();
  });

  it('checks the tag checkbox when filter.tagIds contains that tag', () => {
    const filter = JSON.stringify({ tagIds: ['#urgent'] });
    render(<FilterBuilder filter={filter} onChange={noop} tags={tags} />);
    expect(screen.getByLabelText('#urgent')).toBeChecked();
    expect(screen.getByLabelText('#1.1')).not.toBeChecked();
  });

  it('clicking a tag checkbox adds it to tagIds in the emitted filter', () => {
    render(<FilterBuilder filter={undefined} onChange={noop} tags={tags} />);
    fireEvent.click(screen.getByLabelText('#urgent'));
    const parsed = parseFilter(noop.mock.calls[0][0]);
    expect(parsed?.tagIds).toContain('#urgent');
  });

  it('clicking a second tag adds it alongside the first', () => {
    render(<FilterBuilder filter={undefined} onChange={noop} tags={tags} />);
    fireEvent.click(screen.getByLabelText('#urgent'));
    const filter1 = noop.mock.calls[0][0];
    cleanup();
    render(<FilterBuilder filter={filter1} onChange={noop} tags={tags} />);
    fireEvent.click(screen.getByLabelText('#1.1'));
    const parsed = parseFilter(noop.mock.calls[1][0]);
    expect(parsed?.tagIds).toContain('#urgent');
    expect(parsed?.tagIds).toContain('#1.1');
  });

  it('clicking a checked tag checkbox removes it from tagIds', () => {
    const filter = JSON.stringify({ tagIds: ['#urgent', '#1.1'] });
    render(<FilterBuilder filter={filter} onChange={noop} tags={tags} />);
    fireEvent.click(screen.getByLabelText('#urgent'));
    const parsed = parseFilter(noop.mock.calls[0][0]);
    expect(parsed?.tagIds).not.toContain('#urgent');
    expect(parsed?.tagIds).toContain('#1.1');
  });

  it('unchecking the last tag calls onChange with undefined (clears filter)', () => {
    const filter = JSON.stringify({ tagIds: ['#urgent'] });
    render(<FilterBuilder filter={filter} onChange={noop} tags={tags} />);
    fireEvent.click(screen.getByLabelText('#urgent'));
    expect(noop).toHaveBeenCalledWith(undefined);
  });
});

describe('FilterBuilder — subtree criterion', () => {
  const noop = jest.fn();
  const tasks = [
    { id: 't1', slug: 'PRJ-1', title: 'Epic' },
    { id: 't2', slug: 'PRJ-2', title: 'Child' },
  ];

  beforeEach(() => {
    noop.mockClear();
  });

  it('shows the selected subtree root in a picker when tasks are provided', () => {
    render(
      <FilterBuilder
        filter={JSON.stringify({ subtreeTaskId: 't2' })}
        onChange={noop}
        tasks={tasks}
      />
    );
    expect(screen.getByRole('combobox', { name: /subtree/i })).toHaveValue('PRJ-2 Child');
  });

  it('choosing a task sets subtreeTaskId', () => {
    render(<FilterBuilder filter={undefined} onChange={noop} tasks={tasks} />);
    fireEvent.mouseDown(screen.getByRole('combobox', { name: /subtree/i }));
    fireEvent.click(screen.getByRole('option', { name: /PRJ-1 Epic/ }));
    expect(parseFilter(noop.mock.calls[0][0])?.subtreeTaskId).toBe('t1');
  });

  it('clearing the picker removes subtreeTaskId (and the filter if it was the only criterion)', () => {
    render(
      <FilterBuilder
        filter={JSON.stringify({ subtreeTaskId: 't2' })}
        onChange={noop}
        tasks={tasks}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /clear/i, hidden: true }));
    expect(noop).toHaveBeenCalledWith(undefined);
  });

  it('without a task list, a set subtree shows a removable chip', () => {
    render(<FilterBuilder filter={JSON.stringify({ subtreeTaskId: 't2' })} onChange={noop} />);
    expect(screen.getByText(/Subtree of t2/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /remove subtree/i }));
    expect(noop).toHaveBeenCalledWith(undefined);
  });

  it('keeps the subtree when other criteria change', () => {
    render(
      <FilterBuilder
        filter={JSON.stringify({ subtreeTaskId: 't2' })}
        onChange={noop}
        tasks={tasks}
      />
    );
    fireEvent.click(screen.getByLabelText('No blockers'));
    const parsed = parseFilter(noop.mock.calls[0][0]);
    expect(parsed?.subtreeTaskId).toBe('t2');
    expect(parsed?.blockerFilter).toEqual(['none']);
  });
});

describe('FilterBuilder — date criteria', () => {
  const noop = jest.fn();
  const day = (y: number, m: number, d: number) => new Date(y, m - 1, d).getTime();

  beforeEach(() => {
    noop.mockClear();
  });

  it('renders four date inputs', () => {
    render(<FilterBuilder filter={undefined} onChange={noop} />);
    for (const label of ['Created from', 'Created to', 'Modified from', 'Modified to']) {
      expect(screen.getByLabelText(label)).toHaveAttribute('type', 'date');
    }
  });

  it('"from" sets xAfter to the start of that day', () => {
    render(<FilterBuilder filter={undefined} onChange={noop} />);
    fireEvent.change(screen.getByLabelText('Created from'), { target: { value: '2026-01-15' } });
    expect(parseFilter(noop.mock.calls[0][0])).toEqual({ createdAfter: day(2026, 1, 15) });
  });

  it('"to" is inclusive: sets xBefore to the start of the next day', () => {
    render(<FilterBuilder filter={undefined} onChange={noop} />);
    fireEvent.change(screen.getByLabelText('Modified to'), { target: { value: '2026-01-15' } });
    expect(parseFilter(noop.mock.calls[0][0])).toEqual({ modifiedBefore: day(2026, 1, 16) });
  });

  it('displays stored values as local dates', () => {
    const filter = JSON.stringify({
      createdAfter: day(2026, 1, 15),
      createdBefore: day(2026, 1, 16),
    });
    render(<FilterBuilder filter={filter} onChange={noop} />);
    expect(screen.getByLabelText('Created from')).toHaveValue('2026-01-15');
    expect(screen.getByLabelText('Created to')).toHaveValue('2026-01-15');
  });

  it('clearing a date input removes the key (and the filter when empty)', () => {
    const filter = JSON.stringify({ createdAfter: day(2026, 1, 15) });
    render(<FilterBuilder filter={filter} onChange={noop} />);
    fireEvent.change(screen.getByLabelText('Created from'), { target: { value: '' } });
    expect(noop).toHaveBeenCalledWith(undefined);
  });
});

describe('FilterBuilder — completion status', () => {
  const noop = jest.fn();

  beforeEach(() => {
    noop.mockClear();
  });

  it('defaults to Any and exposes no mixed-state checkbox', () => {
    const { container } = render(<FilterBuilder filter={undefined} onChange={noop} />);
    expect(screen.getByRole('radio', { name: 'Any' })).toBeChecked();
    expect(container.querySelector('[aria-checked="mixed"]')).toBeNull();
  });

  it('selecting Completed only sets isTerminal true; Any clears it', () => {
    render(<FilterBuilder filter={undefined} onChange={noop} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Completed only' }));
    expect(parseFilter(noop.mock.calls[0][0])).toEqual({ isTerminal: true });

    cleanup();
    noop.mockClear();
    render(<FilterBuilder filter={JSON.stringify({ isTerminal: false })} onChange={noop} />);
    expect(screen.getByRole('radio', { name: 'In progress only' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Any' }));
    expect(noop).toHaveBeenCalledWith(undefined);
  });
});
