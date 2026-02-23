/**
 * FilterBuilder Component Tests (Basic sections)
 *
 * Tests item types, text search, and combine mode sections.
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { FilterBuilder } from '../FilterBuilder';
import type { FilterConfig } from '@notecove/shared';

const defaultFilter: FilterConfig = {
  version: 1,
  itemTypes: ['note', 'task'],
  folderIds: null,
  includeSubfolders: true,
  tagFilter: null,
  textSearch: null,
  createdAfter: null,
  createdBefore: null,
  modifiedAfter: null,
  modifiedBefore: null,
  combineMode: 'and',
};

describe('FilterBuilder', () => {
  let onChange: jest.Mock;

  beforeEach(() => {
    onChange = jest.fn();
  });

  // --- Item Types Section ---

  it('renders item type checkboxes', () => {
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);
    expect(screen.getByLabelText('Notes')).toBeInTheDocument();
    expect(screen.getByLabelText('Tasks')).toBeInTheDocument();
  });

  it('pre-checks item types from value prop', () => {
    const filter: FilterConfig = { ...defaultFilter, itemTypes: ['note'] };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);

    expect(screen.getByLabelText('Notes')).toBeChecked();
    expect(screen.getByLabelText('Tasks')).not.toBeChecked();
  });

  it('calls onChange when toggling item type on', () => {
    const filter: FilterConfig = { ...defaultFilter, itemTypes: ['note'] };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);

    fireEvent.click(screen.getByLabelText('Tasks'));

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ itemTypes: ['note', 'task'] }));
  });

  it('calls onChange when toggling item type off', () => {
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);

    fireEvent.click(screen.getByLabelText('Notes'));

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ itemTypes: ['task'] }));
  });

  it('prevents unchecking last item type', () => {
    const filter: FilterConfig = { ...defaultFilter, itemTypes: ['note'] };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);

    fireEvent.click(screen.getByLabelText('Notes'));

    // Should NOT have called onChange since it would leave itemTypes empty
    expect(onChange).not.toHaveBeenCalled();
  });

  // --- Text Search Section ---

  it('renders text search input', () => {
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);
    expect(screen.getByLabelText('Text search')).toBeInTheDocument();
  });

  it('pre-fills text search from value prop', () => {
    const filter: FilterConfig = { ...defaultFilter, textSearch: 'hello world' };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);

    const input: HTMLInputElement = screen.getByLabelText('Text search');
    expect(input.value).toBe('hello world');
  });

  it('calls onChange when text search changes', () => {
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);

    fireEvent.change(screen.getByLabelText('Text search'), {
      target: { value: 'search term' },
    });

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ textSearch: 'search term' }));
  });

  it('sets textSearch to null when input is cleared', () => {
    const filter: FilterConfig = { ...defaultFilter, textSearch: 'hello' };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);

    fireEvent.change(screen.getByLabelText('Text search'), {
      target: { value: '' },
    });

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ textSearch: null }));
  });

  // --- Combine Mode Section ---

  it('renders combine mode radio buttons', () => {
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);
    expect(screen.getByLabelText('All conditions (AND)')).toBeInTheDocument();
    expect(screen.getByLabelText('Any condition (OR)')).toBeInTheDocument();
  });

  it('pre-selects combine mode from value prop', () => {
    const filter: FilterConfig = { ...defaultFilter, combineMode: 'or' };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);

    expect(screen.getByLabelText('Any condition (OR)')).toBeChecked();
  });

  it('calls onChange when combine mode changes', () => {
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);

    fireEvent.click(screen.getByLabelText('Any condition (OR)'));

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ combineMode: 'or' }));
  });
});
