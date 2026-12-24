/**
 * AdvancedSearchDialog Tests
 */

import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { AdvancedSearchDialog } from '../AdvancedSearchDialog';
import { setWindowElectronAPI } from '../../../__tests__/test-utils';

const mockQueryDirect = jest.fn().mockResolvedValue([]);
const mockCountDirect = jest.fn().mockResolvedValue(0);
const mockSmartFolderGet = jest.fn().mockResolvedValue(null);
const mockSmartFolderUpdate = jest.fn().mockResolvedValue(undefined);
const mockSmartFolderCreate = jest.fn().mockResolvedValue({ id: 'sf-new' });
const mockSdList = jest.fn().mockResolvedValue([{ id: 'sd-1', name: 'My SD' }]);
const mockFolderList = jest.fn().mockResolvedValue([]);
const mockTagGetAll = jest.fn().mockResolvedValue([]);
const mockProjectList = jest.fn().mockResolvedValue([]);

const mockElectronAPI = {
  smartFolder: {
    queryDirect: mockQueryDirect,
    countDirect: mockCountDirect,
    get: mockSmartFolderGet,
    update: mockSmartFolderUpdate,
    create: mockSmartFolderCreate,
  },
  sd: {
    list: mockSdList,
  },
  folder: {
    list: mockFolderList,
  },
  tag: {
    getAll: mockTagGetAll,
  },
  project: {
    list: mockProjectList,
  },
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  setWindowElectronAPI(mockElectronAPI);
});

afterEach(() => {
  jest.useRealTimers();
});

const defaultProps = {
  open: true,
  onClose: jest.fn(),
  onSelectNote: jest.fn(),
  onSelectTask: jest.fn(),
  activeSdId: 'sd-1',
};

