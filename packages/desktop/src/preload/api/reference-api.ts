/**
 * Reference preload API
 *
 * Exposes bibliographic reference IPC operations to the renderer process.
 */

import { ipcRenderer } from 'electron';
import type { ReferenceCache } from '../../main/database/reference-repository';
import type { CreateReferenceInput, UpdateReferenceInput } from '@notecove/shared';

export const referenceApi = {
  create: (
    sdId: string,
    input: CreateReferenceInput & { id: string }
  ): Promise<ReferenceCache | null> =>
    ipcRenderer.invoke('reference:create', sdId, input) as Promise<ReferenceCache | null>,

  update: (sdId: string, referenceId: string, updates: UpdateReferenceInput): Promise<void> =>
    ipcRenderer.invoke('reference:update', sdId, referenceId, updates) as Promise<void>,

  delete: (sdId: string, referenceId: string): Promise<void> =>
    ipcRenderer.invoke('reference:delete', sdId, referenceId) as Promise<void>,

  get: (referenceId: string): Promise<ReferenceCache | null> =>
    ipcRenderer.invoke('reference:get', referenceId) as Promise<ReferenceCache | null>,

  listBySD: (sdId: string, options?: { includeDeleted?: boolean }): Promise<ReferenceCache[]> =>
    ipcRenderer.invoke('reference:listBySD', sdId, options) as Promise<ReferenceCache[]>,

  getByCitekey: (sdId: string, citekey: string): Promise<ReferenceCache | null> =>
    ipcRenderer.invoke('reference:getByCitekey', sdId, citekey) as Promise<ReferenceCache | null>,

  getByDoi: (sdId: string, doi: string): Promise<ReferenceCache | null> =>
    ipcRenderer.invoke('reference:getByDoi', sdId, doi) as Promise<ReferenceCache | null>,

  onUpdated: (
    callback: (data: { sdId: string; operation: string; referenceId: string }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { sdId: string; operation: string; referenceId: string }
    ) => {
      callback(data);
    };
    ipcRenderer.on('reference.updated', listener);
    return () => {
      ipcRenderer.removeListener('reference.updated', listener);
    };
  },
};
