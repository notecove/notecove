import type { NotecoveEvent } from '../events/event-types.js';

export interface MomentumScore {
  itemId: string;
  itemType: 'note' | 'task';
  score: number;
  editCount: number;
  openCount: number;
  lastActivity: number;
}

const H24 = 24 * 60 * 60 * 1000;
const D7 = 7 * 24 * 60 * 60 * 1000;

function eventWeight(type: string): number {
  if (type === 'note.modified' || type === 'task.modified') return 3;
  if (type === 'task.state_changed' || type === 'note.created' || type === 'task.created') return 2;
  if (type === 'note.opened' || type === 'task.opened') return 1;
  return 0;
}

function timeBucket(ageMs: number): number {
  if (ageMs < H24) return 3;
  if (ageMs < D7) return 2;
  return 1;
}

function isEditEvent(type: string): boolean {
  return type === 'note.modified' || type === 'task.modified';
}

function isOpenEvent(type: string): boolean {
  return type === 'note.opened' || type === 'task.opened';
}

export class TimelineBuilder {
  static computeScores(events: NotecoveEvent[], now: number): MomentumScore[] {
    const acc = new Map<
      string,
      {
        itemType: 'note' | 'task';
        score: number;
        editCount: number;
        openCount: number;
        lastActivity: number;
      }
    >();

    for (const event of events) {
      const weight = eventWeight(event.type);
      if (weight === 0) continue;

      const timestampMs = Date.parse(event.timestamp);
      const ageMs = now - timestampMs;
      const bucket = timeBucket(ageMs);
      const contribution = weight * bucket;

      const itemId = event.item.id;
      const itemType = event.item.type as 'note' | 'task';
      const existing = acc.get(itemId);

      if (existing) {
        existing.score += contribution;
        if (isEditEvent(event.type)) existing.editCount++;
        if (isOpenEvent(event.type)) existing.openCount++;
        if (timestampMs > existing.lastActivity) existing.lastActivity = timestampMs;
      } else {
        acc.set(itemId, {
          itemType,
          score: contribution,
          editCount: isEditEvent(event.type) ? 1 : 0,
          openCount: isOpenEvent(event.type) ? 1 : 0,
          lastActivity: timestampMs,
        });
      }
    }

    return Array.from(acc.entries())
      .map(([itemId, data]) => ({ itemId, ...data }))
      .sort((a, b) => b.score - a.score);
  }
}