describe('AdvancedSearchDialog', () => {
  it('renders dialog with title when open', () => {
    render(<AdvancedSearchDialog {...defaultProps} />);
    expect(screen.getByText('Advanced Search')).toBeInTheDocument();
  });

  it('does not render when closed', () => {
    render(<AdvancedSearchDialog {...defaultProps} open={false} />);
    expect(screen.queryByText('Advanced Search')).not.toBeInTheDocument();
  });

  it('shows search field and filter sections', () => {
    render(<AdvancedSearchDialog {...defaultProps} />);
    expect(screen.getByPlaceholderText('Search in title and content...')).toBeInTheDocument();
    expect(screen.getByText('Item Types')).toBeInTheDocument();
  });

  it('shows "Save as Smart Folder" button in create mode', () => {
    render(<AdvancedSearchDialog {...defaultProps} />);
    expect(screen.getByText('Save as Smart Folder')).toBeInTheDocument();
  });

  it('executes debounced query on filter change', async () => {
    const noteResults = [{ item_type: 'note', id: 'n1', title: 'Test Note', sd_id: 'sd-1' }];
    mockQueryDirect.mockResolvedValue(noteResults);
    mockCountDirect.mockResolvedValue(1);

    render(<AdvancedSearchDialog {...defaultProps} />);

    // Advance past the initial debounce
    await act(async () => {
      jest.advanceTimersByTime(600);
    });

    await waitFor(() => {
      expect(mockQueryDirect).toHaveBeenCalled();
    });
  });

  it('displays query results', async () => {
    const results = [
      { item_type: 'note', id: 'n1', title: 'Alpha Note', sd_id: 'sd-1' },
      { item_type: 'task', id: 't1', title: 'Beta Task', sd_id: 'sd-1', slug_prefix: 'PROJ' },
    ];
    mockQueryDirect.mockResolvedValue(results);
    mockCountDirect.mockResolvedValue(2);

    render(<AdvancedSearchDialog {...defaultProps} />);

    await act(async () => {
      jest.advanceTimersByTime(600);
    });

    await waitFor(() => {
      expect(screen.getByText('Alpha Note')).toBeInTheDocument();
      expect(screen.getByText('Beta Task')).toBeInTheDocument();
    });

    expect(screen.getByText('Results (2 items)')).toBeInTheDocument();
  });

  describe('screen reader announcements (WCAG 4.1.3)', () => {
    const runQuery = async (results: unknown[], count: number): Promise<void> => {
      mockQueryDirect.mockResolvedValue(results);
      mockCountDirect.mockResolvedValue(count);
      render(<AdvancedSearchDialog {...defaultProps} />);
      await act(async () => {
        jest.advanceTimersByTime(600);
      });
    };

    it('announces the result count', async () => {
      await runQuery(
        [
          { item_type: 'note', id: 'n1', title: 'Alpha Note', sd_id: 'sd-1' },
          { item_type: 'note', id: 'n2', title: 'Gamma Note', sd_id: 'sd-1' },
        ],
        2
      );
      await waitFor(() => {
        expect(screen.getByRole('status')).toHaveTextContent('2 results');
      });
    });

    it('announces when nothing matches', async () => {
      await runQuery([], 0);
      await waitFor(() => {
        expect(screen.getByRole('status')).toHaveTextContent(/^No results$/);
      });
    });
  });

  it('calls onSelectNote when clicking a note result', async () => {
    mockQueryDirect.mockResolvedValue([
      { item_type: 'note', id: 'n1', title: 'Click Me', sd_id: 'sd-1' },
    ]);
    mockCountDirect.mockResolvedValue(1);

    render(<AdvancedSearchDialog {...defaultProps} />);

    await act(async () => {
      jest.advanceTimersByTime(600);
    });

    await waitFor(() => {
      expect(screen.getByText('Click Me')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Click Me'));

    expect(defaultProps.onSelectNote).toHaveBeenCalledWith('n1');
    expect(defaultProps.onClose).toHaveBeenCalled();
  });

  it('calls onSelectTask when clicking a task result', async () => {
    mockQueryDirect.mockResolvedValue([
      { item_type: 'task', id: 't1', title: 'My Task', sd_id: 'sd-1' },
    ]);
    mockCountDirect.mockResolvedValue(1);

    render(<AdvancedSearchDialog {...defaultProps} />);

    await act(async () => {
      jest.advanceTimersByTime(600);
    });

    await waitFor(() => {
      expect(screen.getByText('My Task')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('My Task'));

    expect(defaultProps.onSelectTask).toHaveBeenCalledWith('t1');
    expect(defaultProps.onClose).toHaveBeenCalled();
  });

  it('shows "Clear All" button that resets filters', async () => {
    render(<AdvancedSearchDialog {...defaultProps} />);

    const searchField = screen.getByPlaceholderText('Search in title and content...');
    fireEvent.change(searchField, { target: { value: 'test query' } });

    fireEvent.click(screen.getByText('Clear All'));

    expect(
      screen.getByPlaceholderText<HTMLInputElement>('Search in title and content...').value
    ).toBe('');
  });

  it('shows empty state when no results', async () => {
    mockQueryDirect.mockResolvedValue([]);
    mockCountDirect.mockResolvedValue(0);

    render(<AdvancedSearchDialog {...defaultProps} />);

    await act(async () => {
      jest.advanceTimersByTime(600);
    });

    await waitFor(() => {
      expect(screen.getByText('No results match the current filters')).toBeInTheDocument();
    });
  });

  describe('edit mode', () => {
    it('loads smart folder config in edit mode', async () => {
      const mockData = {
        id: 'sf-1',
        name: 'My Smart Folder',
        sdId: 'sd-1',
        icon: 'star',
        filterJson: JSON.stringify({
          version: 1,
          itemTypes: ['note'],
          folderIds: null,
          includeSubfolders: false,
          tagFilter: null,
          textSearch: 'hello',
          createdAfter: null,
          createdBefore: null,
          modifiedAfter: null,
          modifiedBefore: null,
          combineMode: 'and',
        }),
        sortJson: JSON.stringify({ field: 'modified', direction: 'desc' }),
      };
      mockSmartFolderGet.mockResolvedValue(mockData);

      render(<AdvancedSearchDialog {...defaultProps} editSmartFolderId="sf-1" />);

      await waitFor(() => {
        expect(screen.getByText('Edit: My Smart Folder')).toBeInTheDocument();
      });

      expect(mockSmartFolderGet).toHaveBeenCalledWith('sf-1');
    });

    it('shows Save and Save as New buttons in edit mode', async () => {
      mockSmartFolderGet.mockResolvedValue({
        id: 'sf-1',
        name: 'Edited Folder',
        sdId: 'sd-1',
        icon: 'filter',
        filterJson: JSON.stringify({
          version: 1,
          itemTypes: ['note', 'task'],
          folderIds: null,
          includeSubfolders: false,
          tagFilter: null,
          textSearch: null,
          createdAfter: null,
          createdBefore: null,
          modifiedAfter: null,
          modifiedBefore: null,
          combineMode: 'and',
        }),
        sortJson: JSON.stringify({ field: 'modified', direction: 'desc' }),
      });

      render(<AdvancedSearchDialog {...defaultProps} editSmartFolderId="sf-1" />);

      await waitFor(() => {
        expect(screen.getByText('Save')).toBeInTheDocument();
        expect(screen.getByText('Save as New')).toBeInTheDocument();
      });
    });

    it('saves existing smart folder on Save click', async () => {
      mockSmartFolderGet.mockResolvedValue({
        id: 'sf-1',
        name: 'Edited Folder',
        sdId: 'sd-1',
        icon: 'filter',
        filterJson: JSON.stringify({
          version: 1,
          itemTypes: ['note', 'task'],
          folderIds: null,
          includeSubfolders: false,
          tagFilter: null,
          textSearch: null,
          createdAfter: null,
          createdBefore: null,
          modifiedAfter: null,
          modifiedBefore: null,
          combineMode: 'and',
        }),
        sortJson: JSON.stringify({ field: 'modified', direction: 'desc' }),
      });
      mockSmartFolderUpdate.mockResolvedValue(undefined);

      render(<AdvancedSearchDialog {...defaultProps} editSmartFolderId="sf-1" />);

      // Wait for edit mode to fully load and re-render with populated state
      await act(async () => {
        jest.advanceTimersByTime(0);
      });

      await waitFor(() => {
        expect(screen.getByTestId('save-existing-btn')).toBeInTheDocument();
      });

      await act(async () => {
        fireEvent.click(screen.getByTestId('save-existing-btn'));
      });

      await waitFor(() => {
        expect(mockSmartFolderUpdate).toHaveBeenCalledWith(
          'sf-1',
          'sd-1',
          expect.objectContaining({ filter: expect.any(Object), sort: expect.any(Object) })
        );
      });
    });

    it('shows error when smart folder not found', async () => {
      mockSmartFolderGet.mockResolvedValue(null);

      render(<AdvancedSearchDialog {...defaultProps} editSmartFolderId="nonexistent" />);

      await waitFor(() => {
        expect(screen.getByText('Smart folder not found')).toBeInTheDocument();
      });
    });
  });

  describe('semantic toggle', () => {
    it('shows semantic toggle button', () => {
      render(<AdvancedSearchDialog {...defaultProps} />);
      expect(screen.getByLabelText('Enable semantic search')).toBeDefined();
    });
  });
});
