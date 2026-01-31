/**
 * Tests for the iOS bridge polling group wrapper methods.
 *
 * Since ios-bridge.ts is bundled as an IIFE (not importable), these tests
 * exercise the same JSON serialization patterns the bridge methods use,
 * verifying that PollingGroup works correctly through the JSON boundary.
 */

import {
  PollingGroup,
  type PollingGroupAddInput,
  type PollingItemType,
  type PollingGroupReason,
  type PollingGroupEntry,
} from '../storage/polling-group.js';

// Mirrors the iOS bridge settings
const IOS_POLLING_GROUP_SETTINGS = {
  pollRatePerMinute: 40,
  maxBurstPerSecond: 5,
};

/**
 * Helper: simulates what the bridge's pollingGroupAdd does —
 * parse JSON input, convert expectedSequences object to Map, call add().
 */
function bridgeAdd(pg: PollingGroup, inputJson: string): void {
  const parsed = JSON.parse(inputJson);
  const input: PollingGroupAddInput = {
    itemId: parsed.itemId,
    itemType: parsed.itemType as PollingItemType,
    sdId: parsed.sdId,
    expectedSequences: new Map(
      Object.entries(parsed.expectedSequences || {}).map(([k, v]) => [k, v as number])
    ),
    reason: parsed.reason as PollingGroupReason,
  };
  pg.add(input);
}

/**
 * Helper: simulates what the bridge's pollingGroupGetNextBatch does —
 * call getNextBatch, serialize entries to JSON with Object.fromEntries for Maps.
 */
function bridgeGetNextBatch(pg: PollingGroup, maxCount: number): string {
  const batch = pg.getNextBatch(maxCount);
  const serialized = batch.map((entry) => ({
    itemId: entry.itemId,
    itemType: entry.itemType,
    sdId: entry.sdId,
    expectedSequences: Object.fromEntries(entry.expectedSequences),
    caughtUpSequences: entry.caughtUpSequences ? Array.from(entry.caughtUpSequences) : [],
    addedAt: entry.addedAt,
    lastPolledAt: entry.lastPolledAt,
    reason: entry.reason,
    priority: entry.priority,
    hasBeenPolled: entry.hasBeenPolled,
  }));
  return JSON.stringify(serialized);
}

/**
 * Helper: simulates pollingGroupSetOpenItems bridge method.
 */
function bridgeSetOpenItems(
  pg: PollingGroup,
  sdId: string,
  itemType: string,
  itemIdsJson: string
): void {
  const itemIds: string[] = JSON.parse(itemIdsJson);
  pg.setOpenItems(sdId, itemType as PollingItemType, new Set(itemIds));
}

/**
 * Helper: simulates pollingGroupSetItemsInLists bridge method.
 */
function bridgeSetItemsInLists(
  pg: PollingGroup,
  sdId: string,
  itemType: string,
  itemIdsJson: string
): void {
  const itemIds: string[] = JSON.parse(itemIdsJson);
  pg.setItemsInLists(sdId, itemType as PollingItemType, new Set(itemIds));
}

/**
 * Helper: simulates pollingGroupRunFullRepoll bridge method.
 */
function bridgeRunFullRepoll(pg: PollingGroup, itemsJson: string): void {
  const items: Array<{ itemId: string; itemType: string; sdId: string }> = JSON.parse(itemsJson);
  for (const item of items) {
    pg.add({
      itemId: item.itemId,
      itemType: item.itemType as PollingItemType,
      sdId: item.sdId,
      expectedSequences: new Map(),
      reason: 'full-repoll',
    });
  }
}

