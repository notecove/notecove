/**
 * StorageDirectoryContext Unit Tests
 *
 * TDD approach: These tests are written BEFORE full implementation.
 * They should FAIL initially, then PASS after Phase 4 implementation.
 */

import { renderHook, waitFor } from '@testing-library/react';
import {
  StorageDirectoryProvider,
  useStorageDirectories,
  useSdName,
} from '../StorageDirectoryContext';

// Mock window.electronAPI
const mockElectronAPI = {
  sd: {
    list: jest.fn(),
    onUpdated: jest.fn(),
  },
  folder: {
    listAll: jest.fn(),
    onSelected: jest.fn(),
    onUpdated: jest.fn(),
  },
};

// Setup global mocks
beforeEach(() => {
  jest.clearAllMocks();
  (window as any).electronAPI = mockElectronAPI;

  // Default mock implementations
  mockElectronAPI.sd.list.mockResolvedValue([
    { id: 'sd-1', name: 'Personal', path: '/path/to/personal' },
    { id: 'sd-2', name: 'Work', path: '/path/to/work' },
  ]);

  mockElectronAPI.folder.listAll.mockResolvedValue([
    {
      sdId: 'sd-1',
      sdName: 'Personal',
      folders: [
        {
          id: 'folder-1',
          name: 'Notes',
          parentId: null,
          sdId: 'sd-1',
          order: 0,
          deleted: false,
        },
      ],
    },
    {
      sdId: 'sd-2',
      sdName: 'Work',
      folders: [
        {
          id: 'folder-2',
          name: 'Projects',
          parentId: null,
          sdId: 'sd-2',
          order: 0,
          deleted: false,
        },
        {
          id: 'folder-3',
          name: 'Acme',
          parentId: 'folder-2',
          sdId: 'sd-2',
          order: 0,
          deleted: false,
        },
      ],
    },
  ]);

  // Default event listener mocks (return unsubscribe functions)
  mockElectronAPI.sd.onUpdated.mockReturnValue(() => {});
  mockElectronAPI.folder.onSelected.mockReturnValue(() => {});
  mockElectronAPI.folder.onUpdated.mockReturnValue(() => {});
});

