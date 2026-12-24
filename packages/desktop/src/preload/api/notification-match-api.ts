/**
 * Notification Match preload API
 *
 * Exposes read-only access to the shared NotificationPipeline's recent-matches buffer
 * to the renderer process (Settings UI's Recent Notifications view).
 */

import { ipcRenderer } from 'electron';
import type { RecentNotificationMatchDto } from '../../main/ipc/handlers/notification-match-handlers';

export const notificationMatchApi = {
  listRecent: (): Promise<RecentNotificationMatchDto[]> =>
    ipcRenderer.invoke('notification-match:listRecent') as Promise<RecentNotificationMatchDto[]>,
};
