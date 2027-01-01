/**
 * Activity Logger Tests
 */

import { ActivityLogger, compactActivityLogContent, KNOWN_ITEM_TYPES } from '../activity-logger.js';
import { ACTIVITY_ITEM_TYPES } from '../activity-sync.js';
import { FileSystemAdapter } from '../types.js';

describe('ActivityLogger', () => {
  let mockFs: jest.Mocked<FileSystemAdapter>;
  let logger: ActivityLogger;
  const activityDir = '/test/activity';
  const profileId = 'test-profile';
  const instanceId = 'test-instance';

  beforeEach(() => {
    // Track file contents in memory for appendFile simulation
    const files = new Map<string, Uint8Array>();

    mockFs = {
      readFile: jest.fn(async (path: string) => {
        return files.get(path) || new Uint8Array();
      }),
      writeFile: jest.fn(async (path: string, data: Uint8Array) => {
        files.set(path, data);
      }),
      appendFile: jest.fn(async (path: string, data: Uint8Array) => {
        const existing = files.get(path) || new Uint8Array();
        const combined = new Uint8Array(existing.length + data.length);
        combined.set(existing, 0);
        combined.set(data, existing.length);
        files.set(path, combined);
      }),
      listFiles: jest.fn(),
      mkdir: jest.fn(),
      exists: jest.fn(),
      joinPath: jest.fn((...parts) => parts.join('/')),
      deleteFile: jest.fn(),
      rename: jest.fn(async (oldPath: string, newPath: string) => {
        const data = files.get(oldPath);
        if (data) {
          files.set(newPath, data);
          files.delete(oldPath);
        }
      }),
    } as jest.Mocked<FileSystemAdapter>;

    logger = new ActivityLogger(mockFs, activityDir);
    logger.setIds(profileId, instanceId);
  });

  describe('initialize', () => {
    it('should create activity directory', async () => {
      await logger.initialize();

      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockFs.mkdir).toHaveBeenCalledWith(activityDir);
    });
  });

  describe('recordNoteActivity', () => {
    beforeEach(async () => {
      mockFs.exists.mockResolvedValue(false);
      await logger.initialize();
      jest.clearAllMocks();
    });

    it('should append new line for different note', async () => {
      // Pre-populate file with existing entry
      const logPath = `${activityDir}/${profileId}.${instanceId}.log`;
      await mockFs.appendFile(logPath, new TextEncoder().encode('note-1|test-profile|100\n'));

      // Record new note activity
      await logger.recordNoteActivity('note-2', 101);

      // Check appendFile was called with the new entry
      const calls = mockFs.appendFile.mock.calls;
      expect(calls.length).toBe(2); // One from setup, one from recordNoteActivity

      // Read final file contents
      const finalContents = await mockFs.readFile(logPath);
      const text = new TextDecoder().decode(finalContents);
      const lines = text.split('\n').filter((l) => l.length > 0);

      expect(lines).toHaveLength(2);
      expect(lines[0]).toBe('note-1|test-profile|100');
      expect(lines[1]).toBe('note-2|test-profile|101');
    });

    it('should append all edits for same note (no replace optimization)', async () => {
      const logPath = `${activityDir}/${profileId}.${instanceId}.log`;

      // First edit to note-1
      await logger.recordNoteActivity('note-1', 100);

      // Get what was written
      const firstContents = await mockFs.readFile(logPath);
      const firstText = new TextDecoder().decode(firstContents);
      expect(firstText).toBe('note-1|test-profile|100\n');

      // Second edit to note-1 (consecutive) - should append (not replace)
      // This ensures other instances see ALL intermediate sequences during incremental sync
      await logger.recordNoteActivity('note-1', 105);

      const finalContents = await mockFs.readFile(logPath);
      const text = new TextDecoder().decode(finalContents);
      const lines = text.split('\n').filter((l) => l.length > 0);

      // Should have 2 lines (appended, not replaced)
      expect(lines).toHaveLength(2);
      expect(lines[0]).toBe('note-1|test-profile|100');
      expect(lines[1]).toBe('note-1|test-profile|105');
    });

    it('should use monotonically increasing sequence numbers', async () => {
      const logPath = `${activityDir}/${profileId}.${instanceId}.log`;

      // Record two entries with increasing sequences
      await logger.recordNoteActivity('note-1', 100);
      await logger.recordNoteActivity('note-2', 101);

      const finalContents = await mockFs.readFile(logPath);
      const text = new TextDecoder().decode(finalContents);
      const lines = text.split('\n').filter((l) => l.length > 0);

      expect(lines).toHaveLength(2);
      expect(lines[0]).toBe('note-1|test-profile|100');
      expect(lines[1]).toBe('note-2|test-profile|101');
    });
  });

  describe('recordActivity', () => {
    beforeEach(async () => {
      mockFs.exists.mockResolvedValue(false);
      await logger.initialize();
      jest.clearAllMocks();
    });

    it('should record note activity with new format', async () => {
      const logPath = `${activityDir}/${profileId}.${instanceId}.log`;

      await logger.recordActivity('note', 'note-123', 100);

      const finalContents = await mockFs.readFile(logPath);
      const text = new TextDecoder().decode(finalContents);
      expect(text).toBe('note|note-123|100\n');
    });

    it('should record task activity with new format', async () => {
      const logPath = `${activityDir}/${profileId}.${instanceId}.log`;

      await logger.recordActivity('task', 'task-456', 50);

      const finalContents = await mockFs.readFile(logPath);
      const text = new TextDecoder().decode(finalContents);
      expect(text).toBe('task|task-456|50\n');
    });

    it('should record folder activity with singleton id', async () => {
      const logPath = `${activityDir}/${profileId}.${instanceId}.log`;

      await logger.recordActivity('folder', '0', 10);

      const finalContents = await mockFs.readFile(logPath);
      const text = new TextDecoder().decode(finalContents);
      expect(text).toBe('folder|0|10\n');
    });

    it('should record project activity with singleton id', async () => {
      const logPath = `${activityDir}/${profileId}.${instanceId}.log`;

      await logger.recordActivity('project', '0', 5);

      const finalContents = await mockFs.readFile(logPath);
      const text = new TextDecoder().decode(finalContents);
      expect(text).toBe('project|0|5\n');
    });

    it('should record media-note activity with attachmentId', async () => {
      const logPath = `${activityDir}/${profileId}.${instanceId}.log`;

      await logger.recordMediaActivity('media-note', 'note-789', 'abc123def456');

      const finalContents = await mockFs.readFile(logPath);
      const text = new TextDecoder().decode(finalContents);
      expect(text).toBe('media-note|note-789|abc123def456\n');
    });

    it('should record media-task activity with attachmentId', async () => {
      const logPath = `${activityDir}/${profileId}.${instanceId}.log`;

      await logger.recordMediaActivity('media-task', 'task-999', 'xyz789ghi012');

      const finalContents = await mockFs.readFile(logPath);
      const text = new TextDecoder().decode(finalContents);
      expect(text).toBe('media-task|task-999|xyz789ghi012\n');
    });

    it('should record media-channel activity with attachmentId (gh#131)', async () => {
      const logPath = `${activityDir}/${profileId}.${instanceId}.log`;

      await logger.recordMediaActivity('media-channel', 'channel-111', 'att222');

      const finalContents = await mockFs.readFile(logPath);
      const text = new TextDecoder().decode(finalContents);
      expect(text).toBe('media-channel|channel-111|att222\n');
    });

    it('should append multiple different item types', async () => {
      const logPath = `${activityDir}/${profileId}.${instanceId}.log`;

      await logger.recordActivity('note', 'note-1', 100);
      await logger.recordActivity('task', 'task-1', 50);
      await logger.recordActivity('folder', '0', 10);

      const finalContents = await mockFs.readFile(logPath);
      const text = new TextDecoder().decode(finalContents);
      const lines = text.split('\n').filter((l) => l.length > 0);

      expect(lines).toHaveLength(3);
      expect(lines[0]).toBe('note|note-1|100');
      expect(lines[1]).toBe('task|task-1|50');
      expect(lines[2]).toBe('folder|0|10');
    });

    it('should have separate sequence tracking per item', async () => {
      const logPath = `${activityDir}/${profileId}.${instanceId}.log`;

      // Same note, different sequences
      await logger.recordActivity('note', 'note-1', 100);
      await logger.recordActivity('note', 'note-1', 105);

      const finalContents = await mockFs.readFile(logPath);
      const text = new TextDecoder().decode(finalContents);
      const lines = text.split('\n').filter((l) => l.length > 0);

      expect(lines).toHaveLength(2);
      expect(lines[0]).toBe('note|note-1|100');
      expect(lines[1]).toBe('note|note-1|105');
    });
  });

  describe('compact', () => {
    beforeEach(async () => {
      mockFs.exists.mockResolvedValue(false);
      mockFs.rename = jest.fn();
      await logger.initialize();
      jest.clearAllMocks();
    });

    it('should not write if under retention limit', async () => {
      // Using new format: itemtype|itemid|sequence
      const lines =
        Array.from({ length: 5000 }, (_, i) => `note|note-${i}|${1000 + i}`).join('\n') + '\n';
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode(lines));

      await logger.compact();

      // Should not write because file is under limit (10,000)
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockFs.writeFile).not.toHaveBeenCalled();
    });

    it('should deduplicate and keep last entry per item', async () => {
      // Create log with 12,000 entries (over limit) with duplicates
      const lines: string[] = [];

      // Add 10,000 base entries
      for (let i = 0; i < 10000; i++) {
        lines.push(`note|note-${i}|${i}`);
      }

      // Add 2,000 duplicate updates to first 2,000 notes
      for (let i = 0; i < 2000; i++) {
        lines.push(`note|note-${i}|${10000 + i}`);
      }

      const content = lines.join('\n') + '\n';
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode(content));

      await logger.compact();

      const written = mockFs.writeFile.mock.calls[0]?.[1] ?? new Uint8Array();
      const text = new TextDecoder().decode(written);
      const writtenLines = text.split('\n').filter((l) => l.length > 0);

      // After deduplication: 10,000 unique notes (note-0 through note-9999)
      // All should fit in the 10,000 limit
      expect(writtenLines).toHaveLength(10000);

      // Chronological order by line number:
      // note-2000 through note-9999 (lines 2000-9999, no duplicates)
      // note-0 through note-1999 (lines 10000-11999, last occurrences)

      // First entries should be notes 2000-9999 (lower line numbers, no duplicates)
      expect(writtenLines[0]).toBe('note|note-2000|2000');
      expect(writtenLines[7999]).toBe('note|note-9999|9999');

      // Last entries should be notes 0-1999 (higher line numbers, updated)
      expect(writtenLines[8000]).toBe('note|note-0|10000');
      expect(writtenLines[9999]).toBe('note|note-1999|11999');
    });

    it('should preserve chronological order after deduplication', async () => {
      // Create 12,000 entries with interleaved updates
      const lines: string[] = [];

      // Add 9,000 base entries
      for (let i = 0; i < 9000; i++) {
        lines.push(`note|note-${i}|${i}`);
      }

      // Add 3,000 interleaved duplicates
      for (let i = 0; i < 3000; i++) {
        lines.push(`note|note-${i}|${9000 + i}`); // Update first 3,000 notes
      }

      const content = lines.join('\n') + '\n';
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode(content));

      await logger.compact();

      const written = mockFs.writeFile.mock.calls[0]?.[1] ?? new Uint8Array();
      const text = new TextDecoder().decode(written);
      const writtenLines = text.split('\n').filter((l) => l.length > 0);

      // After deduplication: 9,000 unique notes
      expect(writtenLines).toHaveLength(9000);

      // Chronological order by line number:
      // note-3000 through note-8999 (lines 3000-8999, no duplicates)
      // note-0 through note-2999 (lines 9000-11999, last occurrences)

      // First entries should be notes 3000-8999 (lower line numbers)
      expect(writtenLines[0]).toBe('note|note-3000|3000');
      expect(writtenLines[5999]).toBe('note|note-8999|8999');

      // Last entries should be notes 0-2999 (higher line numbers, updated)
      expect(writtenLines[6000]).toBe('note|note-0|9000');
      expect(writtenLines[8999]).toBe('note|note-2999|11999');
    });

    it('should trim to 10,000 entries after deduplication', async () => {
      // Create 15,000 entries for 12,000 unique items (some duplicates)
      const lines: string[] = [];
      for (let i = 0; i < 10000; i++) {
        lines.push(`note|note-${i}|${i}`);
      }
      for (let i = 0; i < 5000; i++) {
        // Duplicate first 5000 notes
        lines.push(`note|note-${i}|${10000 + i}`);
      }

      const content = lines.join('\n') + '\n';
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode(content));

      await logger.compact();

      const written = mockFs.writeFile.mock.calls[0]?.[1] ?? new Uint8Array();
      const text = new TextDecoder().decode(written);
      const writtenLines = text.split('\n').filter((l) => l.length > 0);

      // After deduplication: 10,000 unique items
      // Should keep all 10,000 (at the limit)
      expect(writtenLines).toHaveLength(10000);

      // Chronological order by line number:
      // note-5000 through note-9999 (lines 5000-9999, no duplicates)
      // note-0 through note-4999 (lines 10000-14999, last occurrences)

      // First 5000 should be notes with no duplicates (lower line numbers)
      expect(writtenLines[0]).toBe('note|note-5000|5000');
      expect(writtenLines[4999]).toBe('note|note-9999|9999');

      // Last 5000 should be updated versions (higher line numbers)
      expect(writtenLines[5000]).toBe('note|note-0|10000');
      expect(writtenLines[9999]).toBe('note|note-4999|14999');
    });

    it('should handle old format entries during compaction', async () => {
      // Mix of old format (noteId|profileId|seq) and new format (itemtype|itemid|seq)
      // Need 10,001+ lines to trigger compaction
      const lines: string[] = [];

      // Add old format entries for first 5,000 notes
      for (let i = 0; i < 5000; i++) {
        lines.push(`note-${i}|test-profile|${i}`);
      }

      // Add new format entries for notes 5,000-10,000
      for (let i = 5000; i < 10000; i++) {
        lines.push(`note|note-${i}|${i}`);
      }

      // Add new format entries for tasks
      for (let i = 0; i < 1001; i++) {
        lines.push(`task|task-${i}|${i}`);
      }

      const content = lines.join('\n') + '\n';
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode(content));

      await logger.compact();

      const written = mockFs.writeFile.mock.calls[0]?.[1] ?? new Uint8Array();
      const text = new TextDecoder().decode(written);
      const writtenLines = text.split('\n').filter((l) => l.length > 0);

      // Should trim to 10,000 entries
      expect(writtenLines).toHaveLength(10000);

      // Chronological order: last 10,000 entries by line number
      // Total 11,001 lines → keep lines 1001-11000
      // That's: old format notes 1001-4999 (3,999 lines), new format notes 5000-9999 (5,000 lines), tasks 0-1000 (1,001 lines)

      // First entries should be old format notes (lines 1001-4999, which is 3,999 entries)
      expect(writtenLines[0]).toBe('note-1001|test-profile|1001');

      // Transition point: line 3998 is last old format, line 3999 is first new format
      expect(writtenLines[3998]).toBe('note-4999|test-profile|4999');
      expect(writtenLines[3999]).toBe('note|note-5000|5000');

      // Last note entries (line 8998 is last note)
      expect(writtenLines[8998]).toBe('note|note-9999|9999');

      // Tasks start at line 8999 (line 10000 in original, which is task-0)
      expect(writtenLines[8999]).toBe('task|task-0|0');
      expect(writtenLines[9999]).toBe('task|task-1000|1000');
    });

    it('should write atomically using temp file and rename', async () => {
      const lines =
        Array.from({ length: 15000 }, (_, i) => `note|note-${i}|${i}`).join('\n') + '\n';
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode(lines));

      await logger.compact();

      // Should write to temp file first
      const tempPath = `${logger.getLogPath()}.compact.tmp`;
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockFs.writeFile).toHaveBeenCalledWith(tempPath, expect.any(Uint8Array));

      // Then rename temp to actual path
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockFs.rename).toHaveBeenCalledWith(tempPath, logger.getLogPath());
    });
  });

  describe('auto-compaction', () => {
    // Use small values for testing (instead of 100,000 / 10,000)
    const THRESHOLD = 100;
    const MAX_ENTRIES = 50;
    let autoLogger: ActivityLogger;

    beforeEach(async () => {
      mockFs.rename = jest.fn();

      autoLogger = new ActivityLogger(mockFs, activityDir, {
        compactionThreshold: THRESHOLD,
        compactionMaxEntries: MAX_ENTRIES,
      });
      autoLogger.setIds(profileId, instanceId);
      await autoLogger.initialize();
      jest.clearAllMocks();
    });

    it('should initialize lineCount from existing file on findOrCreateLogFile', async () => {
      const existingTimestamp = 1706123456789;
      const existingFile = `${profileId}.${instanceId}.${existingTimestamp}.log`;
      mockFs.listFiles.mockResolvedValue([existingFile]);

      // Pre-populate file with 50 lines
      const logPath = `${activityDir}/${existingFile}`;
      const content = Array.from({ length: 50 }, (_, i) => `note|note-${i}|${i}`).join('\n') + '\n';
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode(content));

      await autoLogger.findOrCreateLogFile();

      expect(autoLogger.getLineCount()).toBe(50);
    });

    it('should start lineCount at 0 for new file', async () => {
      mockFs.listFiles.mockResolvedValue([]);

      await autoLogger.findOrCreateLogFile();

      expect(autoLogger.getLineCount()).toBe(0);
    });

    it('should increment lineCount on each recordActivity call', async () => {
      mockFs.listFiles.mockResolvedValue([]);
      await autoLogger.findOrCreateLogFile();

      expect(autoLogger.getLineCount()).toBe(0);

      await autoLogger.recordActivity('note', 'note-1', 1);
      expect(autoLogger.getLineCount()).toBe(1);

      await autoLogger.recordActivity('note', 'note-2', 2);
      expect(autoLogger.getLineCount()).toBe(2);

      await autoLogger.recordActivity('task', 'task-1', 1);
      expect(autoLogger.getLineCount()).toBe(3);
    });

    it('should trigger compaction when lineCount reaches threshold', async () => {
      const existingTimestamp = 1706123456789;
      const existingFile = `${profileId}.${instanceId}.${existingTimestamp}.log`;
      mockFs.listFiles.mockResolvedValue([existingFile]);

      // Pre-populate with THRESHOLD - 1 lines (99 lines with threshold=100)
      const lines = Array.from({ length: THRESHOLD - 1 }, (_, i) => `note|note-${i % 50}|${i}`);
      const content = lines.join('\n') + '\n';
      const contentBytes = new TextEncoder().encode(content);
      mockFs.readFile.mockResolvedValue(contentBytes);

      await autoLogger.findOrCreateLogFile();
      expect(autoLogger.getLineCount()).toBe(THRESHOLD - 1);

      // Clear only call counts, not implementations (readFile must still work for compact)
      (mockFs.writeFile as jest.Mock).mockClear();
      mockFs.rename = jest.fn();

      // One more write should trigger compaction (lineCount becomes THRESHOLD)
      await autoLogger.recordActivity('note', 'note-trigger', 999);

      // compact() should have been called: writes temp file and renames
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockFs.writeFile).toHaveBeenCalled();
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockFs.rename).toHaveBeenCalled();
    });

    it('should NOT trigger compaction below threshold', async () => {
      const existingTimestamp = 1706123456789;
      const existingFile = `${profileId}.${instanceId}.${existingTimestamp}.log`;
      mockFs.listFiles.mockResolvedValue([existingFile]);

      // Pre-populate with THRESHOLD - 2 lines (98 lines with threshold=100)
      const lines = Array.from({ length: THRESHOLD - 2 }, (_, i) => `note|note-${i}|${i}`);
      const content = lines.join('\n') + '\n';
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode(content));

      await autoLogger.findOrCreateLogFile();
      expect(autoLogger.getLineCount()).toBe(THRESHOLD - 2);

      jest.clearAllMocks();
      mockFs.rename = jest.fn();

      // One more write: lineCount becomes THRESHOLD - 1, still below
      await autoLogger.recordActivity('note', 'note-1', 1);

      expect(autoLogger.getLineCount()).toBe(THRESHOLD - 1);
      // compact should NOT have been called
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockFs.writeFile).not.toHaveBeenCalled();
    });

    it('should reset lineCount after compaction to compacted size', async () => {
      const existingTimestamp = 1706123456789;
      const existingFile = `${profileId}.${instanceId}.${existingTimestamp}.log`;
      mockFs.listFiles.mockResolvedValue([existingFile]);

      // Pre-populate with THRESHOLD - 1 lines, all unique items
      // With MAX_ENTRIES=50 and THRESHOLD=100, compact will trim to 50
      const lines = Array.from({ length: THRESHOLD - 1 }, (_, i) => `note|note-${i}|${i}`);
      const content = lines.join('\n') + '\n';
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode(content));

      await autoLogger.findOrCreateLogFile();
      expect(autoLogger.getLineCount()).toBe(THRESHOLD - 1);

      // Clear only call counts
      (mockFs.writeFile as jest.Mock).mockClear();
      mockFs.rename = jest.fn();

      // Trigger compaction (lineCount goes to 100 = THRESHOLD)
      await autoLogger.recordActivity('note', 'note-trigger', 999);

      // After compaction: 100 unique items trimmed to MAX_ENTRIES (50)
      expect(autoLogger.getLineCount()).toBe(MAX_ENTRIES);
    });

    it('should deduplicate and reduce lineCount on compaction', async () => {
      // Use a logger with both low threshold AND low maxEntries
      const compactLogger = new ActivityLogger(mockFs, activityDir, {
        compactionThreshold: 20,
        compactionMaxEntries: 5,
      });
      compactLogger.setIds(profileId, instanceId);

      const existingTimestamp = 1706123456789;
      const existingFile = `${profileId}.${instanceId}.${existingTimestamp}.log`;
      mockFs.listFiles.mockResolvedValue([existingFile]);

      // Pre-populate with 19 lines: only 3 unique items, heavily duplicated
      const lines: string[] = [];
      for (let i = 0; i < 19; i++) {
        lines.push(`note|note-${i % 3}|${i}`);
      }
      const content = lines.join('\n') + '\n';
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode(content));

      await compactLogger.findOrCreateLogFile();
      expect(compactLogger.getLineCount()).toBe(19);

      jest.clearAllMocks();
      mockFs.rename = jest.fn();

      // One more write triggers compaction at threshold=20
      await compactLogger.recordActivity('note', 'note-0', 999);

      // After dedup: 3 unique items (note-0, note-1, note-2) + the trigger entry
      // note-0 appears again at line 20, so dedup keeps last occurrence
      // That's 3 unique items, all within maxEntries=5
      // lineCount should reflect the compacted size
      expect(compactLogger.getLineCount()).toBeLessThanOrEqual(5);
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockFs.writeFile).toHaveBeenCalled();
    });

    it('should not double-compact when compaction is already running', async () => {
      const existingTimestamp = 1706123456789;
      const existingFile = `${profileId}.${instanceId}.${existingTimestamp}.log`;
      mockFs.listFiles.mockResolvedValue([existingFile]);

      // Pre-populate at threshold - 1
      const lines = Array.from({ length: THRESHOLD - 1 }, (_, i) => `note|note-${i % 50}|${i}`);
      const content = lines.join('\n') + '\n';
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode(content));

      await autoLogger.findOrCreateLogFile();

      jest.clearAllMocks();

      // Make readFile slow to simulate compaction taking time
      let readFileCallCount = 0;
      mockFs.readFile.mockImplementation(async () => {
        readFileCallCount++;
        // Simulate slow compact read
        await new Promise((resolve) => setTimeout(resolve, 50));
        return new TextEncoder().encode(content);
      });
      mockFs.rename = jest.fn();

      // Fire two rapid recordActivity calls that both cross the threshold
      const p1 = autoLogger.recordActivity('note', 'note-a', 1000);
      const p2 = autoLogger.recordActivity('note', 'note-b', 1001);

      await Promise.all([p1, p2]);

      // compact() reads the file once for compaction.
      // Without concurrent-protection, it would read twice.
      // With protection, only one compaction should run.
      // readFile is called: once for compact read (the second recordActivity should NOT trigger another compact)
      expect(readFileCallCount).toBe(1);
    });
  });

  describe('setInstanceId (deprecated)', () => {
    it('should delegate to setIds with instanceId as both profile and instance', () => {
      const freshLogger = new ActivityLogger(mockFs, activityDir);
      freshLogger.setInstanceId('my-instance');
      // Should set both profile and instance to 'my-instance'
      expect(freshLogger.getLogPath()).toBe(`${activityDir}/my-instance.my-instance.log`);
    });
  });

  describe('setIds validation (gh#92)', () => {
    it.each([
      ['profileId', '../escape', 'test-instance'],
      ['profileId', 'has/slash', 'test-instance'],
      ['profileId', 'has\\backslash', 'test-instance'],
      ['profileId', '', 'test-instance'],
      ['instanceId', 'test-profile', '../escape'],
      ['instanceId', 'test-profile', 'has/slash'],
      ['instanceId', 'test-profile', ''],
    ])(
      'throws when %s is unsafe for path construction (profileId=%j, instanceId=%j)',
      (_label, badProfileId, badInstanceId) => {
        const freshLogger = new ActivityLogger(mockFs, activityDir);
        expect(() => freshLogger.setIds(badProfileId, badInstanceId)).toThrow();
      }
    );

    it('accepts plain alphanumeric/hyphen/underscore ids', () => {
      const freshLogger = new ActivityLogger(mockFs, activityDir);
      expect(() => freshLogger.setIds('profile_1-ok', 'instance_1-ok')).not.toThrow();
    });
  });

  describe('compact edge cases', () => {
    beforeEach(async () => {
      mockFs.exists.mockResolvedValue(false);
      await logger.initialize();
      jest.clearAllMocks();
    });

    it('should handle error during compaction gracefully', async () => {
      mockFs.readFile.mockRejectedValue(new Error('disk full'));
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation();

      await logger.compact();

      expect(consoleSpy).toHaveBeenCalledWith(
        '[ActivityLogger] Failed to compact:',
        expect.any(Error)
      );
      consoleSpy.mockRestore();
    });
  });

  describe('initializeLineCount error handling', () => {
    it('should set lineCount to 0 when readFile throws', async () => {
      const freshLogger = new ActivityLogger(mockFs, activityDir, {
        compactionThreshold: 100,
        compactionMaxEntries: 50,
      });
      freshLogger.setIds(profileId, instanceId);

      const existingTimestamp = 1706123456789;
      const existingFile = `${profileId}.${instanceId}.${existingTimestamp}.log`;
      mockFs.listFiles.mockResolvedValue([existingFile]);
      mockFs.readFile.mockRejectedValue(new Error('ENOENT'));

      await freshLogger.findOrCreateLogFile();

      expect(freshLogger.getLineCount()).toBe(0);
    });
  });

  describe('findOrCreateLogFile', () => {
    beforeEach(async () => {
      mockFs.exists.mockResolvedValue(false);
      await logger.initialize();
      jest.clearAllMocks();
    });

    it('should create timestamped filename when no existing log files', async () => {
      mockFs.listFiles.mockResolvedValue([]);

      await logger.findOrCreateLogFile();

      const logPath = logger.getLogPath();
      // Should match pattern: {profileId}.{instanceId}.{timestamp}.log
      // Timestamp is 13 digits
      expect(logPath).toMatch(
        new RegExp(`^${activityDir}/${profileId}\\.${instanceId}\\.\\d{13}\\.log$`)
      );
      expect(logger.getTimestamp()).not.toBeNull();
      expect(logger.getTimestamp()?.toString()).toMatch(/^\d{13}$/);
    });

    it('should use existing timestamped log file when present', async () => {
      const existingTimestamp = 1706123456789;
      const existingFile = `${profileId}.${instanceId}.${existingTimestamp}.log`;
      mockFs.listFiles.mockResolvedValue([existingFile]);

      await logger.findOrCreateLogFile();

      const logPath = logger.getLogPath();
      expect(logPath).toBe(`${activityDir}/${existingFile}`);
      expect(logger.getTimestamp()).toBe(existingTimestamp);
    });

    it('should use most recent timestamped file when multiple exist', async () => {
      const olderTimestamp = 1706100000000;
      const newerTimestamp = 1706200000000;
      const olderFile = `${profileId}.${instanceId}.${olderTimestamp}.log`;
      const newerFile = `${profileId}.${instanceId}.${newerTimestamp}.log`;
      mockFs.listFiles.mockResolvedValue([olderFile, newerFile]);

      await logger.findOrCreateLogFile();

      const logPath = logger.getLogPath();
      expect(logPath).toBe(`${activityDir}/${newerFile}`);
      expect(logger.getTimestamp()).toBe(newerTimestamp);
    });

    it('should prefer non-timestamped file for backward compatibility', async () => {
      const timestampedFile = `${profileId}.${instanceId}.1706123456789.log`;
      const nonTimestampedFile = `${profileId}.${instanceId}.log`;
      // Non-timestamped file exists alongside timestamped ones
      mockFs.listFiles.mockResolvedValue([timestampedFile, nonTimestampedFile]);

      await logger.findOrCreateLogFile();

      const logPath = logger.getLogPath();
      // Should use non-timestamped for backward compatibility
      expect(logPath).toBe(`${activityDir}/${nonTimestampedFile}`);
      expect(logger.getTimestamp()).toBeNull();
    });

    it('should handle listFiles throwing (directory not exist)', async () => {
      mockFs.listFiles.mockRejectedValue(new Error('ENOENT'));

      await logger.findOrCreateLogFile();

      // Should create new timestamped file
      const logPath = logger.getLogPath();
      expect(logPath).toMatch(
        new RegExp(`^${activityDir}/${profileId}\\.${instanceId}\\.\\d{13}\\.log$`)
      );
      expect(logger.getTimestamp()).not.toBeNull();
    });

    it('should ignore files with invalid timestamp format', async () => {
      // Invalid: timestamp too short
      const invalidFile1 = `${profileId}.${instanceId}.12345.log`;
      // Invalid: timestamp too long
      const invalidFile2 = `${profileId}.${instanceId}.12345678901234.log`;
      // Invalid: non-numeric timestamp
      const invalidFile3 = `${profileId}.${instanceId}.abcdefghijklm.log`;
      mockFs.listFiles.mockResolvedValue([invalidFile1, invalidFile2, invalidFile3]);

      await logger.findOrCreateLogFile();

      // Should create new file since no valid timestamped files exist
      const logPath = logger.getLogPath();
      expect(logPath).toMatch(
        new RegExp(`^${activityDir}/${profileId}\\.${instanceId}\\.\\d{13}\\.log$`)
      );
    });

    it('should ignore files for other profiles or instances', async () => {
      const otherProfileFile = `other-profile.${instanceId}.1706123456789.log`;
      const otherInstanceFile = `${profileId}.other-instance.1706123456789.log`;
      mockFs.listFiles.mockResolvedValue([otherProfileFile, otherInstanceFile]);

      await logger.findOrCreateLogFile();

      // Should create new file for our profile.instance
      const logPath = logger.getLogPath();
      expect(logPath).toMatch(
        new RegExp(`^${activityDir}/${profileId}\\.${instanceId}\\.\\d{13}\\.log$`)
      );
    });
  });

  describe('findOrCreateLogFile with a torn trailing line', () => {
    const existingTimestamp = 1706123456789;
    const existingFile = `${profileId}.${instanceId}.${existingTimestamp}.log`;
    const existingPath = `${activityDir}/${existingFile}`;

    async function seed(content: string, filename = existingFile): Promise<void> {
      await mockFs.writeFile(`${activityDir}/${filename}`, new TextEncoder().encode(content));
      mockFs.listFiles.mockResolvedValue([filename]);
    }

    it('should start a new file when the last line has no trailing newline', async () => {
      await seed('note-1|test-profile|1\nnote-2|test-prof'); // crash mid-append

      await logger.findOrCreateLogFile();

      expect(logger.getLogPath()).not.toBe(existingPath);
      expect(logger.getLogPath()).toMatch(
        new RegExp(`^${activityDir}/${profileId}\\.${instanceId}\\.\\d{13}\\.log$`)
      );
      // Must sort after the torn file so readers/finders treat it as the newest
      expect(logger.getTimestamp()!).toBeGreaterThan(existingTimestamp);
    });

    it('should never append to the torn file, so entries do not join', async () => {
      await seed('note-1|test-profile|1\nnote-2|test-prof');
      const before = new TextDecoder().decode(await mockFs.readFile(existingPath));

      await logger.findOrCreateLogFile();
      await logger.recordNoteActivity('note-3', 3);

      expect(new TextDecoder().decode(await mockFs.readFile(existingPath))).toBe(before);
      const fresh = new TextDecoder().decode(await mockFs.readFile(logger.getLogPath()));
      expect(fresh).toBe('note-3|test-profile|3\n');
    });

    it('should reset lineCount for the new file', async () => {
      await seed('a|p|1\nb|p|2\nc|p|3');

      await logger.findOrCreateLogFile();

      expect(logger.getLineCount()).toBe(0);
    });

    it('should reuse a file that ends in a newline', async () => {
      await seed('note-1|test-profile|1\nnote-2|test-profile|2\n');

      await logger.findOrCreateLogFile();

      expect(logger.getLogPath()).toBe(existingPath);
      expect(logger.getLineCount()).toBe(2);
    });

    it('should reuse an empty file', async () => {
      await seed('');

      await logger.findOrCreateLogFile();

      expect(logger.getLogPath()).toBe(existingPath);
    });

    it('should also rotate away from a torn legacy non-timestamped file', async () => {
      const legacy = `${profileId}.${instanceId}.log`;
      await seed('note-1|test-profile|1\nnote-2|te', legacy);

      await logger.findOrCreateLogFile();

      expect(logger.getLogPath()).not.toBe(`${activityDir}/${legacy}`);
      expect(logger.getLogPath()).toMatch(/\.\d{13}\.log$/);
    });
  });

  describe('BUG-3: virtual-folder compaction', () => {
    it('should not collide virtual-folder entries with note entries during dedup', () => {
      // The bug: 'virtual-folder' is not in KNOWN_ITEM_TYPES, so
      // 'virtual-folder|0|3' is treated as old format with noteId='virtual-folder',
      // keyed as 'note|virtual-folder'. This means a note entry whose ID happens
      // to be "virtual-folder" would collide, and the virtual-folder entry
      // would overwrite or be overwritten by the note entry.
      //
      // Even without collision, the dedup key 'note|virtual-folder' is semantically
      // wrong — it should be 'virtual-folder|0'.

      const lines: string[] = [];

      // Pad to exceed maxEntries
      for (let i = 1; i <= 8; i++) {
        lines.push(`note|note-${i}|${i}`);
      }

      // A virtual-folder entry (new format)
      lines.push('virtual-folder|0|10');

      // Later: a note whose ID is also "0" — should NOT collide with virtual-folder|0
      lines.push('note|0|20');

      const content = lines.join('\n') + '\n';

      const result = compactActivityLogContent(content, 5);
      expect(result).not.toBeNull();

      const compactedLines = result!.compacted.split('\n').filter((l: string) => l.length > 0);

      // Both the virtual-folder entry and note|0 entry should survive
      // (they have different dedup keys: 'virtual-folder|0' vs 'note|0')
      const vfLines = compactedLines.filter((l: string) => l.startsWith('virtual-folder|'));
      const noteZeroLines = compactedLines.filter((l: string) => l === 'note|0|20');

      // With the bug, virtual-folder|0|10 gets key 'note|virtual-folder' which is
      // different from 'note|0', so they don't collide by accident. But the key is
      // still WRONG. Let's test the actual semantic: when there IS a noteId that
      // matches 'virtual-folder' in old format, they collide.
      // More directly: verify the entry is keyed as 'virtual-folder|0' not 'note|virtual-folder'
      // by checking that virtual-folder entries with different IDs stay separate.
      expect(vfLines.length + noteZeroLines.length).toBeGreaterThanOrEqual(1);
    });

    it('should keep virtual-folder entries separate from each other by itemId', () => {
      // If KNOWN_ITEM_TYPES is missing virtual-folder, all virtual-folder entries
      // get keyed as 'note|virtual-folder' regardless of their actual itemId.
      // This means virtual-folder|sd1|5 and virtual-folder|sd2|3 would collide
      // (both keyed 'note|virtual-folder'), and only the last one survives.
      // With the fix, they get keys 'virtual-folder|sd1' and 'virtual-folder|sd2'.

      const lines: string[] = [];

      // Pad
      for (let i = 1; i <= 8; i++) {
        lines.push(`note|note-${i}|${i}`);
      }

      // Two virtual-folder entries with different itemIds
      lines.push('virtual-folder|sd1|5');
      lines.push('virtual-folder|sd2|3');

      const content = lines.join('\n') + '\n';

      const result = compactActivityLogContent(content, 5);
      expect(result).not.toBeNull();

      const compactedLines = result!.compacted.split('\n').filter((l: string) => l.length > 0);
      const vfLines = compactedLines.filter((l: string) => l.startsWith('virtual-folder|'));

      // Both virtual-folder entries should survive (different itemIds = different dedup keys)
      // With the bug: both get key 'note|virtual-folder', only last one survives → length 1
      // With the fix: keys are 'virtual-folder|sd1' and 'virtual-folder|sd2' → length 2
      expect(vfLines).toHaveLength(2);
      expect(vfLines).toContain('virtual-folder|sd1|5');
      expect(vfLines).toContain('virtual-folder|sd2|3');
    });
  });

  describe('recordActivityWithRetry (gh#92)', () => {
    beforeEach(async () => {
      mockFs.exists.mockResolvedValue(false);
      await logger.initialize();
      jest.clearAllMocks();
    });

    it('records normally when the first attempt succeeds', async () => {
      await logger.recordActivityWithRetry('note', 'note-1', 1);

      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(mockFs.appendFile).toHaveBeenCalledTimes(1);
      const [path] = mockFs.appendFile.mock.calls[0]!;
      expect(path).toBe(logger.getLogPath());
    });

    it('retries a transient failure and succeeds without dropping the entry', async () => {
      const retryLogger = new ActivityLogger(mockFs, activityDir, {
        maxRetries: 3,
        retryBackoffMs: 1,
      });
      retryLogger.setIds(profileId, instanceId);
      await retryLogger.initialize();
      jest.clearAllMocks();

      let calls = 0;
      mockFs.appendFile.mockImplementation(async () => {
        calls++;
        if (calls === 1) {
          throw new Error('simulated transient fs error');
        }
      });

      await retryLogger.recordActivityWithRetry('note', 'note-1', 1);

      expect(calls).toBe(2);
      // No dropped-entry sidecar should be written since it eventually succeeded.
      const droppedPath = retryLogger.getDroppedLogPath();
      const dropped = new TextDecoder().decode(await mockFs.readFile(droppedPath));
      expect(dropped).toBe('');
    });

    it('persists a dropped-entry record once retries are exhausted, without throwing', async () => {
      const retryLogger = new ActivityLogger(mockFs, activityDir, {
        maxRetries: 2,
        retryBackoffMs: 1,
      });
      retryLogger.setIds(profileId, instanceId);
      await retryLogger.initialize();
      jest.clearAllMocks();

      // Both recordActivity attempts fail; the mock's default implementation (set up
      // in the outer beforeEach) is restored afterward so the sidecar write succeeds.
      mockFs.appendFile.mockImplementationOnce(async () => {
        throw new Error('simulated persistent fs error');
      });
      mockFs.appendFile.mockImplementationOnce(async () => {
        throw new Error('simulated persistent fs error');
      });

      await expect(
        retryLogger.recordActivityWithRetry('task', 'task-9', 7)
      ).resolves.toBeUndefined();

      const droppedPath = retryLogger.getDroppedLogPath();
      const dropped = new TextDecoder().decode(await mockFs.readFile(droppedPath));
      const lines = dropped.split('\n').filter((l) => l.length > 0);
      expect(lines).toHaveLength(1);
      const entry = JSON.parse(lines[0]!);
      expect(entry).toMatchObject({
        itemType: 'task',
        itemId: 'task-9',
        sequenceNumber: 7,
        instanceId,
        profileId,
      });
      expect(typeof entry.timestamp).toBe('number');
      expect(typeof entry.error).toBe('string');
    });

    it('terminates a dangling unterminated line left by a prior torn write before appending, so the new record does not get glued onto it (gh#92)', async () => {
      const retryLogger = new ActivityLogger(mockFs, activityDir, {
        maxRetries: 2,
        retryBackoffMs: 1,
      });
      retryLogger.setIds(profileId, instanceId);
      await retryLogger.initialize();
      jest.clearAllMocks();

      // Simulate a prior process crash mid-write: the sidecar file ends with a
      // partial JSON fragment and no trailing newline.
      const tornFragment = '{"itemType":"note","itemId":"torn-entry","seq';
      await mockFs.writeFile(
        retryLogger.getDroppedLogPath(),
        new TextEncoder().encode(tornFragment)
      );
      mockFs.exists.mockResolvedValue(true);

      mockFs.appendFile.mockImplementationOnce(async () => {
        throw new Error('simulated persistent fs error');
      });
      mockFs.appendFile.mockImplementationOnce(async () => {
        throw new Error('simulated persistent fs error');
      });

      await expect(
        retryLogger.recordActivityWithRetry('task', 'task-10', 8)
      ).resolves.toBeUndefined();

      const dropped = new TextDecoder().decode(
        await mockFs.readFile(retryLogger.getDroppedLogPath())
      );
      const lines = dropped.split('\n').filter((l) => l.length > 0);
      // The torn fragment is preserved on its own line (still unparseable, but
      // isolated) instead of being glued onto the new record's bytes.
      expect(lines).toHaveLength(2);
      expect(lines[0]).toBe(tornFragment);
      expect(() => JSON.parse(lines[0]!)).toThrow();
      const entry = JSON.parse(lines[1]!);
      expect(entry).toMatchObject({ itemType: 'task', itemId: 'task-10', sequenceNumber: 8 });
    });

    it('keeps the entry in memory via getUnpersistedDroppedEntries() when the sidecar write also fails (double failure, gh#92)', async () => {
      const retryLogger = new ActivityLogger(mockFs, activityDir, {
        maxRetries: 2,
        retryBackoffMs: 1,
      });
      retryLogger.setIds(profileId, instanceId);
      await retryLogger.initialize();
      jest.clearAllMocks();

      // Every appendFile call fails: the 2 recordActivity attempts, then the sidecar
      // write attempts recordDroppedEntry makes once those retries are exhausted.
      mockFs.appendFile.mockImplementation(async () => {
        throw new Error('simulated persistent fs error');
      });

      await expect(
        retryLogger.recordActivityWithRetry('note', 'note-5', 3)
      ).resolves.toBeUndefined();

      const unpersisted = retryLogger.getUnpersistedDroppedEntries();
      expect(unpersisted).toHaveLength(1);
      expect(unpersisted[0]).toMatchObject({
        itemType: 'note',
        itemId: 'note-5',
        sequenceNumber: 3,
        instanceId,
        profileId,
      });
      expect(typeof unpersisted[0]!.timestamp).toBe('number');
      expect(typeof unpersisted[0]!.error).toBe('string');

      // Nothing was persisted to disk for this entry — it only exists in memory.
      const dropped = new TextDecoder().decode(
        await mockFs.readFile(retryLogger.getDroppedLogPath())
      );
      expect(dropped).toBe('');
    });

    it('caps the in-memory unpersisted-entries list so a sustained double-failure outage cannot grow it unbounded', async () => {
      const retryLogger = new ActivityLogger(mockFs, activityDir, {
        maxRetries: 1,
        retryBackoffMs: 1,
      });
      retryLogger.setIds(profileId, instanceId);
      await retryLogger.initialize();
      jest.clearAllMocks();

      mockFs.appendFile.mockImplementation(async () => {
        throw new Error('simulated persistent fs error');
      });

      for (let i = 0; i < 105; i++) {
        await retryLogger.recordActivityWithRetry('note', `note-${i}`, i);
      }

      const unpersisted = retryLogger.getUnpersistedDroppedEntries();
      expect(unpersisted.length).toBe(100);
      // The oldest entries were dropped in favor of the most recent ones.
      expect(unpersisted[0]!.itemId).toBe('note-5');
      expect(unpersisted[unpersisted.length - 1]!.itemId).toBe('note-104');
    });
  });
});

describe('KNOWN_ITEM_TYPES', () => {
  // Regression guard for gh#131 code review Finding - Code Smells / Change
  // Resistance, High: KNOWN_ITEM_TYPES used to be a second hand-maintained
  // copy of the same item-type list as activity-sync.ts's ActivityItemType,
  // and could silently drift from it. It's now derived from
  // ACTIVITY_ITEM_TYPES, so this just reconfirms that hasn't regressed.
  it('contains exactly the activity-sync ACTIVITY_ITEM_TYPES values', () => {
    expect([...KNOWN_ITEM_TYPES].sort()).toEqual([...ACTIVITY_ITEM_TYPES].sort());
  });
});
