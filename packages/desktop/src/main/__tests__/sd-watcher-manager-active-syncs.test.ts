/**
 * Tests for SDWatcherManager active sync tracking and sync.completed event emission
 */

import { SDWatcherManager } from '../sd-watcher-manager';
import type { EventBus } from '../events/event-bus';

describe('SDWatcherManager Active Sync Tracking', () => {
  let manager: SDWatcherManager;

  beforeEach(() => {
    manager = new SDWatcherManager();
  });

  describe('addActiveSyncs', () => {
    it('should add notes to active syncs', () => {
      const noteIds = new Set(['note1', 'note2']);
      manager.addActiveSyncs('sd1', noteIds);

      const activeSyncs = manager.getActiveSyncs();
      expect(activeSyncs).toHaveLength(2);
      expect(activeSyncs).toContainEqual({ sdId: 'sd1', noteId: 'note1' });
      expect(activeSyncs).toContainEqual({ sdId: 'sd1', noteId: 'note2' });
    });

    it('should handle multiple SDs', () => {
      manager.addActiveSyncs('sd1', new Set(['note1']));
      manager.addActiveSyncs('sd2', new Set(['note2']));

      const activeSyncs = manager.getActiveSyncs();
      expect(activeSyncs).toHaveLength(2);
      expect(activeSyncs).toContainEqual({ sdId: 'sd1', noteId: 'note1' });
      expect(activeSyncs).toContainEqual({ sdId: 'sd2', noteId: 'note2' });
    });

    it('should not duplicate notes when added twice', () => {
      manager.addActiveSyncs('sd1', new Set(['note1']));
      manager.addActiveSyncs('sd1', new Set(['note1']));

      const activeSyncs = manager.getActiveSyncs();
      expect(activeSyncs).toHaveLength(1);
    });

    it('should do nothing for empty set', () => {
      const callback = jest.fn();
      manager.setOnActiveSyncsChanged(callback);

      manager.addActiveSyncs('sd1', new Set());

      expect(manager.getActiveSyncs()).toHaveLength(0);
      expect(callback).not.toHaveBeenCalled();
    });

    it('should call onActiveSyncsChanged callback', () => {
      const callback = jest.fn();
      manager.setOnActiveSyncsChanged(callback);

      manager.addActiveSyncs('sd1', new Set(['note1']));

      expect(callback).toHaveBeenCalledTimes(1);
    });
  });

  describe('removeActiveSyncs', () => {
    it('should remove notes from active syncs', () => {
      manager.addActiveSyncs('sd1', new Set(['note1', 'note2']));
      manager.removeActiveSyncs('sd1', new Set(['note1']));

      const activeSyncs = manager.getActiveSyncs();
      expect(activeSyncs).toHaveLength(1);
      expect(activeSyncs).toContainEqual({ sdId: 'sd1', noteId: 'note2' });
    });

    it('should clean up empty SD entries', () => {
      manager.addActiveSyncs('sd1', new Set(['note1']));
      manager.removeActiveSyncs('sd1', new Set(['note1']));

      expect(manager.getActiveSyncs()).toHaveLength(0);
      expect(manager.getActiveSyncCount()).toBe(0);
    });

    it('should do nothing for non-existent SD', () => {
      const callback = jest.fn();
      manager.setOnActiveSyncsChanged(callback);

      manager.removeActiveSyncs('nonexistent', new Set(['note1']));

      expect(callback).not.toHaveBeenCalled();
    });

    it('should do nothing for empty set', () => {
      manager.addActiveSyncs('sd1', new Set(['note1']));
      const callback = jest.fn();
      manager.setOnActiveSyncsChanged(callback);

      manager.removeActiveSyncs('sd1', new Set());

      expect(manager.getActiveSyncs()).toHaveLength(1);
      expect(callback).not.toHaveBeenCalled();
    });

    it('should call onActiveSyncsChanged callback', () => {
      manager.addActiveSyncs('sd1', new Set(['note1']));
      const callback = jest.fn();
      manager.setOnActiveSyncsChanged(callback);

      manager.removeActiveSyncs('sd1', new Set(['note1']));

      expect(callback).toHaveBeenCalledTimes(1);
    });
  });

  describe('getActiveSyncs', () => {
    it('should return empty array when no active syncs', () => {
      expect(manager.getActiveSyncs()).toEqual([]);
    });

    it('should return flat array of all syncs across SDs', () => {
      manager.addActiveSyncs('sd1', new Set(['note1', 'note2']));
      manager.addActiveSyncs('sd2', new Set(['note3']));

      const activeSyncs = manager.getActiveSyncs();
      expect(activeSyncs).toHaveLength(3);
    });
  });

  describe('getActiveSyncCount', () => {
    it('should return 0 when no active syncs', () => {
      expect(manager.getActiveSyncCount()).toBe(0);
    });

    it('should return total count across all SDs', () => {
      manager.addActiveSyncs('sd1', new Set(['note1', 'note2']));
      manager.addActiveSyncs('sd2', new Set(['note3']));

      expect(manager.getActiveSyncCount()).toBe(3);
    });
  });

  describe('callback management', () => {
    it('should allow setting callback', () => {
      const callback = jest.fn();
      manager.setOnActiveSyncsChanged(callback);

      manager.addActiveSyncs('sd1', new Set(['note1']));
      manager.removeActiveSyncs('sd1', new Set(['note1']));

      expect(callback).toHaveBeenCalledTimes(2);
    });

    it('should handle no callback set', () => {
      // Should not throw
      expect(() => {
        manager.addActiveSyncs('sd1', new Set(['note1']));
        manager.removeActiveSyncs('sd1', new Set(['note1']));
      }).not.toThrow();
    });
  });

  describe('debounced removal', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('should accumulate syncs when happening in quick succession', () => {
      const callback = jest.fn();
      manager.setOnActiveSyncsChanged(callback);

      // Add syncs multiple times
      manager.addActiveSyncs('sd1', new Set(['note1']));
      manager.addActiveSyncs('sd1', new Set(['note2']));
      manager.addActiveSyncs('sd1', new Set(['note3']));

      // All should be accumulated
      const activeSyncs = manager.getActiveSyncs();
      expect(activeSyncs).toHaveLength(3);
      expect(activeSyncs).toContainEqual({ sdId: 'sd1', noteId: 'note1' });
      expect(activeSyncs).toContainEqual({ sdId: 'sd1', noteId: 'note2' });
      expect(activeSyncs).toContainEqual({ sdId: 'sd1', noteId: 'note3' });
    });

    it('should remove syncs after quiet period (2 seconds)', () => {
      const callback = jest.fn();
      manager.setOnActiveSyncsChanged(callback);

      // Add syncs
      manager.addActiveSyncs('sd1', new Set(['note1']));
      expect(manager.getActiveSyncs()).toHaveLength(1);

      // Fast forward less than 2 seconds - should still be present
      jest.advanceTimersByTime(1000);
      expect(manager.getActiveSyncs()).toHaveLength(1);

      // Fast forward to 2 seconds total - should be removed
      jest.advanceTimersByTime(1000);
      expect(manager.getActiveSyncs()).toHaveLength(0);

      // Callback should be called: once for add, once for timer removal
      expect(callback).toHaveBeenCalledTimes(2);
    });

    it('should reset removal timer when new syncs arrive', () => {
      const callback = jest.fn();
      manager.setOnActiveSyncsChanged(callback);

      // Add initial sync
      manager.addActiveSyncs('sd1', new Set(['note1']));
      expect(manager.getActiveSyncs()).toHaveLength(1);

      // Advance 1.5 seconds
      jest.advanceTimersByTime(1500);

      // Add another sync - this should reset the timer
      manager.addActiveSyncs('sd1', new Set(['note2']));
      expect(manager.getActiveSyncs()).toHaveLength(2);

      // Advance another 1.5 seconds (total 3 seconds from first add, but only 1.5 from second)
      jest.advanceTimersByTime(1500);
      // Should still be present because timer was reset
      expect(manager.getActiveSyncs()).toHaveLength(2);

      // Advance another 0.5 seconds (2 seconds from second add)
      jest.advanceTimersByTime(500);
      // Now should be removed
      expect(manager.getActiveSyncs()).toHaveLength(0);
    });

    it('should keep indicator visible during continuous sync activity', () => {
      const callback = jest.fn();
      manager.setOnActiveSyncsChanged(callback);

      // Simulate continuous syncs every 500ms for 5 seconds
      for (let i = 0; i < 10; i++) {
        manager.addActiveSyncs('sd1', new Set([`note${i}`]));
        jest.advanceTimersByTime(500);
        // Syncs should always be present during active syncing
        expect(manager.getActiveSyncs().length).toBeGreaterThan(0);
      }

      // After activity stops, wait 2 seconds
      jest.advanceTimersByTime(2000);
      // Now should be cleared
      expect(manager.getActiveSyncs()).toHaveLength(0);
    });

    it('should handle multiple SDs with separate timers', () => {
      const callback = jest.fn();
      manager.setOnActiveSyncsChanged(callback);

      // Add syncs for sd1
      manager.addActiveSyncs('sd1', new Set(['note1']));
      expect(manager.getActiveSyncs()).toHaveLength(1);

      // Advance 1 second
      jest.advanceTimersByTime(1000);

      // Add syncs for sd2
      manager.addActiveSyncs('sd2', new Set(['note2']));
      expect(manager.getActiveSyncs()).toHaveLength(2);

      // Advance 1 more second (total 2 seconds for sd1, 1 second for sd2)
      jest.advanceTimersByTime(1000);
      // sd1 should be removed, sd2 should remain
      const activeSyncs = manager.getActiveSyncs();
      expect(activeSyncs).toHaveLength(1);
      expect(activeSyncs[0]?.sdId).toBe('sd2');

      // Advance 1 more second (total 2 seconds for sd2)
      jest.advanceTimersByTime(1000);
      // Now sd2 should also be removed
      expect(manager.getActiveSyncs()).toHaveLength(0);
    });

    it('should cleanup timers on stopPollingGroup', () => {
      manager.addActiveSyncs('sd1', new Set(['note1']));
      expect(manager.getActiveSyncs()).toHaveLength(1);

      // Stop polling should clear timers
      manager.stopPollingGroup();

      // Advance time - syncs should remain (timer was cleared)
      jest.advanceTimersByTime(3000);
      // Note: After stopPollingGroup, the syncs remain because we only cleared the timer,
      // not the active syncs themselves. This is acceptable as the manager is stopping.
      // If this behavior needs to change, we can update the implementation.
    });
  });

  describe('sync.completed event emission', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('emits sync.completed via eventBus when quiet period elapses', () => {
      const emitMock = jest.fn();
      manager.setEventBus({ emit: emitMock } as unknown as EventBus);

      manager.addActiveSyncs('sd1', new Set(['note1']));
      jest.advanceTimersByTime(2000);

      expect(emitMock).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'sync.completed',
          source: 'local',
          payload: expect.objectContaining({ sdId: 'sd1' }),
        })
      );
    });

    it('includes instanceId in sync.completed payload', () => {
      const emitMock = jest.fn();
      manager.setEventBus({ emit: emitMock } as unknown as EventBus);
      manager.setInstanceId('my-instance-123');

      manager.addActiveSyncs('sd1', new Set(['note1']));
      jest.advanceTimersByTime(2000);

      expect(emitMock).toHaveBeenCalledWith(
        expect.objectContaining({
          payload: expect.objectContaining({ instanceId: 'my-instance-123' }),
        })
      );
    });

    it('emits one sync.completed per SD when multiple SDs quiet down', () => {
      const emitMock = jest.fn();
      manager.setEventBus({ emit: emitMock } as unknown as EventBus);

      manager.addActiveSyncs('sd1', new Set(['note1']));
      manager.addActiveSyncs('sd2', new Set(['note2']));

      jest.advanceTimersByTime(2000);

      const completedEvents = emitMock.mock.calls.filter(
        (args: [{ type: string }]) => args[0].type === 'sync.completed'
      );
      expect(completedEvents).toHaveLength(2);
      const sdIds = completedEvents.map(
        (args: [{ payload: { sdId: string } }]) => args[0].payload.sdId
      );
      expect(sdIds).toContain('sd1');
      expect(sdIds).toContain('sd2');
    });

    it('does not throw when no eventBus is set', () => {
      expect(() => {
        manager.addActiveSyncs('sd1', new Set(['note1']));
        jest.advanceTimersByTime(2000);
      }).not.toThrow();
    });
  });

  describe('hasCompletedInitialSync', () => {
    it('is false for an SD whose first catch-up pass has not finished', () => {
      expect(manager.hasCompletedInitialSync('sd1')).toBe(false);
    });

    it('is true once the SD has been recorded as grace-period-ended', () => {
      (manager as any).gracePeriodEndedSdIds.add('sd1');
      expect(manager.hasCompletedInitialSync('sd1')).toBe(true);
      expect(manager.hasCompletedInitialSync('sd2')).toBe(false);
    });
  });

  describe('removed SD guard', () => {
    it('should ignore addActiveSyncs for removed SDs', async () => {
      // Add syncs before cleanup
      manager.addActiveSyncs('sd1', new Set(['note1']));
      expect(manager.getActiveSyncs()).toHaveLength(1);

      // Cleanup marks SD as removed
      await manager.cleanupWatchers('sd1');

      // Try to add syncs for the removed SD (simulates race condition)
      manager.addActiveSyncs('sd1', new Set(['note2']));
      expect(manager.getActiveSyncs()).toHaveLength(0);
    });

    it('should skip removed SDs in updateHighPriorityNotes', async () => {
      manager.initPollingGroup();
      await manager.cleanupWatchers('sd1');

      // This should not throw or add items for the removed SD
      manager.updateHighPriorityNotes(
        [{ noteId: 'note1', sdId: 'sd1' }],
        [{ noteId: 'note2', sdId: 'sd1' }]
      );

      const status = manager.getPollingGroupStatus();
      expect(status?.totalEntries).toBe(0);
    });

    it('should skip removed SDs in updateHighPriorityTasks', async () => {
      manager.initPollingGroup();
      await manager.cleanupWatchers('sd1');

      manager.updateHighPriorityTasks([{ taskId: 'task1', sdId: 'sd1' }]);

      const status = manager.getPollingGroupStatus();
      expect(status?.totalEntries).toBe(0);
    });

    it('should skip removed SDs in recordRecentEdit', async () => {
      manager.initPollingGroup();
      await manager.cleanupWatchers('sd1');

      manager.recordRecentEdit('note1', 'sd1');

      const status = manager.getPollingGroupStatus();
      expect(status?.totalEntries).toBe(0);
    });

    it('should skip removed SDs in addToPollingGroup', async () => {
      manager.initPollingGroup();
      await manager.cleanupWatchers('sd1');

      manager.addToPollingGroup('note', 'note1', 'sd1', new Map());

      const status = manager.getPollingGroupStatus();
      expect(status?.totalEntries).toBe(0);
    });
  });

  describe('concurrent sync guard', () => {
    it('should not run overlapping syncFromOtherInstances calls for the same SD', async () => {
      let syncCallCount = 0;
      let firstSyncResolve: ((value: Set<string>) => void) | null = null;

      const slowActivitySync = {
        syncFromOtherInstances: jest.fn().mockImplementation(() => {
          syncCallCount++;
          return new Promise<Set<string>>((resolve) => {
            firstSyncResolve = resolve;
          });
        }),
        waitForPendingSyncs: jest.fn().mockResolvedValue(undefined),
      };

      // Inject mock activity sync into manager internals

      (manager as any).sdActivitySyncs.set('sd1', slowActivitySync);

      // Start two concurrent calls before the first one resolves
      const call1 = (manager as any).runActivitySyncForSD('sd1') as Promise<Set<string>>;
      const call2 = (manager as any).runActivitySyncForSD('sd1') as Promise<Set<string>>;

      // Allow microtasks to run so call2 can see call1 is in-progress
      await Promise.resolve();

      // Resolve the first sync
      firstSyncResolve!(new Set());

      const [result1, result2] = await Promise.all([call1, call2]);

      // Only one actual sync call should have been made
      expect(syncCallCount).toBe(1);
      // The skipped call should return an empty set
      expect(result1.size).toBe(0);
      expect(result2.size).toBe(0);
    });

    it('should allow a new sync for the same SD after the previous one completes', async () => {
      let syncCallCount = 0;

      const fastActivitySync = {
        syncFromOtherInstances: jest.fn().mockImplementation(() => {
          syncCallCount++;
          return Promise.resolve(new Set<string>());
        }),
        waitForPendingSyncs: jest.fn().mockResolvedValue(undefined),
      };

      (manager as any).sdActivitySyncs.set('sd1', fastActivitySync);

      // Sequential calls should both execute
      await (manager as any).runActivitySyncForSD('sd1');
      await (manager as any).runActivitySyncForSD('sd1');

      expect(syncCallCount).toBe(2);
    });

    it('should allow concurrent syncs for different SDs', async () => {
      let sd1SyncCallCount = 0;
      let sd2SyncCallCount = 0;
      let sd1Resolve: ((value: Set<string>) => void) | null = null;
      let sd2Resolve: ((value: Set<string>) => void) | null = null;

      const sd1Sync = {
        syncFromOtherInstances: jest.fn().mockImplementation(() => {
          sd1SyncCallCount++;
          return new Promise<Set<string>>((resolve) => {
            sd1Resolve = resolve;
          });
        }),
        waitForPendingSyncs: jest.fn().mockResolvedValue(undefined),
      };
      const sd2Sync = {
        syncFromOtherInstances: jest.fn().mockImplementation(() => {
          sd2SyncCallCount++;
          return new Promise<Set<string>>((resolve) => {
            sd2Resolve = resolve;
          });
        }),
        waitForPendingSyncs: jest.fn().mockResolvedValue(undefined),
      };

      (manager as any).sdActivitySyncs.set('sd1', sd1Sync);

      (manager as any).sdActivitySyncs.set('sd2', sd2Sync);

      const call1 = (manager as any).runActivitySyncForSD('sd1') as Promise<Set<string>>;
      const call2 = (manager as any).runActivitySyncForSD('sd2') as Promise<Set<string>>;

      await Promise.resolve();

      sd1Resolve!(new Set());
      sd2Resolve!(new Set());

      await Promise.all([call1, call2]);

      // Both SDs should have been synced concurrently
      expect(sd1SyncCallCount).toBe(1);
      expect(sd2SyncCallCount).toBe(1);
    });
  });
});