describe('StorageDirectoryContext', () => {
  describe('Data Loading', () => {
    it('should load SD names on mount', async () => {
      const { result } = renderHook(() => useStorageDirectories(), {
        wrapper: StorageDirectoryProvider,
      });

      // Initially loading
      expect(result.current.loading).toBe(true);

      // Wait for data to load
      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      // Verify SD list was called
      expect(mockElectronAPI.sd.list).toHaveBeenCalledTimes(1);

      // Verify SD names are in state
      expect(result.current.getSdName('sd-1')).toBe('Personal');
      expect(result.current.getSdName('sd-2')).toBe('Work');
    });

    it('should load folders from all SDs on mount', async () => {
      const { result } = renderHook(() => useStorageDirectories(), {
        wrapper: StorageDirectoryProvider,
      });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      // Verify folder.listAll was called
      expect(mockElectronAPI.folder.listAll).toHaveBeenCalledTimes(1);

      // Verify all folders are in state
      const allFolders = result.current.getAllFolders();
      expect(allFolders).toHaveLength(3); // folder-1, folder-2, folder-3
      expect(allFolders.map((f) => f.id)).toContain('folder-1');
      expect(allFolders.map((f) => f.id)).toContain('folder-2');
      expect(allFolders.map((f) => f.id)).toContain('folder-3');
    });

    it('should filter out deleted folders', async () => {
      // Mock with some deleted folders
      mockElectronAPI.folder.listAll.mockResolvedValue([
        {
          sdId: 'sd-1',
          sdName: 'Personal',
          folders: [
            {
              id: 'folder-1',
              name: 'Active',
              parentId: null,
              sdId: 'sd-1',
              order: 0,
              deleted: false,
            },
            {
              id: 'folder-2',
              name: 'Deleted',
              parentId: null,
              sdId: 'sd-1',
              order: 1,
              deleted: true, // This should be filtered out
            },
          ],
        },
      ]);

      const { result } = renderHook(() => useStorageDirectories(), {
        wrapper: StorageDirectoryProvider,
      });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      const allFolders = result.current.getAllFolders();
      expect(allFolders).toHaveLength(1);
      expect(allFolders[0]?.id).toBe('folder-1');
      expect(allFolders.find((f) => f.id === 'folder-2')).toBeUndefined();
    });
  });

  describe('Helper Methods', () => {
    it('getSdName should return correct name for valid SD', async () => {
      const { result } = renderHook(() => useStorageDirectories(), {
        wrapper: StorageDirectoryProvider,
      });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.getSdName('sd-1')).toBe('Personal');
      expect(result.current.getSdName('sd-2')).toBe('Work');
    });

    it('getSdName should return undefined for unknown SD', async () => {
      const { result } = renderHook(() => useStorageDirectories(), {
        wrapper: StorageDirectoryProvider,
      });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.getSdName('non-existent-sd')).toBeUndefined();
    });

    it('getFoldersForSd should return folders for specific SD', async () => {
      const { result } = renderHook(() => useStorageDirectories(), {
        wrapper: StorageDirectoryProvider,
      });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      const sd1Folders = result.current.getFoldersForSd('sd-1');
      expect(sd1Folders).toHaveLength(1);
      expect(sd1Folders[0]?.id).toBe('folder-1');

      const sd2Folders = result.current.getFoldersForSd('sd-2');
      expect(sd2Folders).toHaveLength(2);
      expect(sd2Folders.map((f) => f.id)).toContain('folder-2');
      expect(sd2Folders.map((f) => f.id)).toContain('folder-3');
    });

    it('getAllFolders should return all folders', async () => {
      const { result } = renderHook(() => useStorageDirectories(), {
        wrapper: StorageDirectoryProvider,
      });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      const allFolders = result.current.getAllFolders();
      expect(allFolders).toHaveLength(3);
    });
  });

  describe('Refresh', () => {
    it('should reload data when refresh is called', async () => {
      const { result } = renderHook(() => useStorageDirectories(), {
        wrapper: StorageDirectoryProvider,
      });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      // Initial call on mount
      expect(mockElectronAPI.sd.list).toHaveBeenCalledTimes(1);
      expect(mockElectronAPI.folder.listAll).toHaveBeenCalledTimes(1);

      // Mock new data for refresh
      mockElectronAPI.sd.list.mockResolvedValue([
        { id: 'sd-1', name: 'Personal', path: '/path/to/personal' },
        { id: 'sd-2', name: 'Work', path: '/path/to/work' },
        { id: 'sd-3', name: 'New SD', path: '/path/to/new' }, // New SD
      ]);

      mockElectronAPI.folder.listAll.mockResolvedValue([
        {
          sdId: 'sd-3',
          sdName: 'New SD',
          folders: [
            {
              id: 'folder-new',
              name: 'New Folder',
              parentId: null,
              sdId: 'sd-3',
              order: 0,
              deleted: false,
            },
          ],
        },
      ]);

      // Call refresh
      await result.current.refresh();

      // Wait for React to update state with new data
      await waitFor(() => {
        expect(result.current.getSdName('sd-3')).toBe('New SD');
      });

      // Should have called APIs again
      expect(mockElectronAPI.sd.list).toHaveBeenCalledTimes(2);
      expect(mockElectronAPI.folder.listAll).toHaveBeenCalledTimes(2);

      // Verify new data is in state
      const allFolders = result.current.getAllFolders();
      expect(allFolders.find((f) => f.id === 'folder-new')).toBeDefined();
    });
  });

  describe('Error Handling', () => {
    it('should handle sd.list failure gracefully', async () => {
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      mockElectronAPI.sd.list.mockRejectedValue(new Error('SD list failed'));

      const { result } = renderHook(() => useStorageDirectories(), {
        wrapper: StorageDirectoryProvider,
      });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      // Should have error state
      expect(result.current.error).toBeTruthy();
      expect(result.current.error).toContain('SD list failed');

      // SD names should be empty
      expect(result.current.getSdName('sd-1')).toBeUndefined();

      consoleErrorSpy.mockRestore();
    });

    it('should handle folder.listAll failure gracefully', async () => {
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      mockElectronAPI.folder.listAll.mockRejectedValue(new Error('Folder list failed'));

      const { result } = renderHook(() => useStorageDirectories(), {
        wrapper: StorageDirectoryProvider,
      });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      // Should have error state
      expect(result.current.error).toBeTruthy();
      expect(result.current.error).toContain('Folder list failed');

      // Folders should be empty
      expect(result.current.getAllFolders()).toHaveLength(0);

      consoleErrorSpy.mockRestore();
    });

    it('should continue loading if one API fails but other succeeds', async () => {
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      mockElectronAPI.folder.listAll.mockRejectedValue(new Error('Folder list failed'));
      // sd.list still succeeds

      const { result } = renderHook(() => useStorageDirectories(), {
        wrapper: StorageDirectoryProvider,
      });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      // Should have error but still have SD names
      expect(result.current.error).toBeTruthy();
      expect(result.current.getSdName('sd-1')).toBe('Personal'); // SD names should still work
      expect(result.current.getAllFolders()).toHaveLength(0); // Folders failed to load

      consoleErrorSpy.mockRestore();
    });
  });

  describe('useSdName hook', () => {
    it('should return SD name when using convenience hook', async () => {
      const { result } = renderHook(() => useSdName('sd-1'), {
        wrapper: StorageDirectoryProvider,
      });

      await waitFor(() => {
        expect(result.current).toBe('Personal');
      });
    });

    it('should return undefined for unknown SD using convenience hook', async () => {
      const { result } = renderHook(() => useSdName('non-existent'), {
        wrapper: StorageDirectoryProvider,
      });

      await waitFor(() => {
        expect(result.current).toBeUndefined();
      });
    });
  });
});
