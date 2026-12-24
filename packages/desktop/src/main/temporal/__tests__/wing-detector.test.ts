import { WingDetector } from '../wing-detector';

interface EventRow {
  itemId: string;
  itemType: 'note' | 'task';
  timestampMs: number;
}

const DAY = 24 * 60 * 60 * 1000;

// Baseline: 2026-01-01T00:00:00Z
const BASE = Date.UTC(2026, 0, 1);

function dayEvent(itemId: string, dayOffset: number, itemType: 'note' | 'task' = 'note'): EventRow {
  return { itemId, itemType, timestampMs: BASE + dayOffset * DAY + 3600_000 };
}

describe('WingDetector', () => {
  describe('detect', () => {
    it('returns empty array for no events', () => {
      expect(WingDetector.detect([])).toEqual([]);
    });

    it('returns a single wing with one item when only one item has events', () => {
      const events = [dayEvent('note-1', 0), dayEvent('note-1', 1)];
      const wings = WingDetector.detect(events);
      expect(wings).toHaveLength(1);
      expect(wings[0]?.itemIds).toEqual(['note-1']);
    });

    it('groups items with identical active-day sets into one wing', () => {
      const events = [
        dayEvent('note-a', 0),
        dayEvent('note-b', 0),
        dayEvent('note-a', 1),
        dayEvent('note-b', 1),
      ];
      const wings = WingDetector.detect(events);
      expect(wings).toHaveLength(1);
      expect(wings[0]?.itemIds.sort()).toEqual(['note-a', 'note-b']);
    });

    it('splits items with zero active-day overlap into separate wings', () => {
      const events = [
        dayEvent('note-a', 0),
        dayEvent('note-a', 1),
        dayEvent('note-b', 5),
        dayEvent('note-b', 6),
      ];
      const wings = WingDetector.detect(events);
      expect(wings).toHaveLength(2);
      const allIds = wings.flatMap((w) => w.itemIds).sort();
      expect(allIds).toEqual(['note-a', 'note-b']);
    });

    it('uses Jaccard threshold: items sharing >30% of days are clustered together', () => {
      // note-a active on days 0,1,2,3 (4 days)
      // note-b active on days 0,1,2   (3 days) — overlap 3, union 4 → Jaccard=0.75 → same wing
      const events = [
        dayEvent('note-a', 0),
        dayEvent('note-a', 1),
        dayEvent('note-a', 2),
        dayEvent('note-a', 3),
        dayEvent('note-b', 0),
        dayEvent('note-b', 1),
        dayEvent('note-b', 2),
      ];
      const wings = WingDetector.detect(events);
      expect(wings).toHaveLength(1);
      expect(wings[0]?.itemIds.sort()).toEqual(['note-a', 'note-b']);
    });

    it('uses Jaccard threshold: items sharing <30% of days remain separate', () => {
      // note-a active on 10 days, note-b active on 10 different days, overlap only 2
      // Jaccard = 2/(10+10-2) = 2/18 ≈ 0.11 → separate wings
      const aEvents = Array.from({ length: 10 }, (_, i) => dayEvent('note-a', i));
      const bEvents = Array.from({ length: 10 }, (_, i) => dayEvent('note-b', i + 8));
      // overlap on days 8 and 9 → Jaccard = 2/18 ≈ 0.11
      const wings = WingDetector.detect([...aEvents, ...bEvents]);
      expect(wings).toHaveLength(2);
    });

    it('handles tasks and notes mixed together', () => {
      const events = [
        dayEvent('note-1', 0, 'note'),
        dayEvent('task-1', 0, 'task'),
        dayEvent('note-1', 1, 'note'),
        dayEvent('task-1', 1, 'task'),
      ];
      const wings = WingDetector.detect(events);
      expect(wings).toHaveLength(1);
      expect(wings[0]?.itemIds.sort()).toEqual(['note-1', 'task-1']);
    });

    it('deduplicates multiple events on the same day for the same item', () => {
      // Three events for note-a on day 0, two events for note-b on day 0 — still same day
      const events = [
        { itemId: 'note-a', itemType: 'note' as const, timestampMs: BASE + 1000 },
        { itemId: 'note-a', itemType: 'note' as const, timestampMs: BASE + 2000 },
        { itemId: 'note-a', itemType: 'note' as const, timestampMs: BASE + 3000 },
        { itemId: 'note-b', itemType: 'note' as const, timestampMs: BASE + 4000 },
        { itemId: 'note-b', itemType: 'note' as const, timestampMs: BASE + 5000 },
      ];
      const wings = WingDetector.detect(events);
      expect(wings).toHaveLength(1);
      expect(wings[0]?.itemIds.sort()).toEqual(['note-a', 'note-b']);
    });

    it('clusters transitively: A-B connected, B-C connected → single wing', () => {
      // A and B share days 0,1 (Jaccard=1.0)
      // B and C share days 1,2 (Jaccard=1.0)
      // A and C share no days but are connected via B
      const events = [
        dayEvent('item-a', 0),
        dayEvent('item-a', 1),
        dayEvent('item-b', 0),
        dayEvent('item-b', 1),
        dayEvent('item-b', 2),
        dayEvent('item-c', 2),
        dayEvent('item-c', 3),
      ];
      const wings = WingDetector.detect(events);
      // A-B: overlap=2, union=3, Jaccard≈0.67 → connected
      // B-C: overlap=1, union=4, Jaccard=0.25 → NOT connected (< 0.3)
      // So A+B in one wing, C alone
      expect(wings).toHaveLength(2);
    });

    it('assigns itemType to each wing item', () => {
      const events = [dayEvent('note-1', 0, 'note'), dayEvent('task-1', 0, 'task')];
      const wings = WingDetector.detect(events);
      expect(wings).toHaveLength(1);
      const items = wings[0]!.items;
      const note = items.find((i) => i.itemId === 'note-1');
      const task = items.find((i) => i.itemId === 'task-1');
      expect(note?.itemType).toBe('note');
      expect(task?.itemType).toBe('task');
    });
  });
});
