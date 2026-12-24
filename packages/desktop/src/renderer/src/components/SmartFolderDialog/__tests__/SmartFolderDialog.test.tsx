/**
 * SmartFolderDialog Component Tests
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { SmartFolderDialog } from '../SmartFolderDialog';

const noop = () => {};

const mockSdAPI = {
  list: jest.fn().mockResolvedValue([]),
  getActive: jest.fn().mockResolvedValue('sd-1'),
  setActive: jest.fn(),
  onUpdated: jest.fn().mockReturnValue(noop),
  onInitProgress: jest.fn().mockReturnValue(noop),
  onInitComplete: jest.fn().mockReturnValue(noop),
  onInitError: jest.fn().mockReturnValue(noop),
  onOpenSettings: jest.fn().mockReturnValue(noop),
};

const mockSmartFolderAPI = {
  list: jest.fn().mockResolvedValue([]),
  get: jest.fn(),
  create: jest.fn(),
  update: jest.fn(),
  delete: jest.fn(),
  query: jest.fn().mockResolvedValue([]),
  count: jest.fn().mockResolvedValue(0),
  updatePosition: jest.fn(),
  duplicate: jest.fn(),
  onUpdated: jest.fn().mockReturnValue(noop),
};

const mockFolderAPI = {
  list: jest.fn().mockResolvedValue([]),
  get: jest.fn(),
  create: jest.fn(),
  update: jest.fn(),
  delete: jest.fn(),
  move: jest.fn(),
  onCreated: jest.fn().mockReturnValue(noop),
  onUpdated: jest.fn().mockReturnValue(noop),
  onDeleted: jest.fn().mockReturnValue(noop),
};

const mockTagAPI = {
  getAll: jest.fn().mockResolvedValue([]),
  create: jest.fn(),
  update: jest.fn(),
  delete: jest.fn(),
  onCreated: jest.fn().mockReturnValue(noop),
  onUpdated: jest.fn().mockReturnValue(noop),
  onDeleted: jest.fn().mockReturnValue(noop),
};

beforeAll(() => {
  Object.defineProperty(window, 'electronAPI', {
    value: {
      smartFolder: mockSmartFolderAPI,
      folder: mockFolderAPI,
      tag: mockTagAPI,
      sd: mockSdAPI,
    },
    writable: true,
  });
});

beforeEach(() => {
  jest.clearAllMocks();
  mockSdAPI.list.mockResolvedValue([]);
});

const defaultProps = {
  open: true,
  mode: 'create' as const,
  defaultSdId: 'sd-1',
  onClose: jest.fn(),
  onSaved: jest.fn(),
};

describe('SmartFolderDialog', () => {
  it('renders dialog title for create mode', () => {
    render(<SmartFolderDialog {...defaultProps} />);
    expect(screen.getByText('Create Smart Folder')).toBeInTheDocument();
  });

  it('renders dialog title for edit mode', () => {
    render(<SmartFolderDialog {...defaultProps} mode="edit" smartFolderId="sf-1" />);
    expect(screen.getByText('Edit Smart Folder')).toBeInTheDocument();
  });

  it('renders name input field', () => {
    render(<SmartFolderDialog {...defaultProps} />);
    expect(screen.getByRole('textbox', { name: /Name/ })).toBeInTheDocument();
  });

  it('renders icon picker buttons', () => {
    render(<SmartFolderDialog {...defaultProps} />);
    // There should be 10 icon toggle buttons
    const iconButtons = screen
      .getAllByRole('button')
      .filter((btn) => btn.getAttribute('aria-label')?.startsWith('icon-'));
    expect(iconButtons.length).toBe(10);
  });

  it('renders Filters and Sort tabs', () => {
    render(<SmartFolderDialog {...defaultProps} />);
    expect(screen.getByRole('tab', { name: 'Filters' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Sort' })).toBeInTheDocument();
  });

  it('renders Cancel and Create buttons', () => {
    render(<SmartFolderDialog {...defaultProps} />);
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create' })).toBeInTheDocument();
  });

  it('shows Save button in edit mode', () => {
    render(<SmartFolderDialog {...defaultProps} mode="edit" smartFolderId="sf-1" />);
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
  });

  it('disables Create button when name is empty', () => {
    render(<SmartFolderDialog {...defaultProps} />);
    expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
  });

  it('calls create IPC and onSaved when form is submitted', async () => {
    mockSmartFolderAPI.create.mockResolvedValue({ id: 'sf-new' });
    render(<SmartFolderDialog {...defaultProps} />);

    // Enter name
    fireEvent.change(screen.getByRole('textbox', { name: /Name/ }), {
      target: { value: 'My Smart Folder' },
    });

    // Click Create
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => {
      expect(mockSmartFolderAPI.create).toHaveBeenCalledWith(
        'sd-1',
        'My Smart Folder',
        expect.any(String), // icon
        expect.objectContaining({ itemTypes: ['note', 'task'] }), // filter
        expect.objectContaining({ field: 'modified' }) // sort
      );
    });

    await waitFor(() => {
      expect(defaultProps.onSaved).toHaveBeenCalledWith('sf-new');
    });
  });

  it('loads existing smart folder data in edit mode', async () => {
    mockSmartFolderAPI.get.mockResolvedValue({
      id: 'sf-1',
      sdId: 'sd-1',
      name: 'Existing Folder',
      icon: 'star',
      filterJson: JSON.stringify({
        version: 1,
        itemTypes: ['note'],
        folderIds: null,
        includeSubfolders: true,
        tagFilter: null,
        textSearch: 'hello',
        createdAfter: null,
        createdBefore: null,
        modifiedAfter: null,
        modifiedBefore: null,
        combineMode: 'and',
      }),
      sortJson: JSON.stringify({ field: 'title', direction: 'asc' }),
      created: Date.now(),
      modified: Date.now(),
      deleted: false,
    });

    render(<SmartFolderDialog {...defaultProps} mode="edit" smartFolderId="sf-1" />);

    await waitFor(() => {
      expect(mockSmartFolderAPI.get).toHaveBeenCalledWith('sf-1');
    });

    await waitFor(() => {
      const nameInput: HTMLInputElement = screen.getByRole('textbox', { name: /Name/ });
      expect(nameInput.value).toBe('Existing Folder');
    });
  });

  it('shows error alert when create fails', async () => {
    mockSmartFolderAPI.create.mockRejectedValue(new Error('Create failed'));
    render(<SmartFolderDialog {...defaultProps} />);

    fireEvent.change(screen.getByRole('textbox', { name: /Name/ }), {
      target: { value: 'Test Folder' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => {
      expect(screen.getByText('Create failed')).toBeInTheDocument();
    });
  });

  it('calls onClose when Cancel is clicked', () => {
    render(<SmartFolderDialog {...defaultProps} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(defaultProps.onClose).toHaveBeenCalled();
  });

  describe('SD selector', () => {
    const twoSDs = [
      { id: 'sd-1', name: 'Work', path: '/work', created: 0, isActive: true },
      { id: 'sd-2', name: 'Personal', path: '/personal', created: 0, isActive: false },
    ];

    it('shows SD as read-only label (not dropdown) when only one SD exists', async () => {
      mockSdAPI.list.mockResolvedValue([
        { id: 'sd-1', name: 'Work', path: '/work', created: 0, isActive: true },
      ]);
      render(<SmartFolderDialog {...defaultProps} />);
      await waitFor(() => expect(mockSdAPI.list).toHaveBeenCalled());
      // No dropdown
      expect(screen.queryByLabelText(/Storage Directory/i)).not.toBeInTheDocument();
      // But the SD name is shown as text
      await waitFor(() => expect(screen.getByText('Work')).toBeInTheDocument());
    });

    it('shows SD selector in create mode when multiple SDs exist', async () => {
      mockSdAPI.list.mockResolvedValue(twoSDs);
      render(<SmartFolderDialog {...defaultProps} />);
      await waitFor(() => {
        expect(screen.getByLabelText(/Storage Directory/i)).toBeInTheDocument();
      });
    });

    it('defaults SD selector to defaultSdId prop', async () => {
      mockSdAPI.list.mockResolvedValue(twoSDs);
      render(<SmartFolderDialog {...defaultProps} defaultSdId="sd-2" />);
      await waitFor(() => {
        expect(screen.getByLabelText(/Storage Directory/i)).toBeInTheDocument();
      });
      // sd-2 = Personal should be selected
      expect(screen.getByText('Personal')).toBeInTheDocument();
    });

    it('shows read-only SD name in edit mode (no dropdown)', async () => {
      mockSdAPI.list.mockResolvedValue(twoSDs);
      mockSmartFolderAPI.get.mockResolvedValue({
        id: 'sf-1',
        sdId: 'sd-1',
        name: 'My Folder',
        icon: 'filter',
        filterJson: JSON.stringify({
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
        }),
        sortJson: JSON.stringify({ field: 'modified', direction: 'desc' }),
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
      });
      render(<SmartFolderDialog {...defaultProps} mode="edit" smartFolderId="sf-1" />);
      await waitFor(() => expect(mockSmartFolderAPI.get).toHaveBeenCalled());
      // In edit mode: no dropdown, but SD name shown as text
      expect(screen.queryByLabelText(/Storage Directory/i)).not.toBeInTheDocument();
      await waitFor(() => {
        expect(screen.getByText(/Work/)).toBeInTheDocument();
      });
    });

    it('passes selected SD to create IPC call when SD is changed', async () => {
      mockSdAPI.list.mockResolvedValue(twoSDs);
      mockSmartFolderAPI.create.mockResolvedValue({ id: 'sf-new' });
      render(<SmartFolderDialog {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByLabelText(/Storage Directory/i)).toBeInTheDocument();
      });

      // Change SD to sd-2
      fireEvent.mouseDown(screen.getByLabelText(/Storage Directory/i));
      fireEvent.click(screen.getByText('Personal'));

      // Submit
      fireEvent.change(screen.getByRole('textbox', { name: /Name/ }), {
        target: { value: 'Test' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Create' }));

      await waitFor(() => {
        expect(mockSmartFolderAPI.create).toHaveBeenCalledWith(
          'sd-2',
          'Test',
          expect.any(String),
          expect.any(Object),
          expect.any(Object)
        );
      });
    });
  });
});