describe('iOS Bridge Polling Group Methods', () => {
  let pg: PollingGroup;

  beforeEach(() => {
    pg = new PollingGroup(IOS_POLLING_GROUP_SETTINGS);
  });

  describe('pollingGroupAdd via JSON', () => {
    it('should add an entry from JSON input', () => {
      const inputJson = JSON.stringify({
        itemId: 'note-1',
        itemType: 'note',
        sdId: 'sd-1',
        expectedSequences: { 'instance-a': 5 },
        reason: 'fast-path-handoff',
      });

      bridgeAdd(pg, inputJson);

      const entry = pg.getEntry('note-1', 'note', 'sd-1');
      expect(entry).toBeDefined();
      expect(entry!.itemId).toBe('note-1');
      expect(entry!.itemType).toBe('note');
      expect(entry!.sdId).toBe('sd-1');
      expect(entry!.reason).toBe('fast-path-handoff');
      expect(entry!.expectedSequences.get('instance-a')).toBe(5);
    });

    it('should handle empty expectedSequences', () => {
      const inputJson = JSON.stringify({
        itemId: 'note-2',
        itemType: 'note',
        sdId: 'sd-1',
        expectedSequences: {},
        reason: 'full-repoll',
      });

      bridgeAdd(pg, inputJson);

      const entry = pg.getEntry('note-2', 'note', 'sd-1');
      expect(entry).toBeDefined();
      expect(entry!.expectedSequences.size).toBe(0);
    });

    it('should handle multiple expected sequences', () => {
      const inputJson = JSON.stringify({
        itemId: 'note-3',
        itemType: 'note',
        sdId: 'sd-1',
        expectedSequences: { 'instance-a': 5, 'instance-b': 3 },
        reason: 'fast-path-handoff',
      });

      bridgeAdd(pg, inputJson);

      const entry = pg.getEntry('note-3', 'note', 'sd-1');
      expect(entry!.expectedSequences.size).toBe(2);
      expect(entry!.expectedSequences.get('instance-a')).toBe(5);
      expect(entry!.expectedSequences.get('instance-b')).toBe(3);
    });

    it('should add task items', () => {
      const inputJson = JSON.stringify({
        itemId: 'task-1',
        itemType: 'task',
        sdId: 'sd-1',
        expectedSequences: { 'instance-a': 2 },
        reason: 'fast-path-handoff',
      });

      bridgeAdd(pg, inputJson);

      const entry = pg.getEntry('task-1', 'task', 'sd-1');
      expect(entry).toBeDefined();
      expect(entry!.itemType).toBe('task');
    });
  });

  describe('pollingGroupGetNextBatch serialization', () => {
    it('should return valid JSON array', () => {
      bridgeAdd(
        pg,
        JSON.stringify({
          itemId: 'note-1',
          itemType: 'note',
          sdId: 'sd-1',
          expectedSequences: { 'inst-a': 5 },
          reason: 'fast-path-handoff',
        })
      );

      const json = bridgeGetNextBatch(pg, 5);
      const parsed = JSON.parse(json);

      expect(Array.isArray(parsed)).toBe(true);
      expect(parsed.length).toBe(1);
      expect(parsed[0].itemId).toBe('note-1');
      expect(parsed[0].itemType).toBe('note');
      expect(parsed[0].sdId).toBe('sd-1');
      expect(parsed[0].reason).toBe('fast-path-handoff');
    });

    it('should serialize expectedSequences as plain object', () => {
      bridgeAdd(
        pg,
        JSON.stringify({
          itemId: 'note-1',
          itemType: 'note',
          sdId: 'sd-1',
          expectedSequences: { 'inst-a': 5, 'inst-b': 3 },
          reason: 'fast-path-handoff',
        })
      );

      const json = bridgeGetNextBatch(pg, 5);
      const parsed = JSON.parse(json);

      // expectedSequences should be a plain object (not Map)
      expect(parsed[0].expectedSequences).toEqual({ 'inst-a': 5, 'inst-b': 3 });
    });

    it('should return empty array when no entries', () => {
      const json = bridgeGetNextBatch(pg, 5);
      const parsed = JSON.parse(json);
      expect(parsed).toEqual([]);
    });

    it('should include all entry fields', () => {
      bridgeAdd(
        pg,
        JSON.stringify({
          itemId: 'note-1',
          itemType: 'note',
          sdId: 'sd-1',
          expectedSequences: {},
          reason: 'full-repoll',
        })
      );

      const json = bridgeGetNextBatch(pg, 5);
      const parsed = JSON.parse(json);
      const entry = parsed[0];

      expect(entry).toHaveProperty('itemId');
      expect(entry).toHaveProperty('itemType');
      expect(entry).toHaveProperty('sdId');
      expect(entry).toHaveProperty('expectedSequences');
      expect(entry).toHaveProperty('caughtUpSequences');
      expect(entry).toHaveProperty('addedAt');
      expect(entry).toHaveProperty('lastPolledAt');
      expect(entry).toHaveProperty('reason');
      expect(entry).toHaveProperty('priority');
      expect(entry).toHaveProperty('hasBeenPolled');
    });
  });

  describe('pollingGroupMarkPolled + checkExitCriteria flow', () => {
    it('should exit full-repoll entries after one poll', () => {
      bridgeAdd(
        pg,
        JSON.stringify({
          itemId: 'note-1',
          itemType: 'note',
          sdId: 'sd-1',
          expectedSequences: {},
          reason: 'full-repoll',
        })
      );

      // Get batch (marks as polled internally via getNextBatch)
      bridgeGetNextBatch(pg, 5);

      // Mark as polled
      pg.markPolled('note-1', 'note', 'sd-1', false);

      // Check exit criteria — full-repoll exits after first poll
      const shouldExit = pg.checkExitCriteria('note-1', 'note', 'sd-1');
      expect(shouldExit).toBe(true);
    });

    it('should not exit fast-path-handoff until sequences caught up', () => {
      bridgeAdd(
        pg,
        JSON.stringify({
          itemId: 'note-1',
          itemType: 'note',
          sdId: 'sd-1',
          expectedSequences: { 'inst-a': 5 },
          reason: 'fast-path-handoff',
        })
      );

      bridgeGetNextBatch(pg, 5);
      pg.markPolled('note-1', 'note', 'sd-1', false);

      // Not caught up yet
      const shouldExit = pg.checkExitCriteria('note-1', 'note', 'sd-1');
      expect(shouldExit).toBe(false);

      // Mark sequence as caught up
      pg.markSequenceCaughtUp('note-1', 'note', 'sd-1', 'inst-a');

      const shouldExitNow = pg.checkExitCriteria('note-1', 'note', 'sd-1');
      expect(shouldExitNow).toBe(true);
    });
  });

  describe('pollingGroupSetOpenItems priority upgrade', () => {
    it('should upgrade priority when item becomes open', () => {
      bridgeAdd(
        pg,
        JSON.stringify({
          itemId: 'note-1',
          itemType: 'note',
          sdId: 'sd-1',
          expectedSequences: { 'inst-a': 5 },
          reason: 'fast-path-handoff',
        })
      );

      // Initially normal priority (fast-path-handoff)
      let entry = pg.getEntry('note-1', 'note', 'sd-1');
      expect(entry!.priority).toBe('normal');

      // Set as open item via JSON bridge pattern
      bridgeSetOpenItems(pg, 'sd-1', 'note', JSON.stringify(['note-1']));

      // Should now be high priority
      entry = pg.getEntry('note-1', 'note', 'sd-1');
      expect(entry!.priority).toBe('high');
    });

    it('should downgrade priority when item is no longer open', () => {
      bridgeAdd(
        pg,
        JSON.stringify({
          itemId: 'note-1',
          itemType: 'note',
          sdId: 'sd-1',
          expectedSequences: { 'inst-a': 5 },
          reason: 'fast-path-handoff',
        })
      );

      bridgeSetOpenItems(pg, 'sd-1', 'note', JSON.stringify(['note-1']));
      expect(pg.getEntry('note-1', 'note', 'sd-1')!.priority).toBe('high');

      // Clear open items
      bridgeSetOpenItems(pg, 'sd-1', 'note', JSON.stringify([]));
      expect(pg.getEntry('note-1', 'note', 'sd-1')!.priority).toBe('normal');
    });
  });

  describe('pollingGroupSetItemsInLists priority upgrade', () => {
    it('should upgrade priority when item is in list', () => {
      bridgeAdd(
        pg,
        JSON.stringify({
          itemId: 'note-1',
          itemType: 'note',
          sdId: 'sd-1',
          expectedSequences: {},
          reason: 'fast-path-handoff',
        })
      );

      bridgeSetItemsInLists(pg, 'sd-1', 'note', JSON.stringify(['note-1', 'note-2']));

      const entry = pg.getEntry('note-1', 'note', 'sd-1');
      expect(entry!.priority).toBe('high');
    });
  });

  describe('pollingGroupClear', () => {
    it('should remove all entries', () => {
      bridgeAdd(
        pg,
        JSON.stringify({
          itemId: 'note-1',
          itemType: 'note',
          sdId: 'sd-1',
          expectedSequences: {},
          reason: 'fast-path-handoff',
        })
      );
      bridgeAdd(
        pg,
        JSON.stringify({
          itemId: 'note-2',
          itemType: 'note',
          sdId: 'sd-1',
          expectedSequences: {},
          reason: 'fast-path-handoff',
        })
      );

      pg.clear();

      expect(pg.getEntry('note-1', 'note', 'sd-1')).toBeUndefined();
      expect(pg.getEntry('note-2', 'note', 'sd-1')).toBeUndefined();
    });
  });

  describe('pollingGroupRunFullRepoll', () => {
    it('should add all items with full-repoll reason', () => {
      const itemsJson = JSON.stringify([
        { itemId: 'note-1', itemType: 'note', sdId: 'sd-1' },
        { itemId: 'note-2', itemType: 'note', sdId: 'sd-1' },
        { itemId: 'task-1', itemType: 'task', sdId: 'sd-1' },
      ]);

      bridgeRunFullRepoll(pg, itemsJson);

      const note1 = pg.getEntry('note-1', 'note', 'sd-1');
      expect(note1).toBeDefined();
      expect(note1!.reason).toBe('full-repoll');

      const note2 = pg.getEntry('note-2', 'note', 'sd-1');
      expect(note2).toBeDefined();

      const task1 = pg.getEntry('task-1', 'task', 'sd-1');
      expect(task1).toBeDefined();
      expect(task1!.reason).toBe('full-repoll');
    });

    it('should not override existing entries with higher priority reason', () => {
      // Add with fast-path-handoff first
      bridgeAdd(
        pg,
        JSON.stringify({
          itemId: 'note-1',
          itemType: 'note',
          sdId: 'sd-1',
          expectedSequences: { 'inst-a': 5 },
          reason: 'fast-path-handoff',
        })
      );

      // Full repoll should not downgrade the reason
      bridgeRunFullRepoll(
        pg,
        JSON.stringify([{ itemId: 'note-1', itemType: 'note', sdId: 'sd-1' }])
      );

      const entry = pg.getEntry('note-1', 'note', 'sd-1');
      // fast-path-handoff and full-repoll are both normal priority,
      // but the existing entry should preserve its expectedSequences
      expect(entry!.expectedSequences.get('inst-a')).toBe(5);
    });
  });

  describe('pollingGroupGetStatus', () => {
    it('should return valid serializable status', () => {
      bridgeAdd(
        pg,
        JSON.stringify({
          itemId: 'note-1',
          itemType: 'note',
          sdId: 'sd-1',
          expectedSequences: {},
          reason: 'fast-path-handoff',
        })
      );

      const status = pg.getStatus();
      const json = JSON.stringify(status);
      const parsed = JSON.parse(json);

      expect(parsed.totalEntries).toBe(1);
      expect(typeof parsed.currentRatePerMinute).toBe('number');
      expect(Array.isArray(parsed.entries)).toBe(true);
    });
  });

  describe('pollingGroupRemove', () => {
    it('should remove an entry', () => {
      bridgeAdd(
        pg,
        JSON.stringify({
          itemId: 'note-1',
          itemType: 'note',
          sdId: 'sd-1',
          expectedSequences: {},
          reason: 'fast-path-handoff',
        })
      );

      expect(pg.getEntry('note-1', 'note', 'sd-1')).toBeDefined();

      pg.remove('note-1', 'note', 'sd-1');

      expect(pg.getEntry('note-1', 'note', 'sd-1')).toBeUndefined();
    });
  });
});
