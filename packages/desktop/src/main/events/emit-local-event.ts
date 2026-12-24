import { randomUUID } from 'node:crypto';
import type { EventBus } from './event-bus.js';
import type {
  NotecoveEventItem,
  NoteOpenedPayload,
  TaskOpenedPayload,
  NoteCreatedPayload,
  NoteModifiedPayload,
  TaskModifiedPayload,
} from './event-types.js';
import type { CRDTManager } from '../crdt/index.js';

/**
 * Emit a source=local event to SSE subscribers. Best-effort: never throws.
 * Pass `ctx.eventBus` directly — undefined is safe (no-op). The overloads below type the
 * payload for each event with a dedicated payload interface in event-types.ts; anything
 * else falls through to the generic `Record<string, unknown>` signature.
 */
export function emitLocalEvent(
  eventBus: EventBus | undefined,
  type: 'note.opened',
  item: NotecoveEventItem,
  payload: NoteOpenedPayload
): void;
export function emitLocalEvent(
  eventBus: EventBus | undefined,
  type: 'task.opened',
  item: NotecoveEventItem,
  payload: TaskOpenedPayload
): void;
export function emitLocalEvent(
  eventBus: EventBus | undefined,
  type: 'note.created',
  item: NotecoveEventItem,
  payload: NoteCreatedPayload
): void;
export function emitLocalEvent(
  eventBus: EventBus | undefined,
  type: 'note.modified',
  item: NotecoveEventItem,
  payload: NoteModifiedPayload
): void;
export function emitLocalEvent(
  eventBus: EventBus | undefined,
  type: 'task.modified',
  item: NotecoveEventItem,
  payload: TaskModifiedPayload
): void;
export function emitLocalEvent(
  eventBus: EventBus | undefined,
  type: string,
  item: NotecoveEventItem,
  payload?: Record<string, unknown>
): void;
export function emitLocalEvent(
  eventBus: EventBus | undefined,
  type: string,
  item: NotecoveEventItem,
  payload:
    | NoteOpenedPayload
    | TaskOpenedPayload
    | NoteCreatedPayload
    | NoteModifiedPayload
    | TaskModifiedPayload
    | Record<string, unknown> = {}
): void {
  if (!eventBus) return;
  try {
    eventBus.emit({
      id: randomUUID(),
      type,
      timestamp: new Date().toISOString(),
      source: 'local',
      item,
      payload: payload as Record<string, unknown>,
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
