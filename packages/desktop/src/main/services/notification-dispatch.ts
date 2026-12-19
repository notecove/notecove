/**
 * Notification Dispatch
 *
 * Bridges a mutation's before/after TaskCache snapshots to the shared
 * NotificationEvaluator: fetches the task's project's rules, converts the
 * snapshots to FilterableTask, and returns any rule matches for the caller to
 * emit as task.notification_matched events. Call sites: the CLI server's task
 * PATCH route (origin 'cli') and sd-watcher-callbacks.ts's sync reload path
 * (origin 'sync').
 */

import type { FilterableTask, Logger } from '@notecove/shared';
import type { TaskCache } from '../database/task-repository';
import type { NotificationRuleRepository } from '../database/notification-rule-repository';
import {
  NotificationEvaluator,
  type NotificationMatch,
  type NotificationOrigin,
} from './notification-evaluator';
import { feedNotificationMatches } from './notification-pipeline';

let sharedEvaluator: NotificationEvaluator | undefined;

/** The evaluator's redundant-event dedup cache must persist across calls, so it's a singleton. */
function getSharedNotificationEvaluator(logger: Logger): NotificationEvaluator {
  if (!sharedEvaluator) {
    sharedEvaluator = new NotificationEvaluator(logger);
  }
  return sharedEvaluator;
}

function taskCacheToFilterableTask(task: TaskCache): FilterableTask {
  return {
    stateId: task.stateId,
    typeId: task.typeId,
    typeIds: task.typeIds,
    priority: task.priority,
    hasUncompletedBlockers: task.hasUncompletedBlockers,
    blockerCount: task.blockerCount,
    isTerminal: task.isTerminal,
    parentTaskId: task.parentTaskId,
    childCount: task.childCount,
    hasGrandchildren: task.hasGrandchildren,
    hasGreatGrandchildren: task.hasGreatGrandchildren,
    taskId: task.id,
    createdAt: task.created,
    modifiedAt: task.modified,
  };
}

export interface EvaluateTaskNotificationParams {
  taskId: string;
  beforeTask: TaskCache | null;
  afterTask: TaskCache;
  origin: NotificationOrigin;
}

export async function evaluateTaskNotification(
  ruleRepo: NotificationRuleRepository,
  logger: Logger,
  params: EvaluateTaskNotificationParams
): Promise<NotificationMatch[]> {
  const rules = await ruleRepo.listByProject(params.afterTask.projectId);
  if (rules.length === 0) return [];

  const evaluator = getSharedNotificationEvaluator(logger);
  return evaluator.evaluate({
    taskId: params.taskId,
    beforeTask: params.beforeTask ? taskCacheToFilterableTask(params.beforeTask) : null,
    afterTask: taskCacheToFilterableTask(params.afterTask),
    origin: params.origin,
    rules,
  });
}

/** Item shape accepted by both emitLocalEvent (cli-server.ts) and emitSyncEvent (sd-watcher-callbacks.ts). */
type NotificationEventItem = {
  type: 'note' | 'task' | 'folder' | 'project' | 'smart_folder';
  id: string;
} | null;

export interface DispatchTaskNotificationsParams {
  ruleRepo: NotificationRuleRepository;
  logger: Logger;
  /** The caller's emitLocalEvent/emitSyncEvent — used to emit task.notification_matched per match. */
  emitEvent: (type: string, item: NotificationEventItem, payload: Record<string, unknown>) => void;
  /** Logged as the message if evaluation throws, identifying which call site failed. */
  errorContext: string;
  evaluate: EvaluateTaskNotificationParams;
}

/**
 * Evaluates notification rules for a task mutation, emits task.notification_matched for
 * each match, and feeds the matches into the shared NotificationPipeline — all best-effort:
 * any error is logged via errorContext and never propagates to the caller.
 */
export async function dispatchTaskNotifications(
  args: DispatchTaskNotificationsParams
): Promise<void> {
  const { ruleRepo, logger, emitEvent, errorContext, evaluate } = args;
  try {
    const matches = await evaluateTaskNotification(ruleRepo, logger, evaluate);
    for (const match of matches) {
      emitEvent(
        'task.notification_matched',
        { type: 'task', id: evaluate.taskId },
        { ruleId: match.rule.id, ruleName: match.rule.name, origin: match.origin }
      );
    }
    feedNotificationMatches(matches);
  } catch (err) {
    logger.error(errorContext, err instanceof Error ? err : undefined);
  }
}
