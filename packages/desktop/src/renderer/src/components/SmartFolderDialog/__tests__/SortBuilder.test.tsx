/**
 * SortBuilder Component Tests
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { SortBuilder } from '../SortBuilder';
import type { SortConfig } from '@notecove/shared';

const defaultSort: SortConfig = {
  field: 'modified',
  direction: 'desc',
};

// Helper to get native select elements by their label text
function getNativeSelect(labelText: string): HTMLSelectElement {
  const label = screen.getByText(labelText, { selector: 'label' });
  const formControl = label.closest('.MuiFormControl-root');
  const select = formControl?.querySelector('select');
  if (!select) throw new Error(`No select found for label "${labelText}"`);
  return select;
}

describe('SortBuilder', () => {
  let onChange: jest.Mock;

  beforeEach(() => {
    onChange = jest.fn();
  });

  it('renders primary sort field select', () => {
    render(<SortBuilder value={defaultSort} onChange={onChange} />);
    expect(screen.getByText('Sort by', { selector: 'label' })).toBeInTheDocument();
    const select = getNativeSelect('Sort by');
    expect(select).toBeInTheDocument();
  });

  it('renders primary direction toggle', () => {
    render(<SortBuilder value={defaultSort} onChange={onChange} />);
    expect(screen.getByText('Asc')).toBeInTheDocument();
    expect(screen.getByText('Desc')).toBeInTheDocument();
  });

  it('shows all sort field options', () => {
    render(<SortBuilder value={defaultSort} onChange={onChange} />);

    const select = getNativeSelect('Sort by');
    const options = Array.from(select.options).map((opt) => opt.textContent);

    expect(options).toContain('Modified');
    expect(options).toContain('Created');
    expect(options).toContain('Title');
    expect(options).toContain('State');
    expect(options).toContain('Priority');
    expect(options).toContain('Type');
    expect(options).toContain('Project');
    expect(options).toContain('Manual');
  });

  it('calls onChange when primary field changes', () => {
    render(<SortBuilder value={defaultSort} onChange={onChange} />);

    const select = getNativeSelect('Sort by');
    fireEvent.change(select, { target: { value: 'title' } });

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ field: 'title' }));
  });

  it('calls onChange when primary direction changes', () => {
    render(<SortBuilder value={defaultSort} onChange={onChange} />);

    fireEvent.click(screen.getByText('Asc'));

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ field: 'modified', direction: 'asc' })
    );
  });

  it('pre-fills values from value prop', () => {
    const sort: SortConfig = { field: 'title', direction: 'asc' };
    render(<SortBuilder value={sort} onChange={onChange} />);

    const select = getNativeSelect('Sort by');
    expect(select.value).toBe('title');

    const ascButton = screen.getByText('Asc');
    expect(ascButton.closest('button')).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows secondary sort section when primary is not manual', () => {
    render(<SortBuilder value={defaultSort} onChange={onChange} />);
    expect(screen.getByText('Then by', { selector: 'label' })).toBeInTheDocument();
  });

  it('hides secondary sort when primary is manual', () => {
    const sort: SortConfig = { field: 'manual', direction: 'asc' };
    render(<SortBuilder value={sort} onChange={onChange} />);
    expect(screen.queryByText('Then by', { selector: 'label' })).not.toBeInTheDocument();
  });

  it('calls onChange with secondary field', () => {
    render(<SortBuilder value={defaultSort} onChange={onChange} />);

    const select = getNativeSelect('Then by');
    fireEvent.change(select, { target: { value: 'title' } });

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        secondaryField: 'title',
      })
    );
  });

  it('includes None option in secondary field', () => {
    render(<SortBuilder value={defaultSort} onChange={onChange} />);

    const select = getNativeSelect('Then by');
    const options = Array.from(select.options).map((opt) => opt.textContent);
    expect(options).toContain('None');
  });
});
