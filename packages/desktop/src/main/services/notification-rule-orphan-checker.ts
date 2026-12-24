/**
 * Notification Rule Orphan Checker
 *
 * Detects notification rules whose from/to TransitionFilter references a state or
 * type id that no longer exists in the project's board config (e.g. the state/type
 * was since deleted via the desktop UI, the CLI, or remote sync). Re-validates against
 * the project's current `getStates`/`getTypes` rather than reacting to any single
 * deletion event, since the three removal paths emit inconsistent (or no) events.
 *
 * @see plans/notify-on-events (Plan note, Phase 6, "Surface and alert on orphaned rule references")
 */

import { parseFilter, isTransitionFilterOrphaned, type ProjectEntityRefs } from '@notecove/shared';
import type { EntityId, Logger } from '@notecove/shared';
import type {
  NotificationRuleRepository,
  NotificationRule,
} from '../database/notification-rule-repository';
import type { ProjectRepository } from '../database/project-repository';

export interface OrphanCheckResult {
  /** Rules that transitioned from not-broken to broken during this check (fire an alert for these). */
  newlyBroken: NotificationRule[];
}

/**
 * Re-validates every notification rule for a project against its current board config,
 * persists any broken/un-broken status change, and returns only the rules that just
 * became broken (so callers can alert on them without re-alerting every check).
 */
export async function checkOrphanedRulesForProject(
  ruleRepo: NotificationRuleRepository,
  projectRepo: ProjectRepository,
  projectId: EntityId,
  logger: Logger
): Promise<OrphanCheckResult> {
  const [rules, states, types] = await Promise.all([
    ruleRepo.listByProject(projectId),
    projectRepo.getStates(projectId),
    projectRepo.getTypes(projectId),
  ]);

  const refs: ProjectEntityRefs = {
    stateIds: new Set(states.map((s) => s.id)),
    typeIds: new Set(types.map((t) => t.id)),
  };

  const newlyBroken: NotificationRule[] = [];

  for (const rule of rules) {
    const from = parseFilter(rule.fromFilterJson ?? undefined);
    const to = parseFilter(rule.toFilterJson ?? undefined);
    const isOrphaned = isTransitionFilterOrphaned(
      { ...(from ? { from } : {}), ...(to ? { to } : {}) },
      refs
    );

    if (isOrphaned === rule.broken) {
      continue;
    }

    logger.debug('[NotificationRuleOrphanChecker] rule broken status changed', {
      ruleId: rule.id,
      projectId,
      broken: isOrphaned,
    });
    await ruleRepo.setBroken(rule.id, isOrphaned);

    if (isOrphaned) {
      newlyBroken.push(rule);
    }
  }

  return { newlyBroken };
}
