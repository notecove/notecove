/**
 * Smart Folder preload API
 *
 * Exposes smart folder IPC operations to the renderer process.
 */

import { ipcRenderer } from 'electron';
import type { SmartFolderCache } from '../../main/database/smart-folder-repository';
import type { FilterConfig, SortConfig, SmartFolder } from '@notecove/shared';

export const smartFolderApi = {
  list: (sdId: string): Promise<SmartFolderCache[]> =>
    ipcRenderer.invoke('smart-folder:list', sdId) as Promise<SmartFolderCache[]>,

  listAll: (): Promise<SmartFolderCache[]> =>
    ipcRenderer.invoke('smart-folder:listAll') as Promise<SmartFolderCache[]>,

  get: (id: string): Promise<SmartFolderCache | null> =>
    ipcRenderer.invoke('smart-folder:get', id) as Promise<SmartFolderCache | null>,

  create: (
    sdId: string,
    name: string,
    icon: string,
    filter: FilterConfig,
    sort: SortConfig
  ): Promise<SmartFolder> =>
    ipcRenderer.invoke(
      'smart-folder:create',
      sdId,
      name,
      icon,
      filter,
      sort
    ) as Promise<SmartFolder>,

  update: (
    id: string,
    sdId: string,
    updates: { name?: string; icon?: string; filter?: FilterConfig; sort?: SortConfig }
  ): Promise<void> => ipcRenderer.invoke('smart-folder:update', id, sdId, updates) as Promise<void>,

  delete: (id: string, sdId: string): Promise<void> =>
    ipcRenderer.invoke('smart-folder:delete', id, sdId) as Promise<void>,

  query: (id: string, limit?: number): Promise<Record<string, unknown>[]> =>
    ipcRenderer.invoke('smart-folder:query', id, limit) as Promise<Record<string, unknown>[]>,

  count: (id: string): Promise<number> =>
    ipcRenderer.invoke('smart-folder:count', id) as Promise<number>,

  updatePosition: (
    smartFolderId: string,
    sdId: string,
    itemId: string,
    itemType: string,
    position: string
  ): Promise<void> =>
    ipcRenderer.invoke(
      'smart-folder:update-position',
      smartFolderId,
      sdId,
      itemId,
      itemType,
      position
    ) as Promise<void>,

  duplicate: (id: string, sdId: string): Promise<SmartFolder> =>
    ipcRenderer.invoke('smart-folder:duplicate', id, sdId) as Promise<SmartFolder>,

  reorder: (sdId: string, folderIds: string[]): Promise<void> =>
    ipcRenderer.invoke('smart-folder:reorder', sdId, folderIds) as Promise<void>,

  queryDirect: (
    filter: FilterConfig,
    sort: SortConfig,
    limit?: number
  ): Promise<Record<string, unknown>[]> =>
    ipcRenderer.invoke('smart-folder:queryDirect', filter, sort, limit) as Promise<
      Record<string, unknown>[]
    >,

  countDirect: (filter: FilterConfig, sort: SortConfig): Promise<number> =>
    ipcRenderer.invoke('smart-folder:countDirect', filter, sort) as Promise<number>,

  onUpdated: (
    callback: (data: { sdId: string; operation: string; smartFolderId: string }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { sdId: string; operation: string; smartFolderId: string }
    ) => {
      callback(data);
    };
    ipcRenderer.on('smart_folder.updated', listener);
    return () => {
      ipcRenderer.removeListener('smart_folder.updated', listener);
    };
  },

  onReordered: (callback: (data: { sdId: string; folderIds: string[] }) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { sdId: string; folderIds: string[] }
    ) => {
      callback(data);
    };
    ipcRenderer.on('smart_folder.reordered', listener);
    return () => {
      ipcRenderer.removeListener('smart_folder.reordered', listener);
    };
  },
};
