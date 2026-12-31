/**
 * useSmartFolders Hook
 *
 * Fetches smart folders for the current SD and subscribes to live updates.
 * Built on useLiveResource (gh#131 code review Finding #10).
 */

import type { SmartFolderCacheData } from '../types/electron';
import { useLiveResource } from './useLiveResource';

export function useSmartFolders(sdId: string | null | undefined, crossSd = false) {
  const {
    data: smartFolders,
    loading,
    error,
  } = useLiveResource<SmartFolderCacheData[]>(
    [],
    crossSd || !!sdId,
    async () => {
      const data = crossSd
        ? await window.electronAPI.smartFolder.listAll()
        : await window.electronAPI.smartFolder.list(sdId!);
      return data
        .filter((sf) => !sf.deleted)
        .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
    },
    (reload, setData) => {
      const cleanupUpdated = window.electronAPI.smartFolder.onUpdated((data) => {
        // Reload on any update when cross-SD, or only for matching SD
        if (crossSd || data.sdId === sdId) reload();
      });

      const cleanupReordered = window.electronAPI.smartFolder.onReordered((data) => {
        setData((prev) => {
          const orderMap = new Map(data.folderIds.map((id, i) => [id, i]));
          return [...prev].sort((a, b) => {
            const aOrder = orderMap.has(a.id) ? (orderMap.get(a.id) as number) : prev.length;
            const bOrder = orderMap.has(b.id) ? (orderMap.get(b.id) as number) : prev.length;
            return aOrder - bOrder;
          });
        });
      });

      return [cleanupUpdated, cleanupReordered];
    },
    [sdId, crossSd]
  );

  return { smartFolders, loading, error };
}
