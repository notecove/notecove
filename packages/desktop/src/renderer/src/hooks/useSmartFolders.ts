/**
 * useSmartFolders Hook
 *
 * Fetches smart folders for the current SD and subscribes to live updates.
 */

import { useState, useEffect } from 'react';
import type { SmartFolderCacheData } from '../types/electron';

export function useSmartFolders(sdId: string | null | undefined) {
  const [smartFolders, setSmartFolders] = useState<SmartFolderCacheData[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!sdId) {
      setSmartFolders([]);
      setLoading(false);
      setError(null);
      return;
    }

    let isActive = true;

    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await window.electronAPI.smartFolder.list(sdId);
        if (isActive) {
          const active = data
            .filter((sf) => !sf.deleted)
            .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
          setSmartFolders(active);
        }
      } catch (err) {
        console.error('[useSmartFolders] Failed to load smart folders:', err);
        if (isActive) {
          setError(err instanceof Error ? err : new Error('Failed to load smart folders'));
        }
      } finally {
        if (isActive) {
          setLoading(false);
        }
      }
    };

    void load();

    const cleanupUpdated = window.electronAPI.smartFolder.onUpdated((data) => {
      if (data.sdId === sdId && isActive) {
        void load();
      }
    });

    const cleanupReordered = window.electronAPI.smartFolder.onReordered((data) => {
      if (isActive) {
        setSmartFolders((prev) => {
          const orderMap = new Map(data.folderIds.map((id, i) => [id, i]));
          return [...prev].sort((a, b) => {
            const aOrder = orderMap.has(a.id) ? (orderMap.get(a.id) as number) : prev.length;
            const bOrder = orderMap.has(b.id) ? (orderMap.get(b.id) as number) : prev.length;
            return aOrder - bOrder;
          });
        });
      }
    });

    return () => {
      isActive = false;
      cleanupUpdated();
      cleanupReordered();
    };
  }, [sdId]);

  return { smartFolders, loading, error };
}
