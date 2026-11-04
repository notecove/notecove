import { randomUUID } from 'node:crypto';
import type { EventBus } from './event-bus.js';
import type { NotecoveEventItem } from './event-types.js';
import type { CRDTManager } from '../crdt/index.js';

/**
 * Emit a source=local event to SSE subscribers. Best-effort: never throws.
 * Pass `ctx.eventBus` directly — undefined is safe (no-op).
 */
export function emitLocalEvent(
  eventBus: EventBus | undefined,
  type: string,
  item: NotecoveEventItem,
  payload: Record<string, unknown> = {}
): void {
  if (!eventBus) return;
  try {
    eventBus.emit({
      id: randomUUID(),
      type,
      timestamp: new Date().toISOString(),
      source: 'local',
      item,
      payload,
    });
  } catch {
    // best-effort: event emission must never crash a mutation
  }
}

/**
 * Attach a note/task's current vector clock to an event payload. `getVectorClock` is a
 * required method on `CRDTManager`, so it's called directly here, not via `?.` — every call
 * site should go through this helper rather than re-deriving the field name and call style.
 */
export function withVectorClock<T extends Record<string, unknown>>(
  crdtManager: CRDTManager,
  id: string,
  payload: T
): T & { vectorClock: ReturnType<CRDTManager['getVectorClock']> } {
  return { ...payload, vectorClock: crdtManager.getVectorClock(id) };
}
