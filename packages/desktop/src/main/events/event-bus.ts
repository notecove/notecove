/**
 * NoteCove EventBus
 *
 * Typed in-process event bus for the desktop main process. Supports:
 *   - Exact-match subscriptions: bus.on('task.created', handler)
 *   - Domain wildcard: bus.on('task.*', handler)
 *   - Global wildcard: bus.on('*', handler)
 *
 * Subscriber isolation: one subscriber throwing does NOT prevent other
 * subscribers from receiving the event.
 *
 * Usage:
 *   const bus = new EventBus();
 *   const unsub = bus.on('task.*', (event) => { ... });
 *   bus.emit({ id, type: 'task.created', ... });
 *   unsub(); // remove subscription
 */

import type { NotecoveEvent } from './event-types.js';

type EventHandler = (event: NotecoveEvent) => void;

interface Subscription {
  pattern: string;
  handler: EventHandler;
}

interface RingEntry {
  seq: number;
  event: NotecoveEvent;
}

export interface EventBusOptions {
  ringBufferCapacity?: number;
}

/**
 * Returns true if the given pattern matches the event type.
 *
 * Rules:
 *   '*'        → matches everything
 *   'task.*'   → matches 'task.created', 'task.modified', etc.
 *               but NOT 'smart_folder.item_matched'
 *   'task.created' → exact match only
 */
function matchesPattern(pattern: string, type: string): boolean {
  if (pattern === '*') return true;
  if (pattern.endsWith('.*')) {
    const domain = pattern.slice(0, -2); // 'task.*' → 'task'
    return type.startsWith(domain + '.');
  }
  return pattern === type;
}

export class EventBus {
  private subscriptions: Subscription[] = [];
  private ringBuffer: RingEntry[] = [];
  private ringBufferCapacity: number;
  private nextSeq = 1;

  constructor(opts: EventBusOptions = {}) {
    this.ringBufferCapacity = opts.ringBufferCapacity ?? 500;
  }

  /**
   * Subscribe to events matching the given pattern.
   * Returns an unsubscribe function.
   */
  on(pattern: string, handler: EventHandler): () => void {
    const sub: Subscription = { pattern, handler };
    this.subscriptions.push(sub);
    return () => {
      const idx = this.subscriptions.indexOf(sub);
      if (idx >= 0) this.subscriptions.splice(idx, 1);
    };
  }

  /**
   * Emit an event to all matching subscribers.
   * Assigns a monotonic `seq` number to each event before dispatch.
   * The stamped copy (with `seq`) is what subscribers receive and what is
   * stored in the ring buffer. The original event object is not mutated.
   * Errors thrown by individual subscribers are caught and logged;
   * remaining subscribers still receive the event.
   */
  emit(event: NotecoveEvent): void {
    const seq = this.nextSeq++;
    const stamped: NotecoveEvent = { ...event, seq };

    // Store in ring buffer, evicting oldest entry when at capacity
    this.ringBuffer.push({ seq, event: stamped });
    if (this.ringBuffer.length > this.ringBufferCapacity) {
      this.ringBuffer.shift();
    }

    // Snapshot subscriptions to avoid mutation-during-iteration issues
    const current = [...this.subscriptions];
    for (const sub of current) {
      if (matchesPattern(sub.pattern, stamped.type)) {
        try {
          sub.handler(stamped);
        } catch (err) {
          console.error('[EventBus] subscriber error for event type', stamped.type, ':', err);
        }
      }
    }
  }

  /**
   * Return all buffered events whose seq number is greater than `afterSeq`.
   * Used to replay missed events on SSE reconnect (Last-Event-ID header).
   */
  getEventsSince(afterSeq: number): NotecoveEvent[] {
    return this.ringBuffer.filter((entry) => entry.seq > afterSeq).map((entry) => entry.event);
  }
}
