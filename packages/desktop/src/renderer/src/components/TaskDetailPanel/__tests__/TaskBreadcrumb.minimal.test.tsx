/**
 * TaskBreadcrumb tests for minimal window mode.
 *
 * IS_MINIMAL_WINDOW is a module-level constant, so we mock the entire
 * useWindowMode module here to set it true. This must be a separate file
 * from TaskBreadcrumb.test.tsx to avoid conflicts with the default (false) mock.
 */

import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';

jest.mock('../../../hooks/useWindowMode', () => ({
  IS_MINIMAL_WINDOW: true,
  IS_PROJECT_WINDOW: false,
  IS_POOLED_WINDOW: false,
}));

import { TaskBreadcrumb } from '../TaskBreadcrumb';
import { setWindowElectronAPI } from '../../../__tests__/test-utils';

const mockSdList = jest.fn();
const mockFolderList = jest.fn();
const mockEmitSelected = jest.fn().mockResolvedValue(undefined);

beforeEach(() => {
  jest.clearAllMocks();
  setWindowElectronAPI({
    sd: { list: mockSdList },
    folder: { list: mockFolderList, emitSelected: mockEmitSelected },
  });
  mockSdList.mockResolvedValue([{ id: 'sd-1', name: 'My Storage' }]);
  mockFolderList.mockResolvedValue([
    { id: 'folder-root', name: 'Projects', parentId: null },
    { id: 'folder-child', name: 'Work', parentId: 'folder-root' },
  ]);
});

describe('TaskBreadcrumb in minimal window mode', () => {
  it('still renders folder names in the breadcrumb', async () => {
    render(<TaskBreadcrumb sdId="sd-1" folderId="folder-child" />);

    await waitFor(() => {
      expect(screen.getByText('Projects')).toBeInTheDocument();
      expect(screen.getByText('Work')).toBeInTheDocument();
    });
  });

  it('does not call emitSelected when a folder segment is clicked', async () => {
    render(<TaskBreadcrumb sdId="sd-1" folderId="folder-child" />);

    await waitFor(() => {
      expect(screen.getByText('Projects')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Projects'));
    expect(mockEmitSelected).not.toHaveBeenCalled();
  });

  it('renders folder segments without cursor pointer style', async () => {
    render(<TaskBreadcrumb sdId="sd-1" folderId="folder-child" />);

    await waitFor(() => {
      expect(screen.getByText('Projects')).toBeInTheDocument();
    });

    expect(screen.getByText('Projects')).not.toHaveStyle({ cursor: 'pointer' });
  });
});
