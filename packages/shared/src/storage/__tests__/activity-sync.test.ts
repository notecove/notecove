/**
 * Activity Sync Tests
 */

import {
  ACTIVITY_ITEM_TYPES,
  ActivitySync,
  ActivitySyncCallbacks,
  parseActivityFilename,
  parseActivityLine,
} from '../activity-sync.js';
import { FileSystemAdapter } from '../types.js';
import type { Logger } from '../../logging/types.js';

// Helper to sleep for testing
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('ActivitySync', () => {
  let mockFs: jest.Mocked<FileSystemAdapter>;
  let mockCallbacks: jest.Mocked<ActivitySyncCallbacks>;
  let sync: ActivitySync;
  const activityDir = '/test/activity';
  const instanceId = 'test-instance';

  beforeEach(() => {
    mockFs = {
      readFile: jest.fn(),
      writeFile: jest.fn(),
      listFiles: jest.fn(),
      mkdir: jest.fn(),
      exists: jest.fn(),
      joinPath: jest.fn((...parts) => parts.join('/')),
      stat: jest.fn().mockResolvedValue({ size: 0, mtimeMs: 0, ctimeMs: 0 }),
    } as jest.Mocked<FileSystemAdapter>;

    mockCallbacks = {
      reloadNote: jest.fn().mockResolvedValue(undefined),
      getLoadedNotes: jest.fn().mockReturnValue([]),
    };

    sync = new ActivitySync(mockFs, instanceId, activityDir, 'test-sd', mockCallbacks);
  });

  describe('syncFromOtherInstances', () => {
    it('should skip own instance log file', async () => {
      mockFs.listFiles.mockResolvedValue(['test-instance.log', 'other-instance.log']);
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note-1|other-instance_100\n'));
      mockFs.exists.mockResolvedValue(true); // Update file exists

      await sync.syncFromOtherInstances();

      // Should only read the other instance's file
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockFs.readFile).toHaveBeenCalledWith('/test/activity/other-instance.log');
    });

    it('should skip non-log files', async () => {
      mockFs.listFiles.mockResolvedValue(['test-instance.log', 'readme.txt']);

      await sync.syncFromOtherInstances();

      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockFs.readFile).not.toHaveBeenCalled();
    });

    it('should reload notes when update files exist immediately', async () => {
      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode('note-1|other-instance_100\nnote-2|other-instance_101\n')
      );
      mockFs.exists.mockResolvedValue(true); // All update files exist

      await sync.syncFromOtherInstances();
      // Wait for async polling to complete
      await sleep(50);

      expect(mockCallbacks.reloadNote).toHaveBeenCalledWith('note-1', 'test-sd');
      expect(mockCallbacks.reloadNote).toHaveBeenCalledWith('note-2', 'test-sd');
    });

    it('should poll for update files that do not exist yet', async () => {
      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note-1|other-instance_100\n'));

      // Simulate delay: file doesn't exist on first check, exists on second
      let callCount = 0;
      mockCallbacks.reloadNote.mockImplementation(() => {
        callCount++;
        if (callCount <= 2) {
          return Promise.reject(new Error('ENOENT: File does not exist'));
        }
        return Promise.resolve();
      });

      await sync.syncFromOtherInstances();
      // Wait for polling with backoff
      await sleep(500);

      // Should have polled multiple times
      expect(callCount).toBeGreaterThanOrEqual(3); // Initial + 2 retries
      // Should eventually reload
      expect(mockCallbacks.reloadNote).toHaveBeenCalledWith('note-1', 'test-sd');
    });

    it('should only process new sequences (watermarking)', async () => {
      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode('note-1|other-instance_100\nnote-2|other-instance_101\n')
      );
      mockFs.exists.mockResolvedValue(true);

      // First sync - process all
      await sync.syncFromOtherInstances();
      await sleep(50);

      expect(mockCallbacks.reloadNote).toHaveBeenCalledTimes(2);
      jest.clearAllMocks();

      // Second sync - add only one new entry
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode(
          'note-1|other-instance_100\nnote-2|other-instance_101\nnote-3|other-instance_102\n'
        )
      );

      await sync.syncFromOtherInstances();
      await sleep(50);

      // Should only reload note-3 (sequence 102 > last seen 101)
      expect(mockCallbacks.reloadNote).toHaveBeenCalledTimes(1);
      expect(mockCallbacks.reloadNote).toHaveBeenCalledWith('note-3', 'test-sd');
    });

    it('should detect file compaction (shrinking) and trigger full scan', async () => {
      mockFs.listFiles.mockResolvedValue(['other-instance.log']);

      // First sync - establish baseline with 3 lines
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode(
          'note-1|other-instance_100\nnote-2|other-instance_101\nnote-3|other-instance_102\n'
        )
      );
      mockFs.exists.mockResolvedValue(true);

      await sync.syncFromOtherInstances();
      await sleep(50);

      jest.clearAllMocks();

      // Second sync - log has been compacted, file now has only 2 lines
      // This simulates compaction removing older entries
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode('note-5|other-instance_200\nnote-6|other-instance_201\n')
      );
      mockCallbacks.getLoadedNotes.mockReturnValue(['note-1', 'note-2', 'note-3']);

      await sync.syncFromOtherInstances();
      await sleep(50);

      // Should trigger full scan of loaded notes (3) because file shrank
      // New entries (note-5, note-6) are NOT processed separately after full scan
      // (the continue statement skips further processing for this file)
      expect(mockCallbacks.reloadNote).toHaveBeenCalledTimes(3);
      expect(mockCallbacks.reloadNote).toHaveBeenCalledWith('note-1', 'test-sd');
      expect(mockCallbacks.reloadNote).toHaveBeenCalledWith('note-2', 'test-sd');
      expect(mockCallbacks.reloadNote).toHaveBeenCalledWith('note-3', 'test-sd');
    });

    it('should track watermarks per filename, not per instanceId (prevents false compaction detection)', async () => {
      // Regression test for bug where activity log rollover creates two files for same instance:
      // - profile.instance.timestamp.log (new, with timestamp)
      // - profile.instance.log (old, without timestamp)
      //
      // Before fix: watermarks tracked by instanceId caused both files to share watermark,
      // triggering false "compaction detected" and infinite full scan loops.
      //
      // After fix: watermarks track by filename, so each file has independent watermark.

      // Simulate two files for same instance (rollover scenario)
      mockFs.listFiles.mockResolvedValue([
        'profile.instance-id.1769699324353.log', // New timestamped file
        'profile.instance-id.log', // Old file (same instanceId)
      ]);

      // First sync - read both files
      mockFs.readFile.mockImplementation(async (path: string) => {
        if (path.includes('1769699324353.log')) {
          // Timestamped file has 1 line (newly created after rollover)
          return new TextEncoder().encode('note|note-1|100\n');
        } else {
          // Old file has 19 lines (pre-rollover content)
          const lines =
            Array.from({ length: 19 }, (_, i) => `note|note-${i}|${i}`).join('\n') + '\n';
          return new TextEncoder().encode(lines);
        }
      });
      mockFs.exists.mockResolvedValue(true);

      await sync.syncFromOtherInstances();
      await sleep(50);

      // First sync should process 1 + 19 = 20 lines total (both files)
      // Should NOT trigger "compaction detected" because each file has its own watermark
      expect(mockCallbacks.reloadNote).toHaveBeenCalled();
      const firstSyncCalls = mockCallbacks.reloadNote.mock.calls.length;

      jest.clearAllMocks();

      // Second sync - same files, no changes
      await sync.syncFromOtherInstances();
      await sleep(50);

      // Should process NO new lines (watermarks prevent re-reading)
      // Should NOT trigger "compaction detected" (bug was here: it compared
      // timestamped file's 1 line against old file's 19-line watermark)
      expect(mockCallbacks.reloadNote).not.toHaveBeenCalled();

      jest.clearAllMocks();

      // Third sync - verify watermarks are still working independently
      await sync.syncFromOtherInstances();
      await sleep(50);

      expect(mockCallbacks.reloadNote).not.toHaveBeenCalled();
    });

    it('should handle empty log files', async () => {
      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode(''));

      await sync.syncFromOtherInstances();
      await sleep(50);

      expect(mockCallbacks.reloadNote).not.toHaveBeenCalled();
    });

    it('should handle malformed log entries gracefully', async () => {
      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode(
          'invalid-line\nnote-1|other-instance_100\nmalformed\nnote-2|other-instance_101\n'
        )
      );
      mockFs.exists.mockResolvedValue(true);

      await sync.syncFromOtherInstances();
      await sleep(50);

      // Should process valid entries only
      expect(mockCallbacks.reloadNote).toHaveBeenCalledWith('note-1', 'test-sd');
      expect(mockCallbacks.reloadNote).toHaveBeenCalledWith('note-2', 'test-sd');
    });

    it('should handle parallel syncs for multiple notes without head-of-line blocking', async () => {
      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode(
          'note-1|other-instance_100\nnote-2|other-instance_101\nnote-3|other-instance_102\n'
        )
      );

      // Simulate: note-1 takes longer to sync, but note-2 and note-3 should not wait
      let note1CallCount = 0;
      mockFs.exists.mockImplementation((path) => {
        if (path.includes('other-instance_100')) {
          note1CallCount++;
          return Promise.resolve(note1CallCount > 3); // note-1 needs 3 attempts
        }
        return Promise.resolve(true); // note-2 and note-3 exist immediately
      });

      await sync.syncFromOtherInstances();
      // Wait for first round of polling
      await sleep(150);

      // note-2 and note-3 should be reloaded before note-1
      // (order may vary, but both should complete)
      let calls = mockCallbacks.reloadNote.mock.calls;
      let reloadedNotes = calls.map((call) => call[0]);

      expect(reloadedNotes).toContain('note-2');
      expect(reloadedNotes).toContain('note-3');

      // Wait for note-1 polling to complete (needs 100 + 200 + 500 ms = 800ms total)
      await sleep(900);

      // Re-capture calls after waiting
      calls = mockCallbacks.reloadNote.mock.calls;
      reloadedNotes = calls.map((call) => call[0]);

      expect(reloadedNotes).toContain('note-1');
    });

    it('should timeout gracefully if update file never appears', async () => {
      // Use fake timers to avoid long waits in tests
      jest.useFakeTimers();

      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note-1|other-instance_100\n'));
      // File never appears - reloadNote always fails with ENOENT
      mockCallbacks.reloadNote.mockRejectedValue(new Error('ENOENT: File does not exist'));

      // Mock console.warn to capture output
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation();

      // Start sync (this will trigger background polling)
      const syncPromise = sync.syncFromOtherInstances();

      // Advance timers enough for all retry attempts (delays sum to ~44s)
      // We need to flush all pending promises between timer advances.
      // Multiple flushes per iteration to handle async hops (stat + readFile + processing).
      for (let i = 0; i < 15; i++) {
        for (let j = 0; j < 5; j++) await Promise.resolve();
        jest.advanceTimersByTime(5000); // Advance 5s at a time
        for (let j = 0; j < 5; j++) await Promise.resolve();
      }

      // Wait for sync to complete
      await syncPromise;

      // Should have logged a warning about timeout
      // Warning format: "Timeout after X attempts waiting for note Y sequence Z"
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringMatching(/Timeout after.*attempts waiting for note.*sequence.*100/)
      );

      warnSpy.mockRestore();
      jest.useRealTimers();
    });

    it('should retry task reload when FOREIGN KEY constraint fails (project not yet synced)', async () => {
      jest.useFakeTimers();

      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      // New format: itemType|itemId|sequence (instance comes from filename, not log entry)
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('task|task-1|100\n'));

      // reloadItem: fails with FK constraint twice, then succeeds (project arrives)
      let callCount = 0;
      const reloadItemMock = jest.fn().mockImplementation(() => {
        callCount++;
        if (callCount <= 2) {
          return Promise.reject(new Error('SqliteError: FOREIGN KEY constraint failed'));
        }
        return Promise.resolve();
      });
      mockCallbacks.reloadItem = reloadItemMock;
      mockCallbacks.fastPathMaxDelayMs = 2000;

      const syncPromise = sync.syncFromOtherInstances();

      for (let i = 0; i < 10; i++) {
        await Promise.resolve();
        jest.advanceTimersByTime(200);
        await Promise.resolve();
      }

      await syncPromise;

      // Should have retried and eventually succeeded
      expect(callCount).toBeGreaterThanOrEqual(3);

      jest.useRealTimers();
    });

    it('should call onHandoffToPollingGroup when fast path times out', async () => {
      // Use fake timers to avoid long waits in tests
      jest.useFakeTimers();

      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note-1|other-instance_100\n'));
      // File never appears - reloadNote always fails with ENOENT
      mockCallbacks.reloadNote.mockRejectedValue(new Error('ENOENT: File does not exist'));

      // Add handoff callback
      const handoffMock = jest.fn();
      mockCallbacks.onHandoffToPollingGroup = handoffMock;

      // Set short max delay to speed up test
      mockCallbacks.fastPathMaxDelayMs = 500;

      // Start sync (this will trigger background polling)
      const syncPromise = sync.syncFromOtherInstances();

      // Advance timers enough for all retry attempts
      for (let i = 0; i < 10; i++) {
        await Promise.resolve();
        jest.advanceTimersByTime(200);
        await Promise.resolve();
      }

      // Wait for sync to complete
      await syncPromise;

      // Should have called handoff with itemType, itemId, sdId, expectedSequences
      expect(handoffMock).toHaveBeenCalledWith('note', 'note-1', 'test-sd', expect.any(Map));

      jest.useRealTimers();
    });
  });

  describe('logger injection', () => {
    it('should use logger.debug instead of console.log when logger is provided', async () => {
      const mockLogger: jest.Mocked<Logger> = {
        debug: jest.fn(),
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
        setLevel: jest.fn(),
        getLevel: jest.fn(),
      };

      const callbacksWithLogger: ActivitySyncCallbacks = {
        ...mockCallbacks,
        logger: mockLogger,
      };

      const syncWithLogger = new ActivitySync(
        mockFs,
        instanceId,
        activityDir,
        'test-sd',
        callbacksWithLogger
      );

      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note-1|other-instance_100\n'));
      mockFs.exists.mockResolvedValue(true);

      const consoleSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
      try {
        await syncWithLogger.syncFromOtherInstances();

        // Logger.debug should have been called for the per-file message
        expect(mockLogger.debug).toHaveBeenCalledWith(
          expect.stringContaining('[ActivitySync]'),
          expect.objectContaining({ file: 'other-instance.log' })
        );

        // console.log should NOT have been called for the per-file message
        const activitySyncCalls = consoleSpy.mock.calls.filter(
          (call) => typeof call[0] === 'string' && call[0].includes('[ActivitySync] Reading')
        );
        expect(activitySyncCalls).toHaveLength(0);
      } finally {
        consoleSpy.mockRestore();
      }
    });

    it('should fall back to console.log when no logger is provided', async () => {
      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note-1|other-instance_100\n'));
      mockFs.exists.mockResolvedValue(true);

      const consoleSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
      try {
        await sync.syncFromOtherInstances();

        // console.log should have been called with the per-file message
        const activitySyncCalls = consoleSpy.mock.calls.filter(
          (call) => typeof call[0] === 'string' && call[0].includes('[ActivitySync] Reading')
        );
        expect(activitySyncCalls.length).toBeGreaterThan(0);
      } finally {
        consoleSpy.mockRestore();
      }
    });
  });

  describe('stale file skip optimization (stat-based)', () => {
    it('should skip readFile for files whose size has not changed since last sync', async () => {
      const fileContent = new TextEncoder().encode('note-1|other-instance_100\n');

      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      mockFs.stat.mockResolvedValue({ size: fileContent.byteLength, mtimeMs: 1000, ctimeMs: 1000 });
      mockFs.readFile.mockResolvedValue(fileContent);
      mockFs.exists.mockResolvedValue(true);

      // First call: should read the file (no cached size)
      await sync.syncFromOtherInstances();
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockFs.readFile).toHaveBeenCalledTimes(1);
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockFs.stat).toHaveBeenCalledTimes(1);

      mockFs.readFile.mockClear();
      mockFs.stat.mockClear();

      // Second call: stat returns same size → readFile should NOT be called
      mockFs.stat.mockResolvedValue({ size: fileContent.byteLength, mtimeMs: 1000, ctimeMs: 1000 });

      await sync.syncFromOtherInstances();
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockFs.stat).toHaveBeenCalledTimes(1);
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockFs.readFile).toHaveBeenCalledTimes(0);
    });

    it('should re-read a file when its size has grown', async () => {
      const content1 = new TextEncoder().encode('note-1|other-instance_100\n');
      const content2 = new TextEncoder().encode(
        'note-1|other-instance_100\nnote-2|other-instance_200\n'
      );

      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      mockFs.stat.mockResolvedValue({ size: content1.byteLength, mtimeMs: 1000, ctimeMs: 1000 });
      mockFs.readFile.mockResolvedValue(content1);
      mockFs.exists.mockResolvedValue(true);

      // First call
      await sync.syncFromOtherInstances();
      mockFs.readFile.mockClear();
      mockFs.stat.mockClear();

      // Second call: file grew
      mockFs.stat.mockResolvedValue({ size: content2.byteLength, mtimeMs: 2000, ctimeMs: 1000 });
      mockFs.readFile.mockResolvedValue(content2);

      await sync.syncFromOtherInstances();
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockFs.readFile).toHaveBeenCalledTimes(1);
    });

    it('should re-read a file when it has shrunk (compaction)', async () => {
      const content1 = new TextEncoder().encode(
        'note-1|other-instance_100\nnote-2|other-instance_200\n'
      );
      const content2 = new TextEncoder().encode('note-2|other-instance_200\n');

      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      mockFs.stat.mockResolvedValue({ size: content1.byteLength, mtimeMs: 1000, ctimeMs: 1000 });
      mockFs.readFile.mockResolvedValue(content1);
      mockFs.exists.mockResolvedValue(true);

      // First call
      await sync.syncFromOtherInstances();
      mockFs.readFile.mockClear();
      mockFs.stat.mockClear();

      // Second call: file shrank (compaction)
      mockFs.stat.mockResolvedValue({ size: content2.byteLength, mtimeMs: 2000, ctimeMs: 1000 });
      mockFs.readFile.mockResolvedValue(content2);

      await sync.syncFromOtherInstances();
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockFs.readFile).toHaveBeenCalledTimes(1);
    });

    it('should always read a file it has never seen before', async () => {
      const content = new TextEncoder().encode('note-1|other-instance_100\n');

      mockFs.listFiles.mockResolvedValue(['brand-new-instance.log']);
      mockFs.stat.mockResolvedValue({ size: content.byteLength, mtimeMs: 1000, ctimeMs: 1000 });
      mockFs.readFile.mockResolvedValue(content);
      mockFs.exists.mockResolvedValue(true);

      await sync.syncFromOtherInstances();
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockFs.readFile).toHaveBeenCalledTimes(1);
    });
  });

  describe('cleanupOrphanedLogs', () => {
    it('should be a no-op (FileSystemAdapter limitations)', async () => {
      // This method is intentionally a no-op due to FileSystemAdapter limitations.
      // Verify it resolves without calling any filesystem methods.
      const result = await sync.cleanupOrphanedLogs();
      expect(result).toBeUndefined();
      expect(mockFs.listFiles).not.toHaveBeenCalled();
    });
  });

  describe('truncated line handling (partial sync)', () => {
    it('should ignore a line without trailing newline (incomplete/truncated)', async () => {
      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      // Note: Last line 'note-2|other-instance_101' has no trailing \n
      // This simulates partial sync where the file is still being written
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode('note-1|other-instance_100\nnote-2|other-instance_101')
      );
      mockFs.exists.mockResolvedValue(true);

      await sync.syncFromOtherInstances();
      await sleep(50);

      // Should only process note-1 (has complete line with trailing \n)
      // note-2 should be ignored because its line is incomplete
      expect(mockCallbacks.reloadNote).toHaveBeenCalledTimes(1);
      expect(mockCallbacks.reloadNote).toHaveBeenCalledWith('note-1', 'test-sd');
    });

    it('should process truncated line once newline appears in subsequent read', async () => {
      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      mockFs.exists.mockResolvedValue(true);

      // First read: truncated line (missing newline)
      mockFs.readFile.mockResolvedValueOnce(
        new TextEncoder().encode('note-1|other-instance_100\nnote-2|other-instance_101')
      );

      await sync.syncFromOtherInstances();
      await sleep(50);

      // Only note-1 should be processed
      expect(mockCallbacks.reloadNote).toHaveBeenCalledTimes(1);
      expect(mockCallbacks.reloadNote).toHaveBeenCalledWith('note-1', 'test-sd');

      jest.clearAllMocks();

      // Second read: file now has trailing newline (sync completed)
      mockFs.readFile.mockResolvedValueOnce(
        new TextEncoder().encode('note-1|other-instance_100\nnote-2|other-instance_101\n')
      );

      await sync.syncFromOtherInstances();
      await sleep(50);

      // Now note-2 should be processed (sequence 101 > last seen 100)
      expect(mockCallbacks.reloadNote).toHaveBeenCalledTimes(1);
      expect(mockCallbacks.reloadNote).toHaveBeenCalledWith('note-2', 'test-sd');
    });

    it('should handle file with only truncated content (no complete lines)', async () => {
      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      // File content has no newlines at all - entire content is "truncated"
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note-1|other-instance_100'));
      mockFs.exists.mockResolvedValue(true);

      await sync.syncFromOtherInstances();
      await sleep(50);

      // Should not process any notes since no complete lines exist
      expect(mockCallbacks.reloadNote).not.toHaveBeenCalled();
    });

    it('should not advance watermark for incomplete lines', async () => {
      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      mockFs.exists.mockResolvedValue(true);

      // First read: complete line followed by truncated line
      // File content is: "note-1|other-instance_100\nnote-2|other-instance_101"
      // Only the first line is complete (has trailing \n), second line is truncated
      mockFs.readFile.mockResolvedValueOnce(
        new TextEncoder().encode('note-1|other-instance_100\nnote-2|other-instance_101')
      );

      await sync.syncFromOtherInstances();
      await sleep(50);

      // Watermark is now line-count based, not sequence-based
      // Only 1 complete line was processed, so watermark should be 1
      // NOTE: Watermarks are keyed by filename, not instanceId
      const watermarks = sync.getWatermarks();
      expect(watermarks.get('other-instance.log')).toBe(1);
    });
  });

  describe('checkCRDTLogExists instanceId correctness', () => {
    it('should call checkCRDTLogExists with instanceId from filename, not profileId from log entry', async () => {
      // This test verifies the fix for the bug where profileId was incorrectly
      // used as instanceId when calling checkCRDTLogExists.
      //
      // Activity log filename format: {profileId}.{instanceId}.log
      // Activity log entry format: noteId|profileId|sequence
      //
      // The instanceId should come from the FILENAME, not the log entry.

      // Use 22-character IDs to match real compact EntityId format (required by parseActivityFilename validation)
      const profileId = 'profileabc123xyz789abc'; // 22 chars
      const instanceIdFromFilename = 'instancexyz789abc12cde'; // 22 chars
      const filename = `${profileId}.${instanceIdFromFilename}.log`;

      mockFs.listFiles.mockResolvedValue([filename]);
      // Log entry format: noteId|profileId|sequence
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode(`note-1|${profileId}|100\n`));

      // Add checkCRDTLogExists mock
      mockCallbacks.checkCRDTLogExists = jest.fn().mockResolvedValue(true);

      await sync.syncFromOtherInstances();
      await sleep(100);

      // CRITICAL: checkCRDTLogExists should be called with instanceId from FILENAME
      // NOT the profileId from the log entry
      expect(mockCallbacks.checkCRDTLogExists).toHaveBeenCalledWith(
        'note-1',
        instanceIdFromFilename, // Should be 'instance-xyz789', NOT 'profile-abc123'
        100,
        'note'
      );

      // Also verify reloadNote was called
      expect(mockCallbacks.reloadNote).toHaveBeenCalledWith('note-1', 'test-sd');
    });

    it('should use correct instanceId even when profileId contains special characters', async () => {
      // Profile IDs can contain underscores and hyphens (base64url alphabet)
      const profileId = 'c7E4npjzRWiqvjSQPSo4_A'; // Contains underscore
      const instanceIdFromFilename = 'SUAX-pcSQJKnUnppdyd8kg'; // Contains hyphen
      const filename = `${profileId}.${instanceIdFromFilename}.log`;

      mockFs.listFiles.mockResolvedValue([filename]);
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode(`note-1|${profileId}|5\n`));

      mockCallbacks.checkCRDTLogExists = jest.fn().mockResolvedValue(true);

      await sync.syncFromOtherInstances();
      await sleep(100);

      // Should use instanceId from filename, not profileId
      expect(mockCallbacks.checkCRDTLogExists).toHaveBeenCalledWith(
        'note-1',
        instanceIdFromFilename,
        5,
        'note'
      );
    });
  });

  describe('isOwnFile check (AND logic regression)', () => {
    // Regression tests for the OR→AND fix in the isOwnFile check.
    // Bug: OR logic skipped files when EITHER instanceId or profileId matched,
    // causing cross-profile sync failures on the same app instance.
    // Fix: AND logic only skips when BOTH match (truly our own file).

    const myProfileId = 'myprofileabc123xyz789a'; // 22 chars
    const myInstanceId = 'test-instance';
    const otherProfileId = 'otherprofiledef456uvw'; // 22 chars
    const otherInstanceId = 'otherinst789abc123xyz'; // 22 chars

    beforeEach(() => {
      sync.setProfileId(myProfileId);
    });

    it('should skip own file (same instanceId AND same profileId)', async () => {
      // File from our own profile on our own instance → truly our own → skip
      const filename = `${myProfileId}.${myInstanceId}.log`;
      mockFs.listFiles.mockResolvedValue([filename]);
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note|note-1|100\n'));
      mockFs.exists.mockResolvedValue(true);

      await sync.syncFromOtherInstances();
      await sleep(50);

      // Should NOT process — this is our own file
      expect(mockCallbacks.reloadNote).not.toHaveBeenCalled();
    });

    it('should process file from different profileId on same instanceId', async () => {
      // Different profile on same app instance → must process, not skip
      // This is the exact scenario the OR→AND fix addresses
      const filename = `${otherProfileId}.${myInstanceId}.log`;
      mockFs.listFiles.mockResolvedValue([filename]);
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note|note-1|100\n'));
      mockFs.exists.mockResolvedValue(true);

      await sync.syncFromOtherInstances();
      await sleep(50);

      // MUST process — different profile, even though same instance
      expect(mockCallbacks.reloadNote).toHaveBeenCalledWith('note-1', 'test-sd');
    });

    it('should process file from different instanceId with same profileId', async () => {
      // Same profile on different machine → must process
      const filename = `${myProfileId}.${otherInstanceId}.log`;
      mockFs.listFiles.mockResolvedValue([filename]);
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note|note-1|100\n'));
      mockFs.exists.mockResolvedValue(true);

      await sync.syncFromOtherInstances();
      await sleep(50);

      // MUST process — different instance, even though same profile
      expect(mockCallbacks.reloadNote).toHaveBeenCalledWith('note-1', 'test-sd');
    });

    it('should process file from different instanceId AND different profileId', async () => {
      // Completely different instance and profile → must process
      const filename = `${otherProfileId}.${otherInstanceId}.log`;
      mockFs.listFiles.mockResolvedValue([filename]);
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note|note-1|100\n'));
      mockFs.exists.mockResolvedValue(true);

      await sync.syncFromOtherInstances();
      await sleep(50);

      expect(mockCallbacks.reloadNote).toHaveBeenCalledWith('note-1', 'test-sd');
    });

    it('should skip old-format file (no profileId) with same instanceId', async () => {
      // Old format: {instanceId}.log — no profileId → null profileId → skip if instanceId matches
      const filename = `${myInstanceId}.log`;
      mockFs.listFiles.mockResolvedValue([filename]);
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note|note-1|100\n'));
      mockFs.exists.mockResolvedValue(true);

      await sync.syncFromOtherInstances();
      await sleep(50);

      // Should skip — old format with matching instanceId, profileId is null
      expect(mockCallbacks.reloadNote).not.toHaveBeenCalled();
    });

    it('should process old-format file (no profileId) with different instanceId', async () => {
      // Old format from a different instance → must process
      const filename = 'other-instance.log';
      mockFs.listFiles.mockResolvedValue([filename]);
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note|note-1|100\n'));
      mockFs.exists.mockResolvedValue(true);

      await sync.syncFromOtherInstances();
      await sleep(50);

      expect(mockCallbacks.reloadNote).toHaveBeenCalledWith('note-1', 'test-sd');
    });
  });

  describe('self-heal own stale entries', () => {
    it('should detect and clean up own stale entries for SAME note automatically', async () => {
      // Our own activity log has stale entries for the SAME note
      mockFs.exists.mockResolvedValue(true);
      mockFs.listFiles.mockResolvedValue(['test-instance.log']);
      // Same note (note-1) with large gap: seq 100 is stale, seq 200 is current
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode('note-1|test-instance_100\nnote-1|test-instance_200\n')
      );
      mockFs.writeFile.mockResolvedValue(undefined);

      // Run self-heal
      const cleaned = await sync.cleanupOwnStaleEntries();

      // Should have detected and cleaned the stale entry (note-1 at seq 100)
      expect(cleaned.length).toBe(1);
      expect(cleaned[0]).toMatchObject({
        noteId: 'note-1',
        sequence: 100,
      });

      // Should have written the compacted log (only seq 200 remains)
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockFs.writeFile).toHaveBeenCalledWith(
        '/test/activity/test-instance.log',
        expect.any(Uint8Array)
      );

      // Verify the written content only contains non-stale entry
      const writtenData = mockFs.writeFile.mock.calls[0][1] as Uint8Array;
      const writtenContent = new TextDecoder().decode(writtenData);
      expect(writtenContent).toBe('note-1|test-instance_200\n');
    });

    it('should NOT clean entries when comparing DIFFERENT notes (per-note sequences)', async () => {
      mockFs.exists.mockResolvedValue(true);
      mockFs.listFiles.mockResolvedValue(['test-instance.log']);
      // DIFFERENT notes - sequences are independent, not stale
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode('note-1|test-instance_100\nnote-2|test-instance_200\n')
      );

      const cleaned = await sync.cleanupOwnStaleEntries();

      // No entries should be cleaned - different notes have independent sequences
      expect(cleaned.length).toBe(0);
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockFs.writeFile).not.toHaveBeenCalled();
    });

    it('should not clean entries when gap is small for same note', async () => {
      mockFs.exists.mockResolvedValue(true);
      mockFs.listFiles.mockResolvedValue(['test-instance.log']);
      // Same note with small gap of only 5 - not stale
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode('note-1|test-instance_100\nnote-1|test-instance_105\n')
      );

      const cleaned = await sync.cleanupOwnStaleEntries();

      // No entries should be cleaned
      expect(cleaned.length).toBe(0);
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockFs.writeFile).not.toHaveBeenCalled();
    });

    it('should log self-healing action', async () => {
      mockFs.exists.mockResolvedValue(true);
      mockFs.listFiles.mockResolvedValue(['test-instance.log']);
      // Same note with large gap
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode('note-1|test-instance_100\nnote-1|test-instance_200\n')
      );
      mockFs.writeFile.mockResolvedValue(undefined);

      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();

      await sync.cleanupOwnStaleEntries();

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringMatching(/Self-healing own stale entry.*note-1.*seq 100/)
      );

      consoleSpy.mockRestore();
    });
  });

  describe('new activity log format (Phase 1)', () => {
    it('should parse and sync notes with new format: note|itemid|sequence', async () => {
      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      // New format: itemtype|itemid|sequence
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note|note-123|100\n'));
      mockFs.exists.mockResolvedValue(true);

      await sync.syncFromOtherInstances();

      // Should reload the note
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockCallbacks.reloadNote).toHaveBeenCalledWith('note-123', 'test-sd');
    });

    it('should skip non-note items in new format (task, folder, project)', async () => {
      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      // Mix of note and non-note items
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode(
          'note|note-123|100\ntask|task-456|50\nfolder|0|10\nproject|0|5\nmedia-note|note-123|0\n'
        )
      );
      mockFs.exists.mockResolvedValue(true);

      await sync.syncFromOtherInstances();

      // Should only reload the note, skip task/folder/project/media items
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockCallbacks.reloadNote).toHaveBeenCalledTimes(1);
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockCallbacks.reloadNote).toHaveBeenCalledWith('note-123', 'test-sd');
    });

    it('should handle mix of old and new formats in same log', async () => {
      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      // Old format and new format mixed
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode('note-1|profile-id|100\nnote|note-2|50\n')
      );
      mockFs.exists.mockResolvedValue(true);

      await sync.syncFromOtherInstances();

      // Should reload both notes
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockCallbacks.reloadNote).toHaveBeenCalledTimes(2);
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockCallbacks.reloadNote).toHaveBeenCalledWith('note-1', 'test-sd');
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockCallbacks.reloadNote).toHaveBeenCalledWith('note-2', 'test-sd');
    });

    it('should track highest sequence per note with new format', async () => {
      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      // Multiple updates to same note in new format
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode('note|note-123|100\nnote|note-123|105\nnote|note-123|110\n')
      );
      mockFs.exists.mockResolvedValue(true);

      await sync.syncFromOtherInstances();

      // Should reload note once (batched to highest sequence)
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockCallbacks.reloadNote).toHaveBeenCalledTimes(1);
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockCallbacks.reloadNote).toHaveBeenCalledWith('note-123', 'test-sd');
    });

    it('should handle malformed new format lines gracefully', async () => {
      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      // Malformed lines: empty fields, missing fields
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode(
          'note|note-123|100\nnote||50\n|note-456|60\nnote|note-789\nnote|note-999|200\n'
        )
      );
      mockFs.exists.mockResolvedValue(true);

      await sync.syncFromOtherInstances();

      // Should only reload valid note entries (note-123 and note-999)
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockCallbacks.reloadNote).toHaveBeenCalledTimes(2);
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockCallbacks.reloadNote).toHaveBeenCalledWith('note-123', 'test-sd');
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockCallbacks.reloadNote).toHaveBeenCalledWith('note-999', 'test-sd');
    });

    it('should sync reference items via reloadItem callback using CRDT polling', async () => {
      const reloadItem = jest.fn().mockResolvedValue(undefined);
      const checkCRDTLogExists = jest.fn().mockResolvedValue(true);
      const syncWithReloadItem = new ActivitySync(mockFs, instanceId, activityDir, 'test-sd', {
        ...mockCallbacks,
        reloadItem,
        checkCRDTLogExists,
      });

      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('reference|ref-abc123|5\n'));
      mockFs.exists.mockResolvedValue(true);

      await syncWithReloadItem.syncFromOtherInstances();
      await sleep(50);

      expect(reloadItem).toHaveBeenCalledWith('reference', 'ref-abc123', 'test-sd', false);
    });

    it('should not trigger reload for reference items when reloadItem is not provided', async () => {
      // Without reloadItem callback, references should be silently skipped (no crash)
      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('reference|ref-xyz456|3\n'));
      mockFs.exists.mockResolvedValue(true);

      // Should not throw even without reloadItem callback
      await expect(sync.syncFromOtherInstances()).resolves.not.toThrow();
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockCallbacks.reloadNote).not.toHaveBeenCalled();
    });
  });

  describe('forInitialSync: skip missing items immediately', () => {
    let syncWithChecks: ActivitySync;

    beforeEach(() => {
      const callbacksWithChecks: jest.Mocked<ActivitySyncCallbacks> = {
        reloadNote: jest.fn().mockResolvedValue(undefined),
        reloadItem: jest.fn().mockResolvedValue(undefined),
        getLoadedNotes: jest.fn().mockReturnValue([]),
        checkItemExists: jest.fn().mockResolvedValue(false), // items do NOT exist on disk
        checkCRDTLogExists: jest.fn().mockResolvedValue(false),
      };
      syncWithChecks = new ActivitySync(
        mockFs,
        instanceId,
        activityDir,
        'test-sd',
        callbacksWithChecks
      );
    });

    it('should skip items immediately when forInitialSync=true and item does not exist on disk', async () => {
      // Activity log references a note that was permanently deleted (no longer on disk)
      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode('note|deleted-note-1|5\nnote|deleted-note-2|3\n')
      );
      mockFs.stat.mockResolvedValue({ size: 999, mtimeMs: 0, ctimeMs: 0 });

      const start = Date.now();
      await syncWithChecks.syncFromOtherInstances(true);
      await syncWithChecks.waitForPendingSyncs();
      const elapsed = Date.now() - start;

      // Should complete quickly (no 44-second retry cycle)
      expect(elapsed).toBeLessThan(500);
      // Should NOT call reloadItem for deleted notes
      const callbacks = (syncWithChecks as any).callbacks as jest.Mocked<ActivitySyncCallbacks>;
      expect(callbacks.reloadItem).not.toHaveBeenCalled();
    });

    it('should still retry when forInitialSync=false (live sync) even if item not on disk yet', async () => {
      // Same scenario but live sync: item will eventually appear
      const callbacksLive: jest.Mocked<ActivitySyncCallbacks> = {
        reloadNote: jest.fn().mockResolvedValue(undefined),
        reloadItem: jest.fn().mockResolvedValue(undefined),
        getLoadedNotes: jest.fn().mockReturnValue([]),
        checkItemExists: jest.fn().mockResolvedValue(false), // not on disk
        checkCRDTLogExists: jest.fn().mockResolvedValue(false),
        fastPathMaxDelayMs: 200, // short timeout so test doesn't take forever
      };
      const syncLive = new ActivitySync(mockFs, instanceId, activityDir, 'test-sd', callbacksLive);

      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note|new-note-1|1\n'));
      mockFs.stat.mockResolvedValue({ size: 999, mtimeMs: 0, ctimeMs: 0 });

      await syncLive.syncFromOtherInstances(false); // forInitialSync = false
      // Wait for retries to exhaust (200ms max)
      await sleep(500);

      // Should have tried to reload multiple times (retried, not skipped immediately)
      // checkCRDTLogExists is called on each retry attempt
      expect(callbacksLive.checkCRDTLogExists).toHaveBeenCalled();
    });

    it('should sync items that DO exist on disk even with forInitialSync=true', async () => {
      const callbacksExists: jest.Mocked<ActivitySyncCallbacks> = {
        reloadNote: jest.fn().mockResolvedValue(undefined),
        reloadItem: jest.fn().mockResolvedValue(undefined),
        getLoadedNotes: jest.fn().mockReturnValue([]),
        checkItemExists: jest.fn().mockResolvedValue(true), // item DOES exist on disk
        checkCRDTLogExists: jest.fn().mockResolvedValue(true), // CRDT log ready
      };
      const syncExists = new ActivitySync(
        mockFs,
        instanceId,
        activityDir,
        'test-sd',
        callbacksExists
      );

      mockFs.listFiles.mockResolvedValue(['other-instance.log']);
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note|existing-note-1|5\n'));
      mockFs.stat.mockResolvedValue({ size: 999, mtimeMs: 0, ctimeMs: 0 });

      await syncExists.syncFromOtherInstances(true);
      await syncExists.waitForPendingSyncs();

      // Should have synced (reloadItem called)
      expect(callbacksExists.reloadItem).toHaveBeenCalledWith(
        'note',
        'existing-note-1',
        'test-sd',
        true
      );
    });
  });

  describe('cleanupOwnStaleEntries with new format', () => {
    it('should clean up stale entries in new format', async () => {
      mockFs.exists.mockResolvedValue(true);
      mockFs.listFiles.mockResolvedValue(['test-instance.log']);
      // Same note with large gap in new format
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode('note|note-1|100\nnote|note-1|200\n')
      );
      mockFs.writeFile.mockResolvedValue(undefined);

      const result = await sync.cleanupOwnStaleEntries();

      expect(result).toHaveLength(1);
      expect(result[0]?.noteId).toBe('note-1');
      expect(result[0]?.sequence).toBe(100);
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockFs.writeFile).toHaveBeenCalledWith(
        expect.stringContaining('test-instance.log'),
        expect.any(Uint8Array)
      );
    });

    it('should preserve non-note items during cleanup', async () => {
      mockFs.exists.mockResolvedValue(true);
      mockFs.listFiles.mockResolvedValue(['test-instance.log']);
      // Mix of note and non-note items
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode('note|note-1|100\ntask|task-1|50\nnote|note-1|200\nfolder|0|10\n')
      );
      mockFs.writeFile.mockResolvedValue(undefined);

      await sync.cleanupOwnStaleEntries();

      // Should have written compacted log
      const writtenData = mockFs.writeFile.mock.calls[0]?.[1];
      const writtenText = new TextDecoder().decode(writtenData);
      const writtenLines = writtenText.split('\n').filter((l) => l.length > 0);

      // Should keep: note-1 at seq 200, task-1, folder
      // Should remove: note-1 at seq 100 (stale)
      expect(writtenLines).toHaveLength(3);
      expect(writtenLines).toContain('note|note-1|200');
      expect(writtenLines).toContain('task|task-1|50');
      expect(writtenLines).toContain('folder|0|10');
    });
  });
});

