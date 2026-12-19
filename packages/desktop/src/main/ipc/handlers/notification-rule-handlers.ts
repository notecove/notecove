/**
 * Notification Rule IPC Handlers
 *
 * CRUD for the local-only (never synced) per-profile event-notification rules stored in
 * NotificationRuleRepository, consumed by the Settings UI (Notifications tab).
 *
 * @see notification-evaluator.ts for how rules are consumed at mutation time
 * @see plans/notify-on-events (Plan note, Phase 6)
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { HandlerContext } from './types';
import type { SqliteDatabase } from '../../database';
import type {
  NotificationRule,
  NotificationRuleInput,
  NotificationRuleUpdate,
} from '../../database/notification-rule-repository';

function getRuleRepo(ctx: HandlerContext) {
  return (ctx.database as SqliteDatabase).getNotificationRuleRepository();
}

export function registerNotificationRuleHandlers(ctx: HandlerContext): void {
  ipcMain.handle(
    'notification-rule:listByProject',
    async (_event: IpcMainInvokeEvent, projectId: string): Promise<NotificationRule[]> => {
      return getRuleRepo(ctx).listByProject(projectId);
    }
  );

  ipcMain.handle(
    'notification-rule:create',
    async (_event: IpcMainInvokeEvent, input: NotificationRuleInput): Promise<NotificationRule> => {
      const rule = await getRuleRepo(ctx).create(input);
      ctx.broadcastToAll('notification-rule:updated', { projectId: rule.projectId });
      return rule;
    }
  );

  ipcMain.handle(
    'notification-rule:update',
    async (
      _event: IpcMainInvokeEvent,
      id: string,
      projectId: string,
      patch: NotificationRuleUpdate
    ): Promise<void> => {
      await getRuleRepo(ctx).update(id, patch);
      ctx.broadcastToAll('notification-rule:updated', { projectId });
    }
  );

  ipcMain.handle(
    'notification-rule:setEnabled',
    async (
      _event: IpcMainInvokeEvent,
      id: string,
      projectId: string,
      enabled: boolean
    ): Promise<void> => {
      await getRuleRepo(ctx).setEnabled(id, enabled);
      ctx.broadcastToAll('notification-rule:updated', { projectId });
    }
  );

  ipcMain.handle(
    'notification-rule:remove',
    async (_event: IpcMainInvokeEvent, id: string, projectId: string): Promise<void> => {
      await getRuleRepo(ctx).remove(id);
      ctx.broadcastToAll('notification-rule:updated', { projectId });
    }
  );
}

export function unregisterNotificationRuleHandlers(): void {
  ipcMain.removeHandler('notification-rule:listByProject');
  ipcMain.removeHandler('notification-rule:create');
  ipcMain.removeHandler('notification-rule:update');
  ipcMain.removeHandler('notification-rule:setEnabled');
  ipcMain.removeHandler('notification-rule:remove');
}
