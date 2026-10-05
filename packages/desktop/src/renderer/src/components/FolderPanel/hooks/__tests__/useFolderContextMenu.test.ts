/**
 * Tests for useFolderContextMenu hook — handleCopyFolderId and handleCopyFolderLink.
 */

import { renderHook, act } from '@testing-library/react';
import { useFolderContextMenu } from '../useFolderContextMenu';
import type { FolderData } from '../../FolderTreeUtils';
import { setWindowElectronAPI } from '../../../../__tests__/test-utils';

// Mock clipboard API
const mockWriteText = jest.fn().mockResolvedValue(undefined);
Object.defineProperty(navigator, 'clipboard', {
  value: { writeText: mockWriteText },
  writable: true,
  configurable: true,
});

// Minimal electronAPI stubs required by the hook
beforeAll(() => {
  setWindowElectronAPI({
    folder: {
      rename: jest.fn().mockResolvedValue(undefined),
      delete: jest.fn().mockResolvedValue(undefined),
      move: jest.fn().mockResolvedValue(undefined),
    },
    link: {
      getFolderById: jest.fn().mockResolvedValue({
        id: 'folder-1',
        name: 'Folder folder-1',
        path: 'SD 1 / Parent / Folder folder-1',
        sdId: 'sd-1',
        sdName: 'SD 1',
      }),
    },
  });
});

afterEach(() => {
  jest.clearAllMocks();
});

function mockFolder(id: string, overrides: Partial<FolderData> = {}): FolderData {
  return {
    id,
    name: `Folder ${id}`,
    parentId: null,
    sdId: 'sd-1',
    order: 1,
    deleted: false,
    ...overrides,
  };
}

describe('useFolderContextMenu', () => {
  const folders = [mockFolder('folder-1'), mockFolder('folder-2')];
  const onTrashContextMenu = jest.fn();

  const defaultHookArgs = {
    folders,
    activeSdId: 'sd-1',
    sds: [{ id: 'sd-1', name: 'SD 1', path: '/sd1', created: Date.now(), isActive: true }],
    onTrashContextMenu,
  };

  function makeMouseEvent(target = document.createElement('div')): React.MouseEvent<HTMLElement> {
    return {
      preventDefault: jest.fn(),
      currentTarget: target,
    } as unknown as React.MouseEvent<HTMLElement>;
  }

  describe('handleCopyFolderId', () => {
    it('copies the folder id to clipboard', async () => {
      const { result } = renderHook(() => useFolderContextMenu(defaultHookArgs));

      // Open context menu on folder-1
      act(() => {
        result.current.handleContextMenu(makeMouseEvent(), 'folder-1');
      });
      expect(result.current.contextMenu).not.toBeNull();

      // Copy the folder id
      await act(async () => {
        await result.current.handleCopyFolderId();
      });

      expect(mockWriteText).toHaveBeenCalledTimes(1);
      expect(mockWriteText).toHaveBeenCalledWith('folder-1');
    });

    it('closes the context menu after copying', async () => {
      const { result } = renderHook(() => useFolderContextMenu(defaultHookArgs));

      act(() => {
        result.current.handleContextMenu(makeMouseEvent(), 'folder-2');
      });
      expect(result.current.contextMenu).not.toBeNull();

      await act(async () => {
        await result.current.handleCopyFolderId();
      });

      expect(result.current.contextMenu).toBeNull();
    });

    it('does nothing when no context menu is open', async () => {
      const { result } = renderHook(() => useFolderContextMenu(defaultHookArgs));

      await act(async () => {
        await result.current.handleCopyFolderId();
      });

      expect(mockWriteText).not.toHaveBeenCalled();
    });
  });

  describe('handleCopyFolderLink', () => {
    it('copies [[F:id|full path]] to clipboard', async () => {
      const { result } = renderHook(() => useFolderContextMenu(defaultHookArgs));

      act(() => {
        result.current.handleContextMenu(makeMouseEvent(), 'folder-1');
      });

      await act(async () => {
        await result.current.handleCopyFolderLink();
      });

      expect(mockWriteText).toHaveBeenCalledWith('[[F:folder-1|SD 1 / Parent / Folder folder-1]]');
      expect(result.current.contextMenu).toBeNull();
    });

    it('does nothing when no context menu is open', async () => {
      const { result } = renderHook(() => useFolderContextMenu(defaultHookArgs));

      await act(async () => {
        await result.current.handleCopyFolderLink();
      });

      expect(mockWriteText).not.toHaveBeenCalled();
    });

    it('does not write to clipboard when the folder cannot be resolved', async () => {
      (window.electronAPI.link.getFolderById as jest.Mock).mockResolvedValueOnce(null);
      const { result } = renderHook(() => useFolderContextMenu(defaultHookArgs));

      act(() => {
        result.current.handleContextMenu(makeMouseEvent(), 'folder-1');
      });
      await act(async () => {
        await result.current.handleCopyFolderLink();
      });

      expect(mockWriteText).not.toHaveBeenCalled();
    });
  });
});