describe('parseActivityFilename', () => {
  describe('timestamped format: {profileId}.{instanceId}.{timestamp}.log', () => {
    it('should parse timestamped filename with 22-char profile and instance IDs', () => {
      const filename = 'profileabc123xyz789abc.instancexyz789abc12cde.1706123456789.log';
      const result = parseActivityFilename(filename);

      expect(result).not.toBeNull();
      expect(result?.profileId).toBe('profileabc123xyz789abc');
      expect(result?.instanceId).toBe('instancexyz789abc12cde');
      expect(result?.timestamp).toBe(1706123456789);
      expect(result?.filename).toBe(filename);
    });

    it('should parse timestamped filename with 26-char Crockford base32 IDs', () => {
      const filename = 'c7e4npjzrwiqvjsqpso4a0bcde.suaxpcjkqjknunppdyd8kgfghi.1706123456789.log';
      const result = parseActivityFilename(filename);

      expect(result).not.toBeNull();
      expect(result?.profileId).toBe('c7e4npjzrwiqvjsqpso4a0bcde');
      expect(result?.instanceId).toBe('suaxpcjkqjknunppdyd8kgfghi');
      expect(result?.timestamp).toBe(1706123456789);
    });

    it('should prefer timestamped format over non-timestamped when timestamp is valid', () => {
      // 13-digit timestamp: 1706123456789
      const filename = 'profileabc123xyz789abc.instancexyz789abc12cde.1706123456789.log';
      const result = parseActivityFilename(filename);

      // Should be parsed as timestamped format
      expect(result?.timestamp).toBe(1706123456789);
      expect(result?.profileId).toBe('profileabc123xyz789abc');
      expect(result?.instanceId).toBe('instancexyz789abc12cde');
    });

    it('should reject invalid timestamps (non-13-digit numbers)', () => {
      // Timestamp must be exactly 13 digits
      const shortTimestamp = 'profileabc123xyz789abc.instancexyz789abc12cde.123456789.log';
      const longTimestamp = 'profileabc123xyz789abc.instancexyz789abc12cde.12345678901234.log';

      // These should fall back to non-timestamped parsing
      const shortResult = parseActivityFilename(shortTimestamp);
      const longResult = parseActivityFilename(longTimestamp);

      expect(shortResult?.timestamp).toBeNull();
      expect(longResult?.timestamp).toBeNull();
    });
  });

  describe('non-timestamped format: {profileId}.{instanceId}.log', () => {
    it('should parse dot-separated filename without timestamp', () => {
      const filename = 'profileabc123xyz789abc.instancexyz789abc12cde.log';
      const result = parseActivityFilename(filename);

      expect(result).not.toBeNull();
      expect(result?.profileId).toBe('profileabc123xyz789abc');
      expect(result?.instanceId).toBe('instancexyz789abc12cde');
      expect(result?.timestamp).toBeNull();
    });

    it('should handle IDs containing underscores when using dot separator', () => {
      const filename = 'profile_with_underscore.instance_with_underscore.log';
      const result = parseActivityFilename(filename);

      expect(result).not.toBeNull();
      expect(result?.profileId).toBe('profile_with_underscore');
      expect(result?.instanceId).toBe('instance_with_underscore');
      expect(result?.timestamp).toBeNull();
    });
  });

  describe('legacy format: {profileId}_{instanceId}.log', () => {
    it('should parse underscore-separated filename (backward compatibility)', () => {
      const filename = 'profileabc123xyz789abc_instancexyz789abc12cde.log';
      const result = parseActivityFilename(filename);

      expect(result).not.toBeNull();
      expect(result?.profileId).toBe('profileabc123xyz789abc');
      expect(result?.instanceId).toBe('instancexyz789abc12cde');
      expect(result?.timestamp).toBeNull();
    });

    it('should handle profileId with underscores by using last underscore as separator', () => {
      const filename = 'profile_with_underscore_instancexyz789abc12cde.log';
      const result = parseActivityFilename(filename);

      expect(result).not.toBeNull();
      expect(result?.profileId).toBe('profile_with_underscore');
      expect(result?.instanceId).toBe('instancexyz789abc12cde');
      expect(result?.timestamp).toBeNull();
    });
  });

  describe('oldest format: {instanceId}.log', () => {
    it('should parse simple instanceId-only filename', () => {
      const filename = 'test-instance-id-12345678.log';
      const result = parseActivityFilename(filename);

      expect(result).not.toBeNull();
      expect(result?.profileId).toBeNull();
      expect(result?.instanceId).toBe('test-instance-id-12345678');
      expect(result?.timestamp).toBeNull();
    });
  });

  describe('edge cases', () => {
    it('should return null for non-.log files', () => {
      expect(parseActivityFilename('somefile.txt')).toBeNull();
      expect(parseActivityFilename('activity.json')).toBeNull();
      expect(parseActivityFilename('no-extension')).toBeNull();
    });

    it('should handle short IDs by falling back to oldest format', () => {
      // IDs shorter than 10 chars are not considered valid for profileId.instanceId format
      const filename = 'short.id.log';
      const result = parseActivityFilename(filename);

      expect(result).not.toBeNull();
      expect(result?.profileId).toBeNull();
      expect(result?.instanceId).toBe('short.id');
    });

    it('should parse iOS legacy format with ios- prefix', () => {
      // Old iOS format: {profileId}.ios-{hex}-{timestamp}.log
      const filename = 'c7E4npjzRWiqvjSQPSo4_A.ios-12345678-1706123456789.log';
      const result = parseActivityFilename(filename);

      expect(result).not.toBeNull();
      expect(result?.profileId).toBe('c7E4npjzRWiqvjSQPSo4_A');
      expect(result?.instanceId).toBe('ios-12345678-1706123456789');
      expect(result?.timestamp).toBeNull(); // Not the new timestamped format
    });
  });
});

describe('parseActivityLine format detection', () => {
  // Regression guard for gh#131 code review Finding - Code Smells / Change
  // Resistance, High: the newest-format detection list used to be a second
  // hand-maintained copy of ACTIVITY_ITEM_TYPES in this same file, and could
  // silently drift from it. It's now derived from ACTIVITY_ITEM_TYPES, so
  // this just reconfirms every known item type is still recognized.
  it.each(ACTIVITY_ITEM_TYPES)(
    'recognizes "%s" as newest-format itemtype|itemid|sequence',
    (itemType) => {
      const result = parseActivityLine(`${itemType}|some-id|7`);
      expect(result).not.toBeNull();
      expect(result?.itemType).toBe(itemType);
    }
  );
});
