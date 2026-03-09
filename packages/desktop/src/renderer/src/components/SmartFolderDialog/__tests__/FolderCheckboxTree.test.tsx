/**
 * FolderCheckboxTree Component Tests
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { FolderCheckboxTree } from '../FolderCheckboxTree';
import type { FolderData } from '../FolderCheckboxTree';

const flatFolders: FolderData[] = [
  { id: 'f1', name: 'Alpha', parentId: null, order: 0 },
  { id: 'f2', name: 'Beta', parentId: null, order: 1 },
  { id: 'f3', name: 'Gamma', parentId: null, order: 2 },
  { id: 'f4', name: 'Alpha-Child-1', parentId: 'f1', order: 0 },
  { id: 'f5', name: 'Alpha-Child-2', parentId: 'f1', order: 1 },
  { id: 'f6', name: 'Beta-Child', parentId: 'f2', order: 0 },
];

describe('FolderCheckboxTree', () => {
  it('renders root-level folders', () => {
    render(<FolderCheckboxTree folders={flatFolders} selectedIds={[]} onChange={jest.fn()} />);
    expect(screen.getByText('Alpha')).toBeInTheDocument();
    expect(screen.getByText('Beta')).toBeInTheDocument();
    expect(screen.getByText('Gamma')).toBeInTheDocument();
  });

  it('renders child folders under their parents', () => {
    render(<FolderCheckboxTree folders={flatFolders} selectedIds={[]} onChange={jest.fn()} />);
    expect(screen.getByText('Alpha-Child-1')).toBeInTheDocument();
    expect(screen.getByText('Alpha-Child-2')).toBeInTheDocument();
    expect(screen.getByText('Beta-Child')).toBeInTheDocument();
  });

  it('renders folders in tree order (root sorted by order, children sorted by order)', () => {
    // order: Alpha(0), Beta(1), Gamma(2) — verified by DOM label order below
    render(<FolderCheckboxTree folders={flatFolders} selectedIds={[]} onChange={jest.fn()} />);
    const labels = screen.getAllByRole('checkbox').map((cb) => cb.closest('label')?.textContent);
    // Alpha comes before Beta before Gamma at root level
    const alphaIdx = labels.findIndex((t) => t?.includes('Alpha') && !t.includes('Child'));
    const betaIdx = labels.findIndex((t) => t?.includes('Beta') && !t.includes('Child'));
    const gammaIdx = labels.findIndex((t) => t?.includes('Gamma'));
    expect(alphaIdx).toBeLessThan(betaIdx);
    expect(betaIdx).toBeLessThan(gammaIdx);
  });

  it('shows checked state for selectedIds', () => {
    render(
      <FolderCheckboxTree folders={flatFolders} selectedIds={['f1', 'f4']} onChange={jest.fn()} />
    );
    const checkboxes = screen.getAllByRole('checkbox');
    const alphaCheckbox = checkboxes.find((cb) =>
      cb.closest('label')?.textContent?.includes('Alpha')
    );
    const child1Checkbox = checkboxes.find((cb) =>
      cb.closest('label')?.textContent?.includes('Alpha-Child-1')
    );
    expect(alphaCheckbox).toBeChecked();
    expect(child1Checkbox).toBeChecked();
  });

  it('calls onChange with added id when unchecked folder is clicked', () => {
    const onChange = jest.fn();
    render(<FolderCheckboxTree folders={flatFolders} selectedIds={['f2']} onChange={onChange} />);
    const checkboxes = screen.getAllByRole('checkbox');
    const alphaCheckbox = checkboxes.find(
      (cb) =>
        cb.closest('label')?.textContent?.includes('Alpha') &&
        !cb.closest('label')?.textContent?.includes('Child')
    )!;
    fireEvent.click(alphaCheckbox);
    expect(onChange).toHaveBeenCalledWith(expect.arrayContaining(['f1', 'f2']));
  });

  it('calls onChange with removed id when checked folder is clicked', () => {
    const onChange = jest.fn();
    render(
      <FolderCheckboxTree folders={flatFolders} selectedIds={['f1', 'f2']} onChange={onChange} />
    );
    const checkboxes = screen.getAllByRole('checkbox');
    const alphaCheckbox = checkboxes.find(
      (cb) =>
        cb.closest('label')?.textContent?.includes('Alpha') &&
        !cb.closest('label')?.textContent?.includes('Child')
    )!;
    fireEvent.click(alphaCheckbox);
    expect(onChange).toHaveBeenCalledWith(['f2']);
  });

  it('renders nothing when folders array is empty', () => {
    const { container } = render(
      <FolderCheckboxTree folders={[]} selectedIds={[]} onChange={jest.fn()} />
    );
    expect(container.firstChild).toBeNull();
  });

  it('applies deeper indentation for nested folders', () => {
    render(<FolderCheckboxTree folders={flatFolders} selectedIds={[]} onChange={jest.fn()} />);
    // Child items should have a data-depth attribute > 0 or a padding style
    const child1 = screen.getByText('Alpha-Child-1').closest('[data-depth]');
    const root = screen.getByText('Alpha').closest('[data-depth]');
    const childDepth = Number(child1?.getAttribute('data-depth'));
    const rootDepth = Number(root?.getAttribute('data-depth'));
    expect(childDepth).toBeGreaterThan(rootDepth);
  });
});
