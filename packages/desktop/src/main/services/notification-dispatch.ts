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
