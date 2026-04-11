import { randomUUID } from 'node:crypto';
import type { EventBus } from './event-bus.js';
import type { NotecoveEventItem } from './event-types.js';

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
