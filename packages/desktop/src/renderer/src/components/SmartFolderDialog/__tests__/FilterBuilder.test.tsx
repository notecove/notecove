/**
 * FilterBuilder Component Tests
 *
 * Tests all filter sections: item types, text search, combine mode,
 * date filters, folder scope, tags, and task filters.
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { FilterBuilder } from '../FilterBuilder';
import type { FilterConfig } from '@notecove/shared';

const noop = () => {};

const mockFolderList = jest.fn().mockResolvedValue([]);
const mockTagGetAll = jest.fn().mockResolvedValue([]);
const mockProjectList = jest.fn().mockResolvedValue([]);
const mockProjectGetStates = jest.fn().mockResolvedValue([]);
const mockProjectGetTypes = jest.fn().mockResolvedValue([]);

beforeAll(() => {
  Object.defineProperty(window, 'electronAPI', {
    value: {
      folder: {
        list: mockFolderList,
        get: jest.fn(),
        create: jest.fn(),
        delete: jest.fn(),
        onUpdated: jest.fn().mockReturnValue(noop),
      },
      tag: {
        getAll: mockTagGetAll,
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
        onCreated: jest.fn().mockReturnValue(noop),
        onUpdated: jest.fn().mockReturnValue(noop),
        onDeleted: jest.fn().mockReturnValue(noop),
      },
      project: {
        list: mockProjectList,
        getStates: mockProjectGetStates,
        getTypes: mockProjectGetTypes,
        onCreated: jest.fn().mockReturnValue(noop),
        onUpdated: jest.fn().mockReturnValue(noop),
        onDeleted: jest.fn().mockReturnValue(noop),
      },
    },
    writable: true,
  });
});

beforeEach(() => {
  jest.clearAllMocks();
  mockFolderList.mockResolvedValue([]);
  mockTagGetAll.mockResolvedValue([]);
  mockProjectList.mockResolvedValue([]);
  mockProjectGetStates.mockResolvedValue([]);
  mockProjectGetTypes.mockResolvedValue([]);
});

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

  // --- Date Filters Section ---

  it('renders date filter inputs', () => {
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);
    expect(screen.getByLabelText('Created after')).toBeInTheDocument();
    expect(screen.getByLabelText('Created before')).toBeInTheDocument();
    expect(screen.getByLabelText('Modified after')).toBeInTheDocument();
    expect(screen.getByLabelText('Modified before')).toBeInTheDocument();
  });

  it('pre-fills date values from value prop', () => {
    // 2024-01-15 as timestamp
    const ts = new Date('2024-01-15').getTime();
    const filter: FilterConfig = { ...defaultFilter, createdAfter: ts };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);

    const input: HTMLInputElement = screen.getByLabelText('Created after');
    expect(input.value).toBe('2024-01-15');
  });

  it('calls onChange when date filter changes', () => {
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);

    fireEvent.change(screen.getByLabelText('Created after'), {
      target: { value: '2024-06-01' },
    });

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        createdAfter: new Date('2024-06-01').getTime(),
      })
    );
  });

  it('sets date to null when cleared', () => {
    const ts = new Date('2024-01-15').getTime();
    const filter: FilterConfig = { ...defaultFilter, createdAfter: ts };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);

    fireEvent.change(screen.getByLabelText('Created after'), {
      target: { value: '' },
    });

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ createdAfter: null }));
  });

  // --- Folder Scope Section ---

  it('renders folder scope radio buttons', () => {
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);
    expect(screen.getByLabelText('All folders')).toBeInTheDocument();
    expect(screen.getByLabelText('Specific folders')).toBeInTheDocument();
  });

  it('shows folder select when specific folders is chosen', async () => {
    mockFolderList.mockResolvedValue([
      { id: 'f-1', name: 'Folder A', parentId: null, sdId: 'sd-1', deleted: false },
    ]);
    const filter: FilterConfig = { ...defaultFilter, folderIds: ['f-1'] };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);

    await waitFor(() => {
      expect(screen.getByLabelText('Specific folders')).toBeChecked();
    });
  });

  it('shows folders as checkboxes (not a native select) when specific folders mode is active', async () => {
    mockFolderList.mockResolvedValue([
      { id: 'f-1', name: 'Alpha', parentId: null, sdId: 'sd-1', order: 0, deleted: false },
      { id: 'f-2', name: 'Beta', parentId: null, sdId: 'sd-1', order: 1, deleted: false },
    ]);
    const filter: FilterConfig = { ...defaultFilter, folderIds: [] };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);

    await waitFor(() => {
      expect(screen.getByText('Alpha')).toBeInTheDocument();
      expect(screen.getByText('Beta')).toBeInTheDocument();
    });
    // Should be checkboxes, not a <select> element
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('renders child folders indented under parents in specific folders mode', async () => {
    mockFolderList.mockResolvedValue([
      { id: 'f-1', name: 'Parent', parentId: null, sdId: 'sd-1', order: 0, deleted: false },
      { id: 'f-2', name: 'Child', parentId: 'f-1', sdId: 'sd-1', order: 0, deleted: false },
    ]);
    const filter: FilterConfig = { ...defaultFilter, folderIds: [] };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);

    await waitFor(() => {
      expect(screen.getByText('Parent')).toBeInTheDocument();
      expect(screen.getByText('Child')).toBeInTheDocument();
    });

    const childEl = screen.getByText('Child').closest('[data-depth]');
    const parentEl = screen.getByText('Parent').closest('[data-depth]');
    expect(Number(childEl?.getAttribute('data-depth'))).toBeGreaterThan(
      Number(parentEl?.getAttribute('data-depth'))
    );
  });

  it('calls onChange when a folder checkbox is clicked', async () => {
    mockFolderList.mockResolvedValue([
      { id: 'f-1', name: 'Alpha', parentId: null, sdId: 'sd-1', order: 0, deleted: false },
    ]);
    const filter: FilterConfig = { ...defaultFilter, folderIds: [] };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);

    await waitFor(() => expect(screen.getByText('Alpha')).toBeInTheDocument());

    const checkboxes = screen.getAllByRole('checkbox');
    const alphaCheckbox = checkboxes.find((cb) =>
      cb.closest('label')?.textContent?.includes('Alpha')
    )!;
    fireEvent.click(alphaCheckbox);

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ folderIds: ['f-1'] }));
  });

  it('renders include subfolders checkbox', () => {
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);
    expect(screen.getByLabelText('Include subfolders')).toBeInTheDocument();
  });

  it('calls onChange when toggling include subfolders', () => {
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);

    fireEvent.click(screen.getByLabelText('Include subfolders'));

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ includeSubfolders: false }));
  });

  // --- Task Filters Section ---

  it('shows task filters section when Tasks is checked', () => {
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);
    expect(screen.getByText('Task Filters')).toBeInTheDocument();
  });

  it('hides task filters section when only Notes is checked', () => {
    const filter: FilterConfig = { ...defaultFilter, itemTypes: ['note'] };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);
    expect(screen.queryByText('Task Filters')).not.toBeInTheDocument();
  });

  it('renders terminal state radio buttons in task filters', () => {
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);
    expect(screen.getByLabelText('All tasks')).toBeInTheDocument();
    expect(screen.getByLabelText('Active only')).toBeInTheDocument();
    expect(screen.getByLabelText('Completed only')).toBeInTheDocument();
  });

  it('renders priority range selects', () => {
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);
    expect(screen.getByLabelText('Min priority')).toBeInTheDocument();
    expect(screen.getByLabelText('Max priority')).toBeInTheDocument();
  });

  it('priority selects show semantic priority labels', () => {
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);
    // The selects should render with the currently selected value visible
    // When value is null/'', the "Any" option is active
    const minSelect = screen.getByLabelText('Min priority');
    expect(minSelect).toBeInTheDocument();
  });

  it('calls onChange when terminal state changes', () => {
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);

    fireEvent.click(screen.getByLabelText('Active only'));

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        task: expect.objectContaining({ isTerminal: false }),
      })
    );
  });

  it('calls onChange when min priority changes', async () => {
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);

    // MUI Select: open the dropdown then click an option
    const minSelect = screen.getByLabelText('Min priority');
    fireEvent.mouseDown(minSelect);

    // 'Medium' appears in the open dropdown (value 3)
    const option = await screen.findByRole('option', { name: 'Medium' });
    fireEvent.click(option);

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        task: expect.objectContaining({ minPriority: 3 }),
      })
    );
  });

  // --- Tag Filter Section ---

  it('renders tag chips when tags are loaded and section is expanded', async () => {
    mockTagGetAll.mockResolvedValue([
      { id: 'tag-1', name: 'work', count: 5 },
      { id: 'tag-2', name: 'personal', count: 3 },
    ]);
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);
    fireEvent.click(screen.getByRole('checkbox', { name: /filter by tags/i }));

    await waitFor(() => {
      expect(screen.getByText(/#work/)).toBeInTheDocument();
      expect(screen.getByText(/#personal/)).toBeInTheDocument();
    });
  });

  const expandTagsSection = () => {
    fireEvent.click(screen.getByRole('checkbox', { name: /filter by tags/i }));
  };

  it('renders Tags section checkbox', async () => {
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);
    expect(screen.getByRole('checkbox', { name: /filter by tags/i })).toBeInTheDocument();
  });

  it('tags section is collapsed by default — tag chips not in DOM', async () => {
    mockTagGetAll.mockResolvedValue([{ id: 'tag-1', name: 'work', count: 5 }]);
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);
    // Wait for tags to load, but section is collapsed so chips should not render
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(/#work/)).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Search tags…')).not.toBeInTheDocument();
  });

  it('highlights included tags from value prop', async () => {
    mockTagGetAll.mockResolvedValue([{ id: 'tag-1', name: 'work', count: 5 }]);
    const filter: FilterConfig = {
      ...defaultFilter,
      tagFilter: { includeTagIds: ['tag-1'], excludeTagIds: null },
    };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);
    expandTagsSection();

    await waitFor(() => {
      const chip = screen.getByText(/#work/).closest('.MuiChip-root');
      expect(chip).toHaveClass('MuiChip-colorPrimary');
    });
  });

  it('highlights excluded tags from value prop', async () => {
    mockTagGetAll.mockResolvedValue([{ id: 'tag-1', name: 'work', count: 5 }]);
    const filter: FilterConfig = {
      ...defaultFilter,
      tagFilter: { includeTagIds: null, excludeTagIds: ['tag-1'] },
    };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);
    expandTagsSection();

    await waitFor(() => {
      const chip = screen.getByText(/#work/).closest('.MuiChip-root');
      expect(chip).toHaveClass('MuiChip-colorError');
    });
  });

  it('calls onChange with includeTagIds when clicking a neutral tag', async () => {
    mockTagGetAll.mockResolvedValue([{ id: 'tag-1', name: 'work', count: 5 }]);
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);
    expandTagsSection();

    await waitFor(() => {
      expect(screen.getByText(/#work/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText(/#work/).closest('.MuiChip-root')!);

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        tagFilter: {
          includeTagIds: ['tag-1'],
          excludeTagIds: null,
          includeTagNames: ['work'],
          excludeTagNames: null,
        },
      })
    );
  });

  it('calls onChange with excludeTagIds when clicking an included tag', async () => {
    mockTagGetAll.mockResolvedValue([{ id: 'tag-1', name: 'work', count: 5 }]);
    const filter: FilterConfig = {
      ...defaultFilter,
      tagFilter: { includeTagIds: ['tag-1'], excludeTagIds: null },
    };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);
    expandTagsSection();

    await waitFor(() => {
      expect(screen.getByText(/#work/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText(/#work/).closest('.MuiChip-root')!);

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        tagFilter: {
          includeTagIds: null,
          excludeTagIds: ['tag-1'],
          includeTagNames: null,
          excludeTagNames: ['work'],
        },
      })
    );
  });

  it('calls onChange with null tagFilter when clicking an excluded tag', async () => {
    mockTagGetAll.mockResolvedValue([{ id: 'tag-1', name: 'work', count: 5 }]);
    const filter: FilterConfig = {
      ...defaultFilter,
      tagFilter: { includeTagIds: null, excludeTagIds: ['tag-1'] },
    };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);
    expandTagsSection();

    await waitFor(() => {
      expect(screen.getByText(/#work/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText(/#work/).closest('.MuiChip-root')!);

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        tagFilter: null,
      })
    );
  });

  // --- Tag Search Widget ---

  it('tag search input is shown when tags section is expanded', async () => {
    mockTagGetAll.mockResolvedValue([
      { id: 'tag-1', name: 'alpha', count: 1 },
      { id: 'tag-2', name: 'beta', count: 1 },
      { id: 'tag-3', name: 'gamma', count: 1 },
    ]);
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);
    expandTagsSection();

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Search tags…')).toBeInTheDocument();
    });
  });

  it('filters tag chips when typing in the tag search input', async () => {
    mockTagGetAll.mockResolvedValue([
      { id: 'tag-1', name: 'alpha', count: 1 },
      { id: 'tag-2', name: 'beta', count: 1 },
      { id: 'tag-3', name: 'gamma', count: 1 },
      { id: 'tag-4', name: 'delta', count: 1 },
      { id: 'tag-5', name: 'epsilon', count: 1 },
      { id: 'tag-6', name: 'zeta', count: 1 },
    ]);
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);
    expandTagsSection();

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Search tags…')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText('Search tags…'), {
      target: { value: 'al' },
    });

    // 'alpha' matches 'al', others do not
    expect(screen.getByText(/#alpha/)).toBeInTheDocument();
    expect(screen.queryByText(/#beta/)).not.toBeInTheDocument();
    expect(screen.queryByText(/#gamma/)).not.toBeInTheDocument();
  });

  it('tag search is case-insensitive', async () => {
    mockTagGetAll.mockResolvedValue([
      { id: 'tag-1', name: 'Alpha', count: 1 },
      { id: 'tag-2', name: 'beta', count: 1 },
      { id: 'tag-3', name: 'gamma', count: 1 },
      { id: 'tag-4', name: 'delta', count: 1 },
      { id: 'tag-5', name: 'epsilon', count: 1 },
      { id: 'tag-6', name: 'zeta', count: 1 },
    ]);
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);
    expandTagsSection();

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Search tags…')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText('Search tags…'), {
      target: { value: 'ALPHA' },
    });

    expect(screen.getByText(/#Alpha/)).toBeInTheDocument();
    expect(screen.queryByText(/#beta/)).not.toBeInTheDocument();
  });

  // --- Project / State / Type / Boolean Filters ---

  const emptyTask = {
    projectIds: null,
    stateIds: null,
    isTerminal: null,
    typeIds: null,
    minPriority: null,
    maxPriority: null,
    hasParent: null,
    hasChildren: null,
    hasBlockers: null,
    hasUncompletedBlockers: null,
  };

  it('shows Projects section in task filters when projects exist', async () => {
    mockProjectList.mockResolvedValue([{ id: 'proj-1', name: 'Alpha Project', deleted: false }]);
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);
    await waitFor(() => {
      expect(screen.getByText('Projects')).toBeInTheDocument();
    });
  });

  it('hides Projects section when no projects exist', async () => {
    mockProjectList.mockResolvedValue([]);
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);
    await waitFor(() => {
      // Let async loads settle
      expect(screen.queryByText('Projects')).not.toBeInTheDocument();
    });
  });

  it('calls onChange with statesByProject when a project checkbox is checked', async () => {
    mockProjectList.mockResolvedValue([{ id: 'proj-1', name: 'Alpha Project', deleted: false }]);
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);
    await waitFor(() => screen.getByLabelText('Alpha Project'));

    fireEvent.click(screen.getByLabelText('Alpha Project'));

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        task: expect.objectContaining({ statesByProject: { 'proj-1': [] } }),
      })
    );
  });

  it('calls onChange removing project from statesByProject when an already-checked project is unchecked', async () => {
    mockProjectList.mockResolvedValue([{ id: 'proj-1', name: 'Alpha Project', deleted: false }]);
    const filter: FilterConfig = {
      ...defaultFilter,
      task: { ...emptyTask, statesByProject: { 'proj-1': [] } },
    };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);
    await waitFor(() => screen.getByLabelText('Alpha Project'));

    fireEvent.click(screen.getByLabelText('Alpha Project'));

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        task: expect.objectContaining({ statesByProject: null }),
      })
    );
  });

  it('hides States section when no projects are selected', async () => {
    mockProjectList.mockResolvedValue([{ id: 'proj-1', name: 'Alpha', deleted: false }]);
    mockProjectGetStates.mockResolvedValue([
      { id: 'state-1', name: 'In Progress', color: '#000', isTerminal: false, order: 0 },
    ]);
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);
    await waitFor(() => screen.getByText('Alpha'));
    expect(screen.queryByText('States')).not.toBeInTheDocument();
  });

  it('shows States section with project states when a project is selected', async () => {
    mockProjectList.mockResolvedValue([{ id: 'proj-1', name: 'Alpha', deleted: false }]);
    mockProjectGetStates.mockResolvedValue([
      { id: 'state-1', name: 'In Progress', color: '#000', isTerminal: false, order: 0 },
    ]);
    const filter: FilterConfig = {
      ...defaultFilter,
      task: { ...emptyTask, statesByProject: { 'proj-1': [] } },
    };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);
    await waitFor(() => {
      expect(screen.getByText('States')).toBeInTheDocument();
      expect(screen.getByLabelText('In Progress')).toBeInTheDocument();
    });
  });

  it('calls onChange with statesByProject when a state checkbox is checked', async () => {
    mockProjectList.mockResolvedValue([{ id: 'proj-1', name: 'Alpha', deleted: false }]);
    mockProjectGetStates.mockResolvedValue([
      { id: 'state-1', name: 'In Progress', color: '#000', isTerminal: false, order: 0 },
    ]);
    const filter: FilterConfig = {
      ...defaultFilter,
      task: { ...emptyTask, statesByProject: { 'proj-1': [] } },
    };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);
    await waitFor(() => screen.getByLabelText('In Progress'));

    fireEvent.click(screen.getByLabelText('In Progress'));

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        task: expect.objectContaining({ statesByProject: { 'proj-1': ['state-1'] } }),
      })
    );
  });

  it('clears state selections when a project is deselected', async () => {
    mockProjectList.mockResolvedValue([{ id: 'proj-1', name: 'Alpha', deleted: false }]);
    mockProjectGetStates.mockResolvedValue([
      { id: 'state-1', name: 'In Progress', color: '#000', isTerminal: false, order: 0 },
    ]);
    const filter: FilterConfig = {
      ...defaultFilter,
      task: { ...emptyTask, statesByProject: { 'proj-1': ['state-1'] } },
    };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);
    await waitFor(() => screen.getByLabelText('Alpha'));

    // Uncheck the project
    fireEvent.click(screen.getByLabelText('Alpha'));

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        task: expect.objectContaining({ statesByProject: null }),
      })
    );
  });

  it('hides Types section when no projects are selected', async () => {
    mockProjectList.mockResolvedValue([{ id: 'proj-1', name: 'Alpha', deleted: false }]);
    mockProjectGetTypes.mockResolvedValue([{ id: 'type-1', name: 'Bug', order: 0 }]);
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);
    await waitFor(() => screen.getByText('Alpha'));
    expect(screen.queryByText('Types')).not.toBeInTheDocument();
  });

  it('shows Types section with project types when a project is selected', async () => {
    mockProjectList.mockResolvedValue([{ id: 'proj-1', name: 'Alpha', deleted: false }]);
    mockProjectGetTypes.mockResolvedValue([{ id: 'type-1', name: 'Bug', order: 0 }]);
    const filter: FilterConfig = {
      ...defaultFilter,
      task: { ...emptyTask, statesByProject: { 'proj-1': [] } },
    };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);
    await waitFor(() => {
      expect(screen.getByText('Types')).toBeInTheDocument();
      expect(screen.getByLabelText('Bug')).toBeInTheDocument();
    });
  });

  it('calls onChange with typesByProject when a type checkbox is checked', async () => {
    mockProjectList.mockResolvedValue([{ id: 'proj-1', name: 'Alpha', deleted: false }]);
    mockProjectGetTypes.mockResolvedValue([{ id: 'type-1', name: 'Bug', order: 0 }]);
    const filter: FilterConfig = {
      ...defaultFilter,
      task: { ...emptyTask, statesByProject: { 'proj-1': [] } },
    };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);
    await waitFor(() => screen.getByLabelText('Bug'));

    fireEvent.click(screen.getByLabelText('Bug'));

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        task: expect.objectContaining({ typesByProject: { 'proj-1': ['type-1'] } }),
      })
    );
  });

  it('clears type selections when a project is deselected', async () => {
    mockProjectList.mockResolvedValue([{ id: 'proj-1', name: 'Alpha', deleted: false }]);
    mockProjectGetTypes.mockResolvedValue([{ id: 'type-1', name: 'Bug', order: 0 }]);
    const filter: FilterConfig = {
      ...defaultFilter,
      task: {
        ...emptyTask,
        statesByProject: { 'proj-1': [] },
        typesByProject: { 'proj-1': ['type-1'] },
      },
    };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);
    await waitFor(() => screen.getByLabelText('Alpha'));

    fireEvent.click(screen.getByLabelText('Alpha'));

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        task: expect.objectContaining({ statesByProject: null, typesByProject: null }),
      })
    );
  });

  it('pre-fills checked projects from value prop', async () => {
    mockProjectList.mockResolvedValue([
      { id: 'proj-1', name: 'Alpha', deleted: false },
      { id: 'proj-2', name: 'Beta', deleted: false },
    ]);
    const filter: FilterConfig = {
      ...defaultFilter,
      task: { ...emptyTask, statesByProject: { 'proj-1': [] } },
    };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);
    await waitFor(() => {
      expect(screen.getByLabelText('Alpha')).toBeChecked();
      expect(screen.getByLabelText('Beta')).not.toBeChecked();
    });
  });

  it('pre-fills checked states from value prop', async () => {
    mockProjectList.mockResolvedValue([{ id: 'proj-1', name: 'Alpha', deleted: false }]);
    mockProjectGetStates.mockResolvedValue([
      { id: 'state-1', name: 'In Progress', color: '#000', isTerminal: false, order: 0 },
      { id: 'state-2', name: 'Done', color: '#0f0', isTerminal: true, order: 1 },
    ]);
    const filter: FilterConfig = {
      ...defaultFilter,
      task: { ...emptyTask, statesByProject: { 'proj-1': ['state-1'] } },
    };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);
    await waitFor(() => {
      expect(screen.getByLabelText('In Progress')).toBeChecked();
      expect(screen.getByLabelText('Done')).not.toBeChecked();
    });
  });

  it('renders boolean filter selects in task filters section', () => {
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);
    expect(screen.getByLabelText('Has parent')).toBeInTheDocument();
    expect(screen.getByLabelText('Has children')).toBeInTheDocument();
    expect(screen.getByLabelText('Has blockers')).toBeInTheDocument();
    expect(screen.getByLabelText('Has uncompleted blockers')).toBeInTheDocument();
  });

  it('calls onChange with hasParent: true when Has parent is set to Yes', async () => {
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);

    fireEvent.mouseDown(screen.getByLabelText('Has parent'));
    const option = await screen.findByRole('option', { name: 'Yes' });
    fireEvent.click(option);

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        task: expect.objectContaining({ hasParent: true }),
      })
    );
  });

  it('calls onChange with hasParent: false when Has parent is set to No', async () => {
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);

    fireEvent.mouseDown(screen.getByLabelText('Has parent'));
    const option = await screen.findByRole('option', { name: 'No' });
    fireEvent.click(option);

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        task: expect.objectContaining({ hasParent: false }),
      })
    );
  });

  it('calls onChange with hasParent: null when Has parent is set to Any', async () => {
    const filter: FilterConfig = {
      ...defaultFilter,
      task: { ...emptyTask, hasParent: true },
    };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);

    fireEvent.mouseDown(screen.getByLabelText('Has parent'));
    const option = await screen.findByRole('option', { name: 'Any' });
    fireEvent.click(option);

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        task: expect.objectContaining({ hasParent: null }),
      })
    );
  });

  it('calls onChange with hasChildren: true when Has children is set to Yes', async () => {
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);

    fireEvent.mouseDown(screen.getByLabelText('Has children'));
    const option = await screen.findByRole('option', { name: 'Yes' });
    fireEvent.click(option);

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        task: expect.objectContaining({ hasChildren: true }),
      })
    );
  });

  it('calls onChange with hasBlockers: true when Has blockers is set to Yes', async () => {
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);

    fireEvent.mouseDown(screen.getByLabelText('Has blockers'));
    const option = await screen.findByRole('option', { name: 'Yes' });
    fireEvent.click(option);

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        task: expect.objectContaining({ hasBlockers: true }),
      })
    );
  });

  it('calls onChange with hasUncompletedBlockers: true when Has uncompleted blockers is set to Yes', async () => {
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);

    fireEvent.mouseDown(screen.getByLabelText('Has uncompleted blockers'));
    const option = await screen.findByRole('option', { name: 'Yes' });
    fireEvent.click(option);

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        task: expect.objectContaining({ hasUncompletedBlockers: true }),
      })
    );
  });

  it('pre-fills boolean filters from value prop', () => {
    const filter: FilterConfig = {
      ...defaultFilter,
      task: {
        ...emptyTask,
        hasParent: true,
        hasChildren: false,
        hasBlockers: null,
        hasUncompletedBlockers: true,
      },
    };
    render(<FilterBuilder value={filter} onChange={onChange} sdId="sd-1" />);
    // MUI Select renders the current value as visible text
    // The select labeled 'Has parent' should show 'Yes'
    const hasParentSelect = screen.getByLabelText('Has parent');
    expect(hasParentSelect).toBeInTheDocument();
    // DOM value for MUI Select is represented as aria-label on the combobox
    // Verify the displayed text (the select's inner text)
    expect(hasParentSelect.closest('.MuiFormControl-root')).toHaveTextContent('Yes');
    expect(screen.getByLabelText('Has children').closest('.MuiFormControl-root')).toHaveTextContent(
      'No'
    );
  });

  it('renders without crashing when date fields are undefined (legacy filter config)', async () => {
    // Simulate a FilterConfig loaded from a legacy CRDT record that predates date filter fields.
    // JSON.parse of old stored data returns undefined for missing fields despite the TS type.
    const legacyFilter = {
      ...defaultFilter,
      createdAfter: undefined,
      createdBefore: undefined,
      modifiedAfter: undefined,
      modifiedBefore: undefined,
    } as unknown as FilterConfig;

    expect(() => {
      render(<FilterBuilder value={legacyFilter} onChange={onChange} sdId="sd-1" />);
    }).not.toThrow();
  });

  it('tag search does not affect saved filter state', async () => {
    mockTagGetAll.mockResolvedValue([
      { id: 'tag-1', name: 'alpha', count: 1 },
      { id: 'tag-2', name: 'beta', count: 1 },
      { id: 'tag-3', name: 'gamma', count: 1 },
      { id: 'tag-4', name: 'delta', count: 1 },
      { id: 'tag-5', name: 'epsilon', count: 1 },
      { id: 'tag-6', name: 'zeta', count: 1 },
    ]);
    render(<FilterBuilder value={defaultFilter} onChange={onChange} sdId="sd-1" />);
    expandTagsSection();

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Search tags…')).toBeInTheDocument();
    });

    // Type in search - should NOT call onChange
    fireEvent.change(screen.getByPlaceholderText('Search tags…'), {
      target: { value: 'al' },
    });

    expect(onChange).not.toHaveBeenCalled();
  });
});
