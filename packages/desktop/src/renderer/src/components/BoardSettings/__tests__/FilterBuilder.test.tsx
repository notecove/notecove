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
  const tags = ['urgent', '1.1', 'review'];
  const chip = (tag: string, state: string) =>
    screen.getByRole('button', { name: `#${tag}, ${state}` });

  beforeEach(() => {
    noop.mockClear();
  });

  it('renders no Tags section when tags prop is not provided', () => {
    render(<FilterBuilder filter={undefined} onChange={noop} />);
    expect(screen.queryByText('Tags')).not.toBeInTheDocument();
  });

  it('renders a searchable Tags section with a chip per tag when tags are provided', () => {
    render(<FilterBuilder filter={undefined} onChange={noop} tags={tags} />);
    expect(screen.getByText('Tags')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Search tags' })).toBeInTheDocument();
    chip('urgent', 'not selected');
    chip('1.1', 'not selected');
    chip('review', 'not selected');
  });

  it('shows tags in filter.tagIds as included and filter.excludeTagIds as excluded', () => {
    const filter = JSON.stringify({ tagIds: ['urgent'], excludeTagIds: ['review'] });
    render(<FilterBuilder filter={filter} onChange={noop} tags={tags} />);
    chip('urgent', 'included');
    chip('review', 'excluded');
    chip('1.1', 'not selected');
  });

  it('clicking a neutral tag adds it to tagIds in the emitted filter', () => {
    render(<FilterBuilder filter={undefined} onChange={noop} tags={tags} />);
    fireEvent.click(chip('urgent', 'not selected'));
    expect(parseFilter(noop.mock.calls[0][0])).toEqual({ tagIds: ['urgent'] });
  });

  it('clicking a second tag adds it alongside the first', () => {
    const filter = JSON.stringify({ tagIds: ['urgent'] });
    render(<FilterBuilder filter={filter} onChange={noop} tags={tags} />);
    fireEvent.click(chip('1.1', 'not selected'));
    expect(parseFilter(noop.mock.calls[0][0])).toEqual({ tagIds: ['urgent', '1.1'] });
  });

  it('clicking an included tag moves it to excludeTagIds', () => {
    const filter = JSON.stringify({ tagIds: ['urgent', '1.1'] });
    render(<FilterBuilder filter={filter} onChange={noop} tags={tags} />);
    fireEvent.click(chip('urgent', 'included'));
    expect(parseFilter(noop.mock.calls[0][0])).toEqual({
      tagIds: ['1.1'],
      excludeTagIds: ['urgent'],
    });
  });

  it('clicking an excluded tag removes it from the filter', () => {
    const filter = JSON.stringify({ tagIds: ['1.1'], excludeTagIds: ['urgent'] });
    render(<FilterBuilder filter={filter} onChange={noop} tags={tags} />);
    fireEvent.click(chip('urgent', 'excluded'));
    expect(parseFilter(noop.mock.calls[0][0])).toEqual({ tagIds: ['1.1'] });
  });

  it('clearing the last tag calls onChange with undefined (clears filter)', () => {
    const filter = JSON.stringify({ excludeTagIds: ['urgent'] });
    render(<FilterBuilder filter={filter} onChange={noop} tags={tags} />);
    fireEvent.click(chip('urgent', 'excluded'));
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

describe('FilterBuilder — relative date criteria', () => {
  const noop = jest.fn();
  const day = (y: number, m: number, d: number) => new Date(y, m - 1, d).getTime();

  beforeEach(() => {
    noop.mockClear();
  });

  it('renders two relative-date inputs', () => {
    render(<FilterBuilder filter={undefined} onChange={noop} />);
    expect(screen.getByLabelText('Created within (days)')).toHaveAttribute('type', 'number');
    expect(screen.getByLabelText('Modified within (days)')).toHaveAttribute('type', 'number');
  });

  it('entering a value sets createdWithinDays', () => {
    render(<FilterBuilder filter={undefined} onChange={noop} />);
    fireEvent.change(screen.getByLabelText('Created within (days)'), { target: { value: '7' } });
    expect(parseFilter(noop.mock.calls[0][0])).toEqual({ createdWithinDays: 7 });
  });

  it('entering a value sets modifiedWithinDays', () => {
    render(<FilterBuilder filter={undefined} onChange={noop} />);
    fireEvent.change(screen.getByLabelText('Modified within (days)'), { target: { value: '3' } });
    expect(parseFilter(noop.mock.calls[0][0])).toEqual({ modifiedWithinDays: 3 });
  });

  it('displays a stored value', () => {
    const filter = JSON.stringify({ createdWithinDays: 14, modifiedWithinDays: 2 });
    render(<FilterBuilder filter={filter} onChange={noop} />);
    expect(screen.getByLabelText('Created within (days)')).toHaveValue(14);
    expect(screen.getByLabelText('Modified within (days)')).toHaveValue(2);
  });

  it('clearing the input removes the key (and the filter when empty)', () => {
    const filter = JSON.stringify({ createdWithinDays: 7 });
    render(<FilterBuilder filter={filter} onChange={noop} />);
    fireEvent.change(screen.getByLabelText('Created within (days)'), { target: { value: '' } });
    expect(noop).toHaveBeenCalledWith(undefined);
  });

  it('a negative value is ignored (key not set)', () => {
    render(<FilterBuilder filter={undefined} onChange={noop} />);
    fireEvent.change(screen.getByLabelText('Created within (days)'), { target: { value: '-1' } });
    expect(noop).not.toHaveBeenCalled();
  });

  it('allows 0 as a valid value', () => {
    render(<FilterBuilder filter={undefined} onChange={noop} />);
    fireEvent.change(screen.getByLabelText('Modified within (days)'), { target: { value: '0' } });
    expect(parseFilter(noop.mock.calls[0][0])).toEqual({ modifiedWithinDays: 0 });
  });

  it('combines with an absolute date criterion', () => {
    const filter = JSON.stringify({ modifiedAfter: day(2026, 1, 15) });
    render(<FilterBuilder filter={filter} onChange={noop} />);
    fireEvent.change(screen.getByLabelText('Created within (days)'), { target: { value: '5' } });
    expect(parseFilter(noop.mock.calls[0][0])).toEqual({
      modifiedAfter: day(2026, 1, 15),
      createdWithinDays: 5,
    });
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
