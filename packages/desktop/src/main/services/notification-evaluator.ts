/**
 * Notification Evaluator
 *
 * Decides whether a task mutation should fire a local notification, by checking a
 * before/after task snapshot against the user's notification rules via
 * matchesTransition(). Never fires for UI-originated mutations (the user already
 * knows about changes they made themselves); fires for CLI and live sync mutations;
 * fires for bulk catch-up/replay mutations only when a rule opts in via notifyOnCatchup.
 *
 * @see plans/notify-on-events (Plan note, Phase 4)
 */

import { matchesTransition, parseFilter, type FilterableTask } from '@notecove/shared';
import type { EntityId, Logger } from '@notecove/shared';
import type { NotificationRule } from '../database/notification-rule-repository';

/**
 * Simplified mutation-origin classification the evaluator cares about, derived by the
 * caller from Phase 3's cliOriginated flag (ipc->'ui', cli route->'cli') or from the
 * CRDT UpdateOrigin seen on the sync path ('sync' for a live incremental update, 'catchup'
 * for load/reload/warmup/migration/initial-peer-catchup replay).
 */
export type NotificationOrigin = 'ui' | 'cli' | 'sync' | 'catchup';

export interface NotificationEvaluationInput {
  /** The task's own ID; used for dedup and to identify the match to callers. */
  taskId: string;
  /** Null for task creation (no prior state existed). */
  beforeTask: FilterableTask | null;
  afterTask: FilterableTask;
  origin: NotificationOrigin;
  /** The notification rules to check — callers should pre-scope this to the task's project. */
  rules: NotificationRule[];
}

export interface NotificationMatch {
  rule: NotificationRule;
  taskId: string;
  beforeTask: FilterableTask | null;
  afterTask: FilterableTask;
  origin: NotificationOrigin;
}

export interface NotificationNavigationTarget {
  projectId: EntityId;
  taskId: EntityId;
}

/** The {projectId, taskId} pair to navigate to when a match's notification is clicked. */
export function navigationTargetFor(match: NotificationMatch): NotificationNavigationTarget {
  return { projectId: match.rule.projectId, taskId: match.taskId };
}

export class NotificationEvaluator {
  /**
   * Tracks the most recent (origin, before, after) signature evaluated per task, so a
   * redundant CRDT update event for the same semantic transition doesn't fire twice.
   */
  private readonly lastEvaluated = new Map<string, string>();

  constructor(private readonly logger: Logger) {}

  evaluate(input: NotificationEvaluationInput): NotificationMatch[] {
    const { taskId, beforeTask, afterTask, origin, rules } = input;

    if (origin === 'ui') {
      this.logger.debug('[NotificationEvaluator] skipping UI-originated mutation', { taskId });
      return [];
    }

    const signature = JSON.stringify({ origin, beforeTask, afterTask });
    if (this.lastEvaluated.get(taskId) === signature) {
      this.logger.debug(
        '[NotificationEvaluator] skipping duplicate evaluation for the same transition',
        { taskId, origin }
      );
      return [];
    }
    this.lastEvaluated.set(taskId, signature);

    const matches: NotificationMatch[] = [];
    for (const rule of rules) {
      if (!rule.enabled) {
        this.logger.debug('[NotificationEvaluator] rule disabled, skipping', {
          taskId,
          ruleId: rule.id,
        });
        continue;
      }

      if (origin === 'catchup' && !rule.notifyOnCatchup) {
        this.logger.debug(
          '[NotificationEvaluator] catchup origin and notifyOnCatchup=false, skipping',
          { taskId, ruleId: rule.id }
        );
        continue;
      }

      const from = parseFilter(rule.fromFilterJson ?? undefined);
      const to = parseFilter(rule.toFilterJson ?? undefined);
      const matched = matchesTransition(beforeTask, afterTask, {
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
      });

      this.logger.debug('[NotificationEvaluator] evaluated rule', {
        taskId,
        ruleId: rule.id,
        origin,
        matched,
      });

      if (matched) {
        matches.push({ rule, taskId, beforeTask, afterTask, origin });
      }
    }

    return matches;
  }
}
