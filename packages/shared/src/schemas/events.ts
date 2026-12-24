/**
 * Event / activity-log schema family — the CLI --json-per-line shape for
 * `events`, `events recent`, `activity search`, and `activity tail`.
 *
 * All four commands emit the exact same envelope (NotecoveEvent, from
 * packages/desktop/src/main/events/event-types.ts): the SSE stream writes it
 * straight to the wire, the recent-events ring buffer returns it verbatim,
 * and EventLogRepository persists/reconstructs it losslessly (see
 * rowToEvent in event-log-repository.ts) — so the "live event" and
 * "persisted activity-log entry" shapes are identical. `ActivityEntrySchema`
 * is exported as a named alias of `EventSchema` for readability at each
 * command's call site, not a separate shape (gh#123 Phase 11).
 *
 * `events --detail full` additionally enriches each frame with a `snapshot`
 * of the item's current DB state (or null if unavailable) —
 * `EventWithSnapshotSchema` models that variant.
 */
import { z } from 'zod';

export const EventItemSchema = z.strictObject({
  type: z.enum(['note', 'task', 'folder', 'project', 'smart_folder']),
  id: z.string(),
  slug: z.string().optional(),
});

export const EventSchema = z.strictObject({
  id: z.string(),
  seq: z.number().optional(),
  type: z.string(),
  timestamp: z.string(),
  source: z.enum(['local', 'sync']),
  item: EventItemSchema,
  payload: z.record(z.string(), z.unknown()),
});

export const EventWithSnapshotSchema = EventSchema.extend({
  snapshot: z.record(z.string(), z.unknown()).nullable(),
});

/** @alias */
export const ActivityEntrySchema = EventSchema;
