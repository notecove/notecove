/**
 * SmartFolderPanel Component Tests
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { SmartFolderPanel } from '../SmartFolderPanel';
import type { SmartFolderCacheData } from '../../../types/electron';

// Mock useSmartFolders hook
jest.mock('../../../hooks/useSmartFolders', () => ({
  useSmartFolders: jest.fn(),
}));

import { useSmartFolders } from '../../../hooks/useSmartFolders';
const mockUseSmartFolders = useSmartFolders as jest.MockedFunction<typeof useSmartFolders>;

// Mock electronAPI
const mockDelete = jest.fn().mockResolvedValue(undefined);
const mockDuplicate = jest.fn().mockResolvedValue({
  id: 'sf-dup',
  name: 'Test (copy)',
  icon: 'star',
  filter: {},
  sort: {},
  sdId: 'sd-1',
  created: 1000,
  modified: 2000,
  deleted: false,
});

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    smartFolder: {
      delete: mockDelete,
      duplicate: mockDuplicate,
    },
    appState: {
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockResolvedValue(undefined),
    },
  },
});

function createMockSmartFolder(
  overrides: Partial<SmartFolderCacheData> = {}
): SmartFolderCacheData {
  return {
    id: 'sf-1',
    sdId: 'sd-1',
    name: 'Test Smart Folder',
    icon: 'star',
    filterJson: '{}',
    sortJson: '{}',
    created: 1000,
    modified: 2000,
    deleted: false,
    order: 0,
    ...overrides,
  };
}

const defaultProps = {
  activeSdId: 'sd-1',
  selectedFolderId: null as string | null,
  onFolderSelect: jest.fn(),
  onCreateClick: jest.fn(),
  onEditClick: jest.fn(),
  collapsed: false,
  onToggleCollapse: jest.fn(),
};

describe('SmartFolderPanel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseSmartFolders.mockReturnValue({
      smartFolders: [],
      loading: false,
      error: null,
    });
  });

  it('renders "Smart Folders" header', () => {
    render(<SmartFolderPanel {...defaultProps} />);
    expect(screen.getByText('Smart Folders')).toBeInTheDocument();
  });

  it('shows loading spinner when loading', () => {
    mockUseSmartFolders.mockReturnValue({
      smartFolders: [],
      loading: true,
      error: null,
    });

    render(<SmartFolderPanel {...defaultProps} />);
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
  });

  it('shows "No smart folders yet" when empty', () => {
    render(<SmartFolderPanel {...defaultProps} />);
    expect(screen.getByText('No smart folders yet')).toBeInTheDocument();
  });

  it('displays smart folder list items', () => {
    mockUseSmartFolders.mockReturnValue({
      smartFolders: [
        createMockSmartFolder({ id: 'sf-1', name: 'Alpha Folder' }),
        createMockSmartFolder({ id: 'sf-2', name: 'Beta Folder' }),
      ],
      loading: false,
      error: null,
    });

    render(<SmartFolderPanel {...defaultProps} />);

    expect(screen.getByText('Alpha Folder')).toBeInTheDocument();
    expect(screen.getByText('Beta Folder')).toBeInTheDocument();
  });

  it('shows count badge when folders exist', () => {
    mockUseSmartFolders.mockReturnValue({
      smartFolders: [createMockSmartFolder({ id: 'sf-1' }), createMockSmartFolder({ id: 'sf-2' })],
      loading: false,
      error: null,
    });

    render(<SmartFolderPanel {...defaultProps} />);
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('calls onFolderSelect with smart-folder:{id} on click', () => {
    mockUseSmartFolders.mockReturnValue({
      smartFolders: [createMockSmartFolder({ id: 'sf-123', name: 'Clickable' })],
      loading: false,
      error: null,
    });

    render(<SmartFolderPanel {...defaultProps} />);

    fireEvent.click(screen.getByText('Clickable'));

    expect(defaultProps.onFolderSelect).toHaveBeenCalledWith('smart-folder:sf-123');
  });

  it('highlights selected smart folder', () => {
    mockUseSmartFolders.mockReturnValue({
      smartFolders: [createMockSmartFolder({ id: 'sf-1', name: 'Selected One' })],
      loading: false,
      error: null,
    });

    render(<SmartFolderPanel {...defaultProps} selectedFolderId="smart-folder:sf-1" />);

    // The ListItemButton should have selected prop
    const item = screen.getByText('Selected One').closest('[class*="MuiListItemButton"]');
    expect(item).toHaveClass('Mui-selected');
  });

  it('calls onCreateClick when + button is clicked', () => {
    render(<SmartFolderPanel {...defaultProps} />);

    fireEvent.click(screen.getByTitle('Create smart folder'));

    expect(defaultProps.onCreateClick).toHaveBeenCalled();
  });

  it('shows context menu on three-dot button click', () => {
    mockUseSmartFolders.mockReturnValue({
      smartFolders: [createMockSmartFolder({ id: 'sf-1', name: 'Test' })],
      loading: false,
      error: null,
    });

    render(<SmartFolderPanel {...defaultProps} />);

    // Click the more button (MoreVert icon)
    const moreButtons = screen.getAllByTitle('More options');
    fireEvent.click(moreButtons[0]!);

    expect(screen.getByText('Edit')).toBeInTheDocument();
    expect(screen.getByText('Duplicate')).toBeInTheDocument();
    expect(screen.getByText('Delete')).toBeInTheDocument();
  });

  it('calls onEditClick from context menu', () => {
    mockUseSmartFolders.mockReturnValue({
      smartFolders: [createMockSmartFolder({ id: 'sf-42', name: 'Editable' })],
      loading: false,
      error: null,
    });

    render(<SmartFolderPanel {...defaultProps} />);

    // Open context menu
    fireEvent.click(screen.getByTitle('More options'));
    fireEvent.click(screen.getByText('Edit'));

    expect(defaultProps.onEditClick).toHaveBeenCalledWith('sf-42');
  });

  it('calls duplicate IPC from context menu', async () => {
    mockUseSmartFolders.mockReturnValue({
      smartFolders: [createMockSmartFolder({ id: 'sf-1', name: 'Original' })],
      loading: false,
      error: null,
    });

    render(<SmartFolderPanel {...defaultProps} />);

    fireEvent.click(screen.getByTitle('More options'));
    fireEvent.click(screen.getByText('Duplicate'));

    await waitFor(() => {
      expect(mockDuplicate).toHaveBeenCalledWith('sf-1', 'sd-1');
    });
  });

  it('shows delete confirmation dialog and deletes on confirm', async () => {
    mockUseSmartFolders.mockReturnValue({
      smartFolders: [createMockSmartFolder({ id: 'sf-1', name: 'Doomed' })],
      loading: false,
      error: null,
    });

    render(<SmartFolderPanel {...defaultProps} />);

    // Open context menu and click Delete
    fireEvent.click(screen.getByTitle('More options'));
    fireEvent.click(screen.getByText('Delete'));

    // Confirmation dialog should appear
    expect(screen.getByText(/Are you sure you want to delete/)).toBeInTheDocument();

    // Confirm deletion - find the delete button in the dialog actions
    const dialogButtons = screen.getAllByRole('button', { name: 'Delete' });
    const confirmButton = dialogButtons[dialogButtons.length - 1]!;
    fireEvent.click(confirmButton);

    await waitFor(() => {
      expect(mockDelete).toHaveBeenCalledWith('sf-1', 'sd-1');
    });
  });

  it('calls onToggleCollapse when header is clicked', () => {
    const onToggleCollapse = jest.fn();
    mockUseSmartFolders.mockReturnValue({
      smartFolders: [createMockSmartFolder({ id: 'sf-1', name: 'Visible Item' })],
      loading: false,
      error: null,
    });

    render(<SmartFolderPanel {...defaultProps} onToggleCollapse={onToggleCollapse} />);

    fireEvent.click(screen.getByText('Smart Folders'));

    expect(onToggleCollapse).toHaveBeenCalledTimes(1);
  });

  describe('Collapsed state rendering', () => {
    it('shows chevron-right icon when collapsed', () => {
      render(<SmartFolderPanel {...defaultProps} collapsed={true} />);

      expect(screen.getByTestId('ChevronRightIcon')).toBeInTheDocument();
    });

    it('shows expand-more icon when expanded', () => {
      render(<SmartFolderPanel {...defaultProps} collapsed={false} />);

      expect(screen.getByTestId('ExpandMoreIcon')).toBeInTheDocument();
    });
  });
});
