/**
 * TaskBreadcrumb Tests
 */

import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { TaskBreadcrumb } from '../TaskBreadcrumb';
import { setWindowElectronAPI } from '../../../__tests__/test-utils';

// Mock electronAPI
const mockSdList = jest.fn();
const mockFolderList = jest.fn();
const mockEmitSelected = jest.fn().mockResolvedValue(undefined);

beforeEach(() => {
  jest.clearAllMocks();
  setWindowElectronAPI({
    sd: { list: mockSdList },
    folder: { list: mockFolderList, emitSelected: mockEmitSelected },
  });
});

describe('TaskBreadcrumb', () => {
  it('returns null when sdId is not provided', () => {
    const { container } = render(<TaskBreadcrumb sdId={undefined} folderId={null} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders SD name when sdId is provided', async () => {
    mockSdList.mockResolvedValue([{ id: 'sd-1', name: 'My Storage' }]);
    mockFolderList.mockResolvedValue([]);

    render(<TaskBreadcrumb sdId="sd-1" folderId={null} />);

    await waitFor(() => {
      expect(screen.getByText('My Storage')).toBeInTheDocument();
    });
  });

  it('renders SD name and folder path', async () => {
    mockSdList.mockResolvedValue([{ id: 'sd-1', name: 'My Storage' }]);
    mockFolderList.mockResolvedValue([
      { id: 'folder-root', name: 'Projects', parentId: null },
      { id: 'folder-child', name: 'Work', parentId: 'folder-root' },
    ]);

    render(<TaskBreadcrumb sdId="sd-1" folderId="folder-child" />);

    await waitFor(() => {
      expect(screen.getByText('My Storage')).toBeInTheDocument();
      expect(screen.getByText('Projects')).toBeInTheDocument();
      expect(screen.getByText('Work')).toBeInTheDocument();
    });
  });

  it('renders only SD name when folderId is null', async () => {
    mockSdList.mockResolvedValue([{ id: 'sd-1', name: 'My Storage' }]);
    mockFolderList.mockResolvedValue([]);

    render(<TaskBreadcrumb sdId="sd-1" folderId={null} />);

    await waitFor(() => {
      expect(screen.getByText('My Storage')).toBeInTheDocument();
    });

    // Should not render any folder names
    expect(screen.queryByText('Projects')).not.toBeInTheDocument();
  });

  it('handles SD not found gracefully', async () => {
    mockSdList.mockResolvedValue([{ id: 'sd-other', name: 'Other Storage' }]);
    mockFolderList.mockResolvedValue([]);

    const { container } = render(<TaskBreadcrumb sdId="sd-1" folderId={null} />);

    // Wait for async fetch to complete
    await waitFor(() => {
      expect(mockSdList).toHaveBeenCalled();
    });

    // Should still render the breadcrumb bar (just empty of text)
    expect(container.firstChild).not.toBeNull();
  });

  it('does not render pin or action buttons', async () => {
    mockSdList.mockResolvedValue([{ id: 'sd-1', name: 'My Storage' }]);
    mockFolderList.mockResolvedValue([]);

    render(<TaskBreadcrumb sdId="sd-1" folderId={null} />);

    await waitFor(() => {
      expect(screen.getByText('My Storage')).toBeInTheDocument();
    });

    expect(screen.queryByLabelText(/pin/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/delete/i)).not.toBeInTheDocument();
  });

  it('calls emitSelected with correct folder ID when a folder segment is clicked', async () => {
    mockSdList.mockResolvedValue([{ id: 'sd-1', name: 'My Storage' }]);
    mockFolderList.mockResolvedValue([
      { id: 'folder-root', name: 'Projects', parentId: null },
      { id: 'folder-child', name: 'Work', parentId: 'folder-root' },
    ]);

    render(<TaskBreadcrumb sdId="sd-1" folderId="folder-child" />);

    await waitFor(() => {
      expect(screen.getByText('Projects')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Projects'));
    expect(mockEmitSelected).toHaveBeenCalledWith('folder-root');
  });

  it('calls emitSelected with correct ID for each folder in nested path', async () => {
    mockSdList.mockResolvedValue([{ id: 'sd-1', name: 'My Storage' }]);
    mockFolderList.mockResolvedValue([
      { id: 'folder-root', name: 'Projects', parentId: null },
      { id: 'folder-child', name: 'Work', parentId: 'folder-root' },
    ]);

    render(<TaskBreadcrumb sdId="sd-1" folderId="folder-child" />);

    await waitFor(() => {
      expect(screen.getByText('Work')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Work'));
    expect(mockEmitSelected).toHaveBeenCalledWith('folder-child');
  });

  it('renders folder segments with cursor pointer style', async () => {
    mockSdList.mockResolvedValue([{ id: 'sd-1', name: 'My Storage' }]);
    mockFolderList.mockResolvedValue([{ id: 'folder-1', name: 'Notes', parentId: null }]);

    render(<TaskBreadcrumb sdId="sd-1" folderId="folder-1" />);

    await waitFor(() => {
      expect(screen.getByText('Notes')).toBeInTheDocument();
    });

    expect(screen.getByText('Notes')).toHaveStyle({ cursor: 'pointer' });
  });

  it('renders with sticky positioning pinned to the top (issue #13)', async () => {
    mockSdList.mockResolvedValue([{ id: 'sd-1', name: 'My Storage' }]);
    mockFolderList.mockResolvedValue([]);

    render(<TaskBreadcrumb sdId="sd-1" folderId={null} />);

    await waitFor(() => {
      expect(screen.getByText('My Storage')).toBeInTheDocument();
    });

    expect(screen.getByTestId('task-breadcrumb')).toHaveStyle({
      position: 'sticky',
      top: '0px',
    });
  });

  it('handles folder.list API error gracefully', async () => {
    mockSdList.mockResolvedValue([{ id: 'sd-1', name: 'My Storage' }]);
    mockFolderList.mockRejectedValue(new Error('API error'));

    render(<TaskBreadcrumb sdId="sd-1" folderId="folder-1" />);

    await waitFor(() => {
      expect(screen.getByText('My Storage')).toBeInTheDocument();
    });

    // Should not crash, just show SD name without folder path
    expect(screen.queryByText('Projects')).not.toBeInTheDocument();
  });
});
