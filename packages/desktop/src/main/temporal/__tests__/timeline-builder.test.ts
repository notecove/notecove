import { TimelineBuilder } from '../timeline-builder';
import type { NotecoveEvent } from '../../events/event-types';

const NOW = 1_745_000_000_000; // fixed reference point

function makeEvent(
  itemId: string,
  type: string,
  ageMs: number,
  itemType: 'note' | 'task' = 'note'
): NotecoveEvent {
  return {
    id: `evt-${itemId}-${type}-${ageMs}`,
    type,
    timestamp: new Date(NOW - ageMs).toISOString(),
    source: 'local',
    item: { type: itemType, id: itemId },
    payload: {},
  };
}

const H1 = 60 * 60 * 1000; // 1 hour in ms
const DAY = 24 * H1;

describe('TimelineBuilder', () => {
  describe('computeScores', () => {
    it('returns empty array for no events', () => {
      const scores = TimelineBuilder.computeScores([], NOW);
      expect(scores).toEqual([]);
    });

    it('assigns weight 3 to note.modified events', () => {
      const events = [makeEvent('note-1', 'note.modified', H1)]; // 1h ago → bucket ×3
      const [score] = TimelineBuilder.computeScores(events, NOW);
      expect(score?.itemId).toBe('note-1');
      expect(score?.score).toBe(3 * 3); // weight=3 × bucket=3
    });

    it('assigns weight 3 to task.modified events', () => {
      const events = [makeEvent('task-1', 'task.modified', H1, 'task')];
      const [score] = TimelineBuilder.computeScores(events, NOW);
      expect(score?.score).toBe(9);
    });

    it('assigns weight 2 to task.state_changed events', () => {
      const events = [makeEvent('task-1', 'task.state_changed', H1, 'task')];
      const [score] = TimelineBuilder.computeScores(events, NOW);
      expect(score?.score).toBe(2 * 3); // weight=2 × bucket=3
    });

    it('assigns weight 2 to note.created events', () => {
      const events = [makeEvent('note-1', 'note.created', H1)];
      const [score] = TimelineBuilder.computeScores(events, NOW);
      expect(score?.score).toBe(6);
    });

    it('assigns weight 2 to task.created events', () => {
      const events = [makeEvent('task-1', 'task.created', H1, 'task')];
      const [score] = TimelineBuilder.computeScores(events, NOW);
      expect(score?.score).toBe(6);
    });

    it('assigns weight 1 to note.opened events', () => {
      const events = [makeEvent('note-1', 'note.opened', H1)];
      const [score] = TimelineBuilder.computeScores(events, NOW);
      expect(score?.score).toBe(1 * 3); // weight=1 × bucket=3
    });

    it('assigns weight 1 to task.opened events', () => {
      const events = [makeEvent('task-1', 'task.opened', H1, 'task')];
      const [score] = TimelineBuilder.computeScores(events, NOW);
      expect(score?.score).toBe(3);
    });

    it('assigns weight 0 to unknown event types (excluded from score)', () => {
      const events = [makeEvent('note-1', 'folder.created', H1)];
      const scores = TimelineBuilder.computeScores(events, NOW);
      expect(scores).toEqual([]);
    });

    describe('time bucket multipliers', () => {
      it('applies ×3 multiplier for events within 24h', () => {
        const events = [makeEvent('note-1', 'note.modified', 23 * H1)]; // 23h ago
        const [score] = TimelineBuilder.computeScores(events, NOW);
        expect(score?.score).toBe(3 * 3);
      });

      it('applies ×2 multiplier for events between 24h and 7 days', () => {
        const events = [makeEvent('note-1', 'note.modified', 2 * DAY)]; // 2 days ago
        const [score] = TimelineBuilder.computeScores(events, NOW);
        expect(score?.score).toBe(3 * 2);
      });

      it('applies ×1 multiplier for events between 7 and 30 days', () => {
        const events = [makeEvent('note-1', 'note.modified', 15 * DAY)]; // 15 days ago
        const [score] = TimelineBuilder.computeScores(events, NOW);
        expect(score?.score).toBe(3 * 1);
      });

      it('boundary: exactly 24h ago uses ×2 bucket (not ×3)', () => {
        const events = [makeEvent('note-1', 'note.modified', 24 * H1)];
        const [score] = TimelineBuilder.computeScores(events, NOW);
        expect(score?.score).toBe(3 * 2);
      });

      it('boundary: exactly 7 days ago uses ×1 bucket', () => {
        const events = [makeEvent('note-1', 'note.modified', 7 * DAY)];
        const [score] = TimelineBuilder.computeScores(events, NOW);
        expect(score?.score).toBe(3 * 1);
      });
    });

    it('aggregates multiple events for the same item', () => {
      const events = [
        makeEvent('note-1', 'note.modified', H1), // weight=3 × bucket=3 = 9
        makeEvent('note-1', 'note.opened', H1), // weight=1 × bucket=3 = 3
        makeEvent('note-1', 'note.modified', 2 * DAY), // weight=3 × bucket=2 = 6
      ];
      const [score] = TimelineBuilder.computeScores(events, NOW);
      expect(score?.score).toBe(9 + 3 + 6);
    });

    it('handles multiple distinct items', () => {
      const events = [
        makeEvent('note-a', 'note.modified', H1),
        makeEvent('note-b', 'note.modified', 2 * DAY),
      ];
      const scores = TimelineBuilder.computeScores(events, NOW);
      expect(scores).toHaveLength(2);
      const ids = scores.map((s) => s.itemId);
      expect(ids).toContain('note-a');
      expect(ids).toContain('note-b');
    });

    it('sorts results descending by score', () => {
      const events = [
        makeEvent('note-low', 'note.modified', 15 * DAY), // score=3
        makeEvent('note-high', 'note.modified', H1), // score=9
        makeEvent('note-mid', 'note.modified', 2 * DAY), // score=6
      ];
      const scores = TimelineBuilder.computeScores(events, NOW);
      expect(scores[0]?.itemId).toBe('note-high');
      expect(scores[1]?.itemId).toBe('note-mid');
      expect(scores[2]?.itemId).toBe('note-low');
    });

    it('tracks editCount separately from openCount', () => {
      const events = [
        makeEvent('note-1', 'note.modified', H1),
        makeEvent('note-1', 'note.modified', 2 * H1),
        makeEvent('note-1', 'note.opened', 3 * H1),
      ];
      const [score] = TimelineBuilder.computeScores(events, NOW);
      expect(score?.editCount).toBe(2);
      expect(score?.openCount).toBe(1);
    });

    it('preserves itemType from events', () => {
      const events = [
        makeEvent('note-1', 'note.modified', H1, 'note'),
        makeEvent('task-1', 'task.modified', H1, 'task'),
      ];
      const scores = TimelineBuilder.computeScores(events, NOW);
      const note = scores.find((s) => s.itemId === 'note-1');
      const task = scores.find((s) => s.itemId === 'task-1');
      expect(note?.itemType).toBe('note');
      expect(task?.itemType).toBe('task');
    });

    it('records lastActivity as most recent event timestamp_ms', () => {
      const events = [
        makeEvent('note-1', 'note.modified', 5 * H1), // older
        makeEvent('note-1', 'note.modified', H1), // newer
      ];
      const [score] = TimelineBuilder.computeScores(events, NOW);
      expect(score?.lastActivity).toBe(NOW - H1);
    });
  });
});
