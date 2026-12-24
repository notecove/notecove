/**
 * Pomodoro IPC Handlers
 *
 * IPC handlers for Pomodoro timer operations: saveSession, getSessions
 */

import { ipcMain, Notification, type IpcMainInvokeEvent } from 'electron';
import type { HandlerContext } from './types';
import type { PomodoroSession } from '@notecove/shared';

/**
 * Register all Pomodoro IPC handlers
 */
export function registerPomodoroHandlers(ctx: HandlerContext): void {
  ipcMain.handle('pomodoro:saveSession', handleSaveSession(ctx));
  ipcMain.handle('pomodoro:getSessions', handleGetSessions(ctx));
  ipcMain.handle('pomodoro:showNotification', handleShowNotification());
}

/**
 * Unregister all Pomodoro IPC handlers
 */
export function unregisterPomodoroHandlers(): void {
  ipcMain.removeHandler('pomodoro:saveSession');
  ipcMain.removeHandler('pomodoro:getSessions');
  ipcMain.removeHandler('pomodoro:showNotification');
}

// =============================================================================
// Handler Factories
// =============================================================================

function handleSaveSession(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, session: PomodoroSession): Promise<void> => {
    await ctx.database.saveSession(session);
  };
}

function handleGetSessions(ctx: HandlerContext) {
  return (_event: IpcMainInvokeEvent, sdId: string, limit?: number): Promise<PomodoroSession[]> => {
    return ctx.database.getSessions(sdId, limit ?? 100);
  };
}

function handleShowNotification() {
  return (_event: IpcMainInvokeEvent, title: string, body: string): void => {
    if (!Notification.isSupported()) return;
    // focus-ok: an OS notification banner, not a window; it does not take focus
    new Notification({ title, body }).show();
  };
}
