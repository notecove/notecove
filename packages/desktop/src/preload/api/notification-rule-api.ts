/**
 * Notification Rule preload API
 *
 * Exposes NotificationRuleRepository CRUD to the renderer process (Settings UI).
 */

import { ipcRenderer } from 'electron';
import type {
  NotificationRule,
  NotificationRuleInput,
  NotificationRuleUpdate,
} from '../../main/database/notification-rule-repository';

export const notificationRuleApi = {
  listByProject: (projectId: string): Promise<NotificationRule[]> =>
    ipcRenderer.invoke('notification-rule:listByProject', projectId) as Promise<NotificationRule[]>,

  create: (input: NotificationRuleInput): Promise<NotificationRule> =>
    ipcRenderer.invoke('notification-rule:create', input) as Promise<NotificationRule>,

  update: (id: string, projectId: string, patch: NotificationRuleUpdate): Promise<void> =>
    ipcRenderer.invoke('notification-rule:update', id, projectId, patch) as Promise<void>,

  setEnabled: (id: string, projectId: string, enabled: boolean): Promise<void> =>
    ipcRenderer.invoke('notification-rule:setEnabled', id, projectId, enabled) as Promise<void>,

  remove: (id: string, projectId: string): Promise<void> =>
    ipcRenderer.invoke('notification-rule:remove', id, projectId) as Promise<void>,

  onUpdated: (callback: (data: { projectId: string }) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, data: { projectId: string }) => {
      callback(data);
    };
    ipcRenderer.on('notification-rule:updated', listener);
    return () => {
      ipcRenderer.removeListener('notification-rule:updated', listener);
    };
  },
};
