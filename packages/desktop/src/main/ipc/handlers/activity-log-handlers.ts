/**
 * Activity Log Handlers
 *
 * IPC handlers for querying the persisted activity event log.
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { HandlerContext } from './types';
import {
  EventLogRepository,
  type EventLogFilter,
  type EventLogStats,
} from '../../database/event-log-repository';
import type { NotecoveEvent } from '../../events/event-types';
import { SqliteDatabase } from '../../database';

export function registerActivityLogHandlers(ctx: HandlerContext): void {
  ipcMain.handle(
    'activityLog:query',
    async (
      _event: IpcMainInvokeEvent,
      filter: EventLogFilter
    ): Promise<{ events: NotecoveEvent[] }> => {
      const db = ctx.database as SqliteDatabase;
      const repo = new EventLogRepository(db.getAdapter());
      const events = await repo.query(filter);
      return { events };
    }
  );

  ipcMain.handle('activityLog:getStats', async (): Promise<EventLogStats> => {
    const db = ctx.database as SqliteDatabase;
    const repo = new EventLogRepository(db.getAdapter());
    return repo.getStats();
  });
}

export function unregisterActivityLogHandlers(): void {
  ipcMain.removeHandler('activityLog:query');
  ipcMain.removeHandler('activityLog:getStats');
}
