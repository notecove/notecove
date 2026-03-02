/**
 * Storage Directory Context
 *
 * Provides cached SD names and folders from all SDs for cross-SD folder path display.
 * Auto-refreshes when SDs or folders are created/renamed/deleted.
 */

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

/**
 * Folder data structure with SD association
 */
export interface FolderData {
  id: string;
  name: string;
  parentId: string | null;
  sdId: string;
  order: number;
  deleted: boolean;
}

/**
 * Internal state for the context
 */
interface StorageDirectoryContextState {
  /** Map of SD ID to SD name */
  sdNames: Map<string, string>;
  /** All folders from all SDs */
  folders: FolderData[];
  /** Loading state during initial data fetch */
  loading: boolean;
  /** Error message if data loading failed */
  error: string | null;
}

/**
 * Context value exposed to consumers
 */
export interface StorageDirectoryContextValue extends StorageDirectoryContextState {
  /**
   * Get SD name by ID
   * @param sdId Storage Directory ID
   * @returns SD name if found, undefined otherwise
   */
  getSdName: (sdId: string) => string | undefined;

  /**
   * Get all folders for a specific SD
   * @param sdId Storage Directory ID
   * @returns Array of folders belonging to that SD
   */
  getFoldersForSd: (sdId: string) => FolderData[];

  /**
   * Get all folders from all SDs
   * @returns Array of all folders
   */
  getAllFolders: () => FolderData[];

  /**
   * Manually refresh SD names and folder data
   * @returns Promise that resolves when refresh is complete
   */
  refresh: () => Promise<void>;
}

/**
 * Default state with empty values
 */
const defaultState: StorageDirectoryContextState = {
  sdNames: new Map(),
  folders: [],
  loading: true,
  error: null,
};

/**
 * Create context with default no-op implementations
 */
const StorageDirectoryContext = createContext<StorageDirectoryContextValue>({
  ...defaultState,
  getSdName: () => undefined,
  getFoldersForSd: () => [],
  getAllFolders: () => [],
  refresh: () => Promise.resolve(),
});

/**
 * Provider component
 */
export function StorageDirectoryProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<StorageDirectoryContextState>(defaultState);

  /**
   * Load SD names and folders from all SDs
   */
  const loadData = useCallback(async () => {
    try {
      setState((prev) => ({ ...prev, loading: true, error: null }));

      const errorMessages: string[] = [];

      // Load SD names from sd.list()
      let sdNamesMap = new Map<string, string>();
      try {
        const sdList = await window.electronAPI.sd.list();
        sdNamesMap = new Map(sdList.map((sd) => [sd.id, sd.name]));
      } catch (error) {
        const errorMsg = `Failed to load SD names: ${error instanceof Error ? error.message : String(error)}`;
        console.error('[StorageDirectoryContext]', errorMsg);
        errorMessages.push(errorMsg);
        // Continue to try loading folders even if SD names failed
      }

      // Load folders from all SDs via folder.listAll()
      let allFolders: FolderData[] = [];
      try {
        const folderData = await window.electronAPI.folder.listAll();

        // Flatten folders from all SDs and filter out deleted ones
        allFolders = folderData.flatMap((sd) =>
          sd.folders.filter((folder: FolderData) => !folder.deleted)
        );
      } catch (error) {
        const errorMsg = `Failed to load folders: ${error instanceof Error ? error.message : String(error)}`;
        console.error('[StorageDirectoryContext]', errorMsg);
        errorMessages.push(errorMsg);
        // Set empty folders if loading failed
        allFolders = [];
      }

      // Combine error messages if any
      const finalError = errorMessages.length > 0 ? errorMessages.join('; ') : null;

      // Update state with loaded data
      setState({
        sdNames: sdNamesMap,
        folders: allFolders,
        loading: false,
        error: finalError,
      });

      if (!finalError) {
        console.log(
          `[StorageDirectoryContext] Loaded ${sdNamesMap.size} SDs and ${allFolders.length} folders`
        );
      }
    } catch (error) {
      const errorMsg = `Unexpected error loading data: ${error instanceof Error ? error.message : String(error)}`;
      console.error('[StorageDirectoryContext]', errorMsg);
      setState((prev) => ({
        ...prev,
        loading: false,
        error: errorMsg,
      }));
    }
  }, []);

  /**
   * Refresh SD names and folder data
   */
  const refresh = useCallback(async () => {
    await loadData();
  }, [loadData]);

  // Load data on mount
  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Refresh when folders are created, renamed, deleted, moved, or reordered
  useEffect(() => {
    const unsubscribeFolder = window.electronAPI.folder.onUpdated(() => {
      void loadData();
    });
    const unsubscribeSd = window.electronAPI.sd.onUpdated(() => {
      void loadData();
    });
    return () => {
      unsubscribeFolder();
      unsubscribeSd();
    };
  }, [loadData]);

  // Helper functions (minimal implementations)
  const getSdName = useCallback(
    (sdId: string): string | undefined => {
      return state.sdNames.get(sdId);
    },
    [state.sdNames]
  );

  const getFoldersForSd = useCallback(
    (sdId: string): FolderData[] => {
      return state.folders.filter((f) => f.sdId === sdId);
    },
    [state.folders]
  );

  const getAllFolders = useCallback((): FolderData[] => {
    return state.folders;
  }, [state.folders]);

  const value: StorageDirectoryContextValue = {
    ...state,
    getSdName,
    getFoldersForSd,
    getAllFolders,
    refresh,
  };

  return (
    <StorageDirectoryContext.Provider value={value}>{children}</StorageDirectoryContext.Provider>
  );
}

/**
 * Hook to access the full storage directory context
 */
export function useStorageDirectories(): StorageDirectoryContextValue {
  return useContext(StorageDirectoryContext);
}

/**
 * Hook to get SD name by ID (convenience hook)
 * @param sdId Storage Directory ID
 * @returns SD name if found, undefined otherwise
 */
export function useSdName(sdId: string): string | undefined {
  const { getSdName } = useStorageDirectories();
  return getSdName(sdId);
}

export { StorageDirectoryContext };
