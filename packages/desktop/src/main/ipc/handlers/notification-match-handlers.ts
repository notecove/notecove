/**
 * Notification Match IPC Handlers
 *
 * Read-only access to the shared NotificationPipeline's in-memory recent-matches buffer,
 * consumed by the Settings UI's Recent Notifications view. Not persisted across restarts.
 *
 * @see match-coalescing-buffer.ts for the buffer itself
 * @see plans/notify-on-events (Plan note, Phase 6)
 */

import { ipcMain } from 'electron';
import type { HandlerContext } from './types';
import type { SqliteDatabase } from '../../database';
import type { TaskCache } from '../../database/task-repository';
import { getRecentNotificationMatches } from '../../services/notification-pipeline';

export interface RecentNotificationMatchDto {
  ruleId: string;
  ruleName: string;
  projectId: string;
  taskId: string;
  matchedAt: number;
  /** null if the task has since been deleted. */
  task: TaskCache | null;
}

export function registerNotificationMatchHandlers(ctx: HandlerContext): void {
  ipcMain.handle(
    'notification-match:listRecent',
    async (): Promise<RecentNotificationMatchDto[]> => {
      const matches = getRecentNotificationMatches();
      const taskRepo = (ctx.database as SqliteDatabase).getTaskRepository();
      return Promise.all(
        matches.map(async (match) => ({
          ruleId: match.rule.id,
          ruleName: match.rule.name,
          projectId: match.rule.projectId,
          taskId: match.taskId,
          matchedAt: match.matchedAt,
          task: await taskRepo.getTask(match.taskId),
        }))
      );
    }
  );
}

export function unregisterNotificationMatchHandlers(): void {
  ipcMain.removeHandler('notification-match:listRecent');
}
