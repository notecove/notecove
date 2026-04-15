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
