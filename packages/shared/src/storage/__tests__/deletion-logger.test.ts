/**
 * Deletion Logger Tests
 */

import { DeletionLogger } from '../deletion-logger.js';
import { FileSystemAdapter } from '../types.js';

describe('DeletionLogger', () => {
  let mockFs: jest.Mocked<FileSystemAdapter>;
  let logger: DeletionLogger;
  const deletionDir = '/test/deleted';
  const profileId = 'test-profile';
  const instanceId = 'test-instance';

  beforeEach(() => {
    mockFs = {
      readFile: jest.fn(),
      writeFile: jest.fn(),
      appendFile: jest.fn(),
      listFiles: jest.fn(),
      mkdir: jest.fn(),
      exists: jest.fn(),
      joinPath: jest.fn((...parts) => parts.join('/')),
    } as jest.Mocked<FileSystemAdapter>;

    logger = new DeletionLogger(mockFs, deletionDir);
    logger.setIds(profileId, instanceId);
  });

  describe('initialize', () => {
    it('should create deletion directory', async () => {
      await logger.initialize();

      expect(mockFs.mkdir).toHaveBeenCalledWith(deletionDir);
    });
  });

  describe('recordDeletion', () => {
    it('should append deletion entry to log file', async () => {
      const noteId = 'note-123';

      await logger.recordDeletion(noteId);

      expect(mockFs.appendFile).toHaveBeenCalledWith(
        `${deletionDir}/${profileId}.${instanceId}.log`,
        expect.any(Uint8Array)
      );

      // Verify content format: noteId|timestamp\n
      const writtenData = mockFs.appendFile.mock.calls[0]?.[1] as Uint8Array;
      const writtenText = new TextDecoder().decode(writtenData);
      expect(writtenText).toMatch(/^note-123\|\d+\n$/);
    });

    it('should fall back to writeFile when appendFile fails (file does not exist)', async () => {
      mockFs.appendFile.mockRejectedValueOnce(new Error('ENOENT'));

      await logger.recordDeletion('note-200');

      expect(mockFs.writeFile).toHaveBeenCalledWith(
        `${deletionDir}/${profileId}.${instanceId}.log`,
        expect.any(Uint8Array)
      );

      const writtenData = mockFs.writeFile.mock.calls[0]?.[1] as Uint8Array;
      const writtenText = new TextDecoder().decode(writtenData);
      expect(writtenText).toMatch(/note-200\|\d+\n$/);
    });

    it('should include timestamp in deletion entry', async () => {
      const beforeTimestamp = Date.now();
      await logger.recordDeletion('note-123');
      const afterTimestamp = Date.now();

      const writtenData = mockFs.appendFile.mock.calls[0]?.[1] as Uint8Array;
      const writtenText = new TextDecoder().decode(writtenData);
      const [, timestampStr] = writtenText.trim().split('|');
      const timestamp = parseInt(timestampStr ?? '0', 10);

      expect(timestamp).toBeGreaterThanOrEqual(beforeTimestamp);
      expect(timestamp).toBeLessThanOrEqual(afterTimestamp);
    });
  });

  describe('getLogPath', () => {
    it('should return correct log path', () => {
      expect(logger.getLogPath()).toBe(`${deletionDir}/${profileId}.${instanceId}.log`);
    });
  });

  describe('getDeletionDir', () => {
    it('should return deletion directory', () => {
      expect(logger.getDeletionDir()).toBe(deletionDir);
    });
  });

  describe('recordDeletionWithVectorClock (Phase 2 new format)', () => {
    it('should record deletion with vector clock in new format', async () => {
      const itemType = 'note';
      const itemId = 'note-123';
      const timestamp = 1700000000000;
      const vectorClock = { 'desktop-1': 42, 'ios-1': 17 };

      await logger.recordDeletionWithVectorClock(itemType, itemId, timestamp, vectorClock);

      expect(mockFs.appendFile).toHaveBeenCalledWith(
        `${deletionDir}/${profileId}.${instanceId}.log`,
        expect.any(Uint8Array)
      );

      // Verify content format: itemtype|itemid|timestamp|vectorclock\n
      const writtenData = mockFs.appendFile.mock.calls[0]?.[1] as Uint8Array;
      const writtenText = new TextDecoder().decode(writtenData);
      expect(writtenText).toBe('note|note-123|1700000000000|{"desktop-1":42,"ios-1":17}\n');
    });

    it('should record task deletion', async () => {
      const itemType = 'task';
      const itemId = 'task-456';
      const timestamp = 1700000000000;
      const vectorClock = { 'desktop-1': 100 };

      await logger.recordDeletionWithVectorClock(itemType, itemId, timestamp, vectorClock);

      const writtenData = mockFs.appendFile.mock.calls[0]?.[1] as Uint8Array;
      const writtenText = new TextDecoder().decode(writtenData);
      expect(writtenText).toBe('task|task-456|1700000000000|{"desktop-1":100}\n');
    });

    it('should handle empty vector clock', async () => {
      const itemType = 'note';
      const itemId = 'note-789';
      const timestamp = 1700000000000;
      const vectorClock = {}; // Empty clock

      await logger.recordDeletionWithVectorClock(itemType, itemId, timestamp, vectorClock);

      const writtenData = mockFs.appendFile.mock.calls[0]?.[1] as Uint8Array;
      const writtenText = new TextDecoder().decode(writtenData);
      expect(writtenText).toBe('note|note-789|1700000000000|{}\n');
    });

    it('should handle vector clock with multiple instances', async () => {
      const itemType = 'note';
      const itemId = 'note-multi';
      const timestamp = 1700000000000;
      const vectorClock = {
        'desktop-1': 42,
        'ios-1': 17,
        'web-1': 99,
        'desktop-2': 5,
      };

      await logger.recordDeletionWithVectorClock(itemType, itemId, timestamp, vectorClock);

      const writtenData = mockFs.appendFile.mock.calls[0]?.[1] as Uint8Array;
      const writtenText = new TextDecoder().decode(writtenData);
      // JSON.stringify order is not guaranteed, so parse and compare
      const parts = writtenText.trim().split('|');
      expect(parts[0]).toBe('note');
      expect(parts[1]).toBe('note-multi');
      expect(parts[2]).toBe('1700000000000');

      const vcJson = parts[3];
      const parsedVc = JSON.parse(vcJson ?? '{}');
      expect(parsedVc).toEqual(vectorClock);
    });

    it('should append new format entry to existing log via appendFile', async () => {
      const itemType = 'note';
      const itemId = 'note-300';
      const timestamp = 1700000002000;
      const vectorClock = { 'desktop-1': 50 };

      await logger.recordDeletionWithVectorClock(itemType, itemId, timestamp, vectorClock);

      // appendFile only writes the new entry, not the whole file
      const writtenData = mockFs.appendFile.mock.calls[0]?.[1] as Uint8Array;
      const writtenText = new TextDecoder().decode(writtenData);
      expect(writtenText).toBe('note|note-300|1700000002000|{"desktop-1":50}\n');
    });

    it('should parse deletion entry format correctly', async () => {
      const itemType = 'task';
      const itemId = 'task-xyz';
      const timestamp = 1234567890123;
      const vectorClock = { 'instance-abc': 999 };

      await logger.recordDeletionWithVectorClock(itemType, itemId, timestamp, vectorClock);

      const writtenData = mockFs.appendFile.mock.calls[0]?.[1] as Uint8Array;
      const writtenText = new TextDecoder().decode(writtenData).trim();

      // Parse the line
      const parts = writtenText.split('|');
      expect(parts).toHaveLength(4);
      expect(parts[0]).toBe(itemType);
      expect(parts[1]).toBe(itemId);
      expect(parts[2]).toBe(timestamp.toString());

      // Parse vector clock JSON
      const parsedVc = JSON.parse(parts[3] ?? '{}');
      expect(parsedVc).toEqual(vectorClock);
    });
  });
});
