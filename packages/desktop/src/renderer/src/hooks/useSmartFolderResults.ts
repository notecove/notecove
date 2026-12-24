/**
 * useSmartFolderResults Hook
 *
 * Fetches smart folder metadata and query results.
 * Subscribes to smartFolder.onUpdated for live updates.
 */

import { useState, useEffect } from 'react';
import type { SmartFolderCacheData } from '../types/electron';

interface SmartFolderResultItem {
  item_type: string;
  id: string;
  title: string;
  sd_id: string;
  [key: string]: unknown;
}

export function useSmartFolderResults(smartFolderId: string | null) {
  const [items, setItems] = useState<SmartFolderResultItem[]>([]);
  const [smartFolder, setSmartFolder] = useState<SmartFolderCacheData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!smartFolderId) {
      setItems([]);
      setSmartFolder(null);
      setLoading(false);
      setError(null);
      return;
    }

    let isActive = true;

    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const [metadata, results] = await Promise.all([
          window.electronAPI.smartFolder.get(smartFolderId),
          window.electronAPI.smartFolder.query(smartFolderId),
        ]);
        if (isActive) {
          setSmartFolder(metadata);
          setItems(results as SmartFolderResultItem[]);
        }
      } catch (err) {
        if (isActive) {
          setError(err instanceof Error ? err : new Error('Failed to load smart folder results'));
          setItems([]);
        }
      } finally {
        if (isActive) setLoading(false);
      }
    };

    void load();

    const cleanupSmartFolder = window.electronAPI.smartFolder.onUpdated((data) => {
      if (!isActive) return;
      if (data.smartFolderId !== undefined && data.smartFolderId !== smartFolderId) {
        // Update is for a different smart folder — ignore
        return;
      }
      if (data.operation === 'delete' && data.smartFolderId === smartFolderId) {
        // Folder was deleted — clear state instead of reloading
        setItems([]);
        setSmartFolder(null);
        return;
      }
      void load();
    });

    const cleanupNoteDeleted = window.electronAPI.note.onDeleted(() => {
      if (!isActive) return;
      void load();
    });

    const cleanupNoteRestored = window.electronAPI.note.onRestored(() => {
      if (!isActive) return;
      void load();
    });

    const cleanupTaskUpdated = window.electronAPI.task.onUpdated(() => {
      if (!isActive) return;
      void load();
    });

    return () => {
      isActive = false;
      cleanupSmartFolder();
      cleanupNoteDeleted();
      cleanupNoteRestored();
      cleanupTaskUpdated();
    };
  }, [smartFolderId]);

  return { items, smartFolder, loading, error };
}
