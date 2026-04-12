/**
 * FilterBuilder Component Tests
 *
 * Tests for the blocker filter section of the kanban column filter UI.
 */

import { render, screen, fireEvent } from '@testing-library/react';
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
