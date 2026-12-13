/**
 * Projects desktop `ActivitySession`/`RevisionTag` values down to the public
 * `HistorySession`/`HistoryTag` shapes (see
 * packages/shared/src/schemas/history.ts). Explicit field-by-field, never a
 * raw spread: `ActivitySession` carries `updates` (raw CRDT update bytes)
 * and optional `parallelBranches` (which nest the same raw updates again),
 * and `RevisionTag` carries a raw CRDT `stateVector` — none of that is
 * meant to reach the CLI API.
 */
import type { ActivitySession } from '@notecove/shared/history';
import type { RevisionTag } from '@shared/crdt';
import type { HistorySession, HistoryTag } from '@notecove/shared/schemas';

export function toHistoryTag(tag: RevisionTag): HistoryTag {
  return {
    id: tag.id,
    name: tag.name,
    createdAt: tag.createdAt,
    ...(tag.historyTimestamp !== undefined && { historyTimestamp: tag.historyTimestamp }),
  };
}

export function toHistorySession(session: ActivitySession): HistorySession {
  return {
    id: session.id,
    startTime: session.startTime,
    endTime: session.endTime,
    updateCount: session.updateCount,
    instanceIds: session.instanceIds,
    tags: session.tags.map(toHistoryTag),
  };
}
