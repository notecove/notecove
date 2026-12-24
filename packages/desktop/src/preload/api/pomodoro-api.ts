/**
 * Pomodoro timer API: save and retrieve Pomodoro sessions
 */

import { ipcRenderer } from 'electron';
import type { PomodoroSession } from '@notecove/shared';

export const pomodoroApi = {
  saveSession: (session: PomodoroSession): Promise<void> =>
    ipcRenderer.invoke('pomodoro:saveSession', session) as Promise<void>,

  getSessions: (sdId: string, limit?: number): Promise<PomodoroSession[]> =>
    ipcRenderer.invoke('pomodoro:getSessions', sdId, limit) as Promise<PomodoroSession[]>,

  showNotification: (title: string, body: string): Promise<void> =>
    ipcRenderer.invoke('pomodoro:showNotification', title, body) as Promise<void>,
};
