/**
 * Activity Log API
 */

import { ipcRenderer } from 'electron';
import type { EventLogFilter, EventLogStats } from '../../main/database/event-log-repository';
import type { NotecoveEvent } from '../../main/events/event-types';

export const activityLogApi = {
  query: (filter: EventLogFilter): Promise<{ events: NotecoveEvent[] }> =>
    ipcRenderer.invoke('activityLog:query', filter) as Promise<{ events: NotecoveEvent[] }>,

  getStats: (): Promise<EventLogStats> =>
    ipcRenderer.invoke('activityLog:getStats') as Promise<EventLogStats>,
};
