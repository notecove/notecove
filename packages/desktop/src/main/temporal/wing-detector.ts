export interface WingItem {
  itemId: string;
  itemType: 'note' | 'task';
}

export interface Wing {
  itemIds: string[];
  items: WingItem[];
}

interface EventRow {
  itemId: string;
  itemType: 'note' | 'task';
  timestampMs: number;
}

const JACCARD_THRESHOLD = 0.3;

function toDateKey(timestampMs: number): string {
  return new Date(timestampMs).toISOString().slice(0, 10); // YYYY-MM-DD
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  let intersection = 0;
  for (const d of a) if (b.has(d)) intersection++;
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export class WingDetector {
  static detect(events: EventRow[]): Wing[] {
    if (events.length === 0) return [];

    // Build per-item active-day sets and preserve itemType
    const activeDays = new Map<string, Set<string>>();
    const itemTypes = new Map<string, 'note' | 'task'>();

    for (const ev of events) {
      let days = activeDays.get(ev.itemId);
      if (!days) {
        days = new Set();
        activeDays.set(ev.itemId, days);
        itemTypes.set(ev.itemId, ev.itemType);
      }
      days.add(toDateKey(ev.timestampMs));
    }

    const ids = Array.from(activeDays.keys());

    // Build adjacency list via pairwise Jaccard
    const adj = new Map<string, Set<string>>();
    for (const id of ids) adj.set(id, new Set());

    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const a = ids[i]!;
        const b = ids[j]!;
        if (jaccard(activeDays.get(a)!, activeDays.get(b)!) >= JACCARD_THRESHOLD) {
          adj.get(a)!.add(b);
          adj.get(b)!.add(a);
        }
      }
    }

    // Find connected components via BFS
    const visited = new Set<string>();
    const wings: Wing[] = [];

    for (const start of ids) {
      if (visited.has(start)) continue;
      const component: string[] = [];
      const queue = [start];
      visited.add(start);

      while (queue.length > 0) {
        const current = queue.shift()!;
        component.push(current);
        for (const neighbor of adj.get(current)!) {
          if (!visited.has(neighbor)) {
            visited.add(neighbor);
            queue.push(neighbor);
          }
        }
      }

      const items: WingItem[] = component.map((id) => ({
        itemId: id,
        itemType: itemTypes.get(id)!,
      }));

      wings.push({ itemIds: component, items });
    }

    return wings;
  }
}
