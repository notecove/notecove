/**
 * Notification Rule Orphan Watcher
 *
 * Wires checkOrphanedRulesForProject() into the main-process EventBus so that deleting a
 * state/type a rule references marks the rule broken and fires a one-time OS alert via the
 * shared NotificationPipeline, reusing Phase 5's delivery path.
 *
 * Listens on `project.state_removed`/`project.type_removed` (the specific desktop-IPC events)
 * and, as a catch-all for the CLI and remote-sync removal paths which don't emit those specific
 * events, on the generic `project.modified` event too — mirroring the same gap-workaround the
 * renderer's useProjectStates/useProjectTypes hooks already use.
 *
 * @see notification-rule-orphan-checker.ts for the pull-based detection itself
 * @see plans/notify-on-events (Plan note, Phase 6, "Surface and alert on orphaned rule references")
 */

import type { EntityId, Logger } from '@notecove/shared';
import type { Database } from '@notecove/shared';
import type { EventBus } from '../events/event-bus';
import type { NotecoveEvent } from '../events/event-types';
import type { SqliteDatabase } from '../database';
import { checkOrphanedRulesForProject } from './notification-rule-orphan-checker';

export interface OrphanWatcherContext {
  database: Database;
  logger: Logger;
  broadcastToAll: (channel: string, ...args: unknown[]) => void;
}

export interface BrokenRuleAlertSink {
  deliverBrokenRuleAlert: (ruleName: string) => void;
}

/** Re-validates one project's rules and alerts+broadcasts for any that just became broken. */
export async function checkAndAlertForProject(
  ctx: OrphanWatcherContext,
  pipeline: BrokenRuleAlertSink,
  projectId: EntityId
): Promise<void> {
  const db = ctx.database as SqliteDatabase;
  const { newlyBroken } = await checkOrphanedRulesForProject(
    db.getNotificationRuleRepository(),
    db.getProjectRepository(),
    projectId,
    ctx.logger
  );

  for (const rule of newlyBroken) {
    pipeline.deliverBrokenRuleAlert(rule.name);
    ctx.broadcastToAll('notification-rule:updated', { projectId });
  }
}

/** Subscribes to the EventBus; returns a disposer that unsubscribes. */
export function wireNotificationRuleOrphanWatcher(
  ctx: OrphanWatcherContext & { eventBus: EventBus },
  pipeline: BrokenRuleAlertSink
): () => void {
  const handler = (event: NotecoveEvent): void => {
    const projectId = event.item.id;
    checkAndAlertForProject(ctx, pipeline, projectId).catch((err) => {
      ctx.logger.error(
        '[NotificationRuleOrphanWatcher] Failed to check orphaned rules for project',
        err instanceof Error ? err : undefined
      );
    });
  };

  const unsubscribers = [
    ctx.eventBus.on('project.state_removed', handler),
    ctx.eventBus.on('project.type_removed', handler),
    ctx.eventBus.on('project.modified', handler),
  ];

  return () => unsubscribers.forEach((unsub) => unsub());
}
