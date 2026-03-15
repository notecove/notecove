/**
 * TaskBreadcrumb Tests
 */

import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { TaskBreadcrumb } from '../TaskBreadcrumb';
import { setWindowElectronAPI } from '../../../__tests__/test-utils';

// Mock electronAPI
const mockSdList = jest.fn();
const mockFolderList = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  setWindowElectronAPI({
    sd: { list: mockSdList },
    folder: { list: mockFolderList },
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
