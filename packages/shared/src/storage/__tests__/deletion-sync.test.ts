/**
 * Deletion Sync Tests
 */

import { DeletionSync, DeletionSyncCallbacks } from '../deletion-sync.js';
import { FileSystemAdapter } from '../types.js';

describe('DeletionSync', () => {
  let mockFs: jest.Mocked<FileSystemAdapter>;
  let mockCallbacks: jest.Mocked<DeletionSyncCallbacks>;
  let sync: DeletionSync;
  const deletionDir = '/test/deleted';
  const instanceId = 'test-instance';

  beforeEach(() => {
    mockFs = {
      readFile: jest.fn(),
      writeFile: jest.fn(),
      listFiles: jest.fn(),
      mkdir: jest.fn(),
      exists: jest.fn(),
      joinPath: jest.fn((...parts) => parts.join('/')),
    } as jest.Mocked<FileSystemAdapter>;

    mockCallbacks = {
      processRemoteDeletion: jest.fn().mockResolvedValue(true),
      checkItemExists: jest.fn().mockResolvedValue(true),
      getItemVectorClock: jest.fn().mockResolvedValue(null),
    } as jest.Mocked<DeletionSyncCallbacks>;

    sync = new DeletionSync(mockFs, instanceId, deletionDir, mockCallbacks);

    // By default, return empty list for the legacy 'deletion' directory
    // Tests that need specific behavior for both dirs should override this
    mockFs.listFiles.mockImplementation(async (dir: string) => {
      if (dir.includes('deletion')) return []; // Legacy dir empty by default
      return []; // Default empty
    });
  });

  describe('syncFromOtherInstances', () => {
    it('should skip own instance log file', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['test-instance.log', 'other-instance.log'];
        return []; // Empty for legacy dir
      });
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note-1|1700000000000\n'));

      await sync.syncFromOtherInstances();

      // Should only read the other instance's file
      expect(mockFs.readFile).toHaveBeenCalledTimes(1);
      expect(mockFs.readFile).toHaveBeenCalledWith('/test/deleted/other-instance.log');
    });

    it('should skip non-log files', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['test-instance.log', 'readme.txt'];
        return []; // Empty for legacy dir
      });

      await sync.syncFromOtherInstances();

      expect(mockFs.readFile).not.toHaveBeenCalled();
    });

    it('should process deletions from other instances', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return []; // Empty for legacy dir
      });
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode('note-1|1700000000000\nnote-2|1700000001000\n')
      );

      const deleted = await sync.syncFromOtherInstances();

      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('note', 'note-1');
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('note', 'note-2');
      expect(deleted.has('note-1')).toBe(true);
      expect(deleted.has('note-2')).toBe(true);
    });

    it('should not reprocess already-processed deletions', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode('note-1|1700000000000\nnote-2|1700000001000\n')
      );

      // First sync
      await sync.syncFromOtherInstances();
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledTimes(2);

      jest.clearAllMocks();

      // Second sync with same content
      await sync.syncFromOtherInstances();
      expect(mockCallbacks.processRemoteDeletion).not.toHaveBeenCalled();
    });

    it('should skip notes that no longer exist locally', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note-1|1700000000000\n'));

      // Note already deleted locally
      (mockCallbacks.checkItemExists as jest.Mock).mockResolvedValue(false);

      await sync.syncFromOtherInstances();

      // Should not call processRemoteDeletion since note is already gone
      expect(mockCallbacks.processRemoteDeletion).not.toHaveBeenCalled();
    });

    it('should handle empty log files', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode(''));

      const deleted = await sync.syncFromOtherInstances();

      expect(mockCallbacks.processRemoteDeletion).not.toHaveBeenCalled();
      expect(deleted.size).toBe(0);
    });

    it('should handle malformed log entries', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode(
          'invalid-line\nnote-1|1700000000000\nmalformed\nnote-2|1700000001000\n'
        )
      );

      await sync.syncFromOtherInstances();

      // Should only process valid entries
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('note', 'note-1');
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('note', 'note-2');
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledTimes(2);
    });

    it('should handle missing deletion directory', async () => {
      mockFs.listFiles.mockRejectedValue(new Error('ENOENT: no such file or directory'));

      // Should not throw
      const deleted = await sync.syncFromOtherInstances();
      expect(deleted.size).toBe(0);
    });
  });

  describe('truncated line handling (partial sync)', () => {
    it('should ignore a line without trailing newline (incomplete/truncated)', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });
      // Last line 'note-2|1700000001000' has no trailing \n
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode('note-1|1700000000000\nnote-2|1700000001000')
      );

      await sync.syncFromOtherInstances();

      // Should only process note-1 (has complete line with trailing \n)
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledTimes(1);
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('note', 'note-1');
    });

    it('should process truncated line once newline appears', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });

      // First read: truncated line
      mockFs.readFile.mockResolvedValueOnce(
        new TextEncoder().encode('note-1|1700000000000\nnote-2|1700000001000')
      );

      await sync.syncFromOtherInstances();
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledTimes(1);
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('note', 'note-1');

      jest.clearAllMocks();

      // Second read: file now has trailing newline
      mockFs.readFile.mockResolvedValueOnce(
        new TextEncoder().encode('note-1|1700000000000\nnote-2|1700000001000\n')
      );

      await sync.syncFromOtherInstances();

      // Now note-2 should be processed
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledTimes(1);
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('note', 'note-2');
    });

    it('should handle file with only truncated content (no complete lines)', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });
      // No newlines at all
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note-1|1700000000000'));

      await sync.syncFromOtherInstances();

      expect(mockCallbacks.processRemoteDeletion).not.toHaveBeenCalled();
    });
  });

  describe('resetProcessed', () => {
    it('should allow reprocessing after reset', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note-1|1700000000000\n'));

      // First sync
      await sync.syncFromOtherInstances();
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledTimes(1);

      jest.clearAllMocks();

      // Reset and sync again
      sync.resetProcessed();
      await sync.syncFromOtherInstances();
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledTimes(1);
    });
  });

  describe('setProfileId', () => {
    it('should set profile ID for instance', () => {
      const profileId = 'profile-abc-123';
      sync.setProfileId(profileId);

      // Profile ID is used internally - verify by checking that new format files are skipped
      // We can't directly verify the private property, but the behavior will be tested in filename parsing
    });

    it('should skip own file based on profile ID', async () => {
      // Use valid ID lengths (22 chars for compact EntityId format)
      const ownProfileId = 'aBcDeFgHiJkLmNoPqRsTuV'; // 22 chars
      const otherProfileId = 'XyZ9876543210ZyXwVuTsR'; // 22 chars (different)
      const ownInstance = 'wXyZ1234567890abcdefgh'; // 22 chars
      const otherInstance = '1234567890abcdefghijkl'; // 22 chars

      const ownSync = new DeletionSync(mockFs, ownInstance, deletionDir, mockCallbacks);
      ownSync.setProfileId(ownProfileId);

      // Create files with different profile IDs
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) {
          return [
            `${ownProfileId}_${ownInstance}.log`, // Should be skipped (our profile + our instance)
            `${otherProfileId}_${otherInstance}.log`, // Should be processed (different profile)
          ];
        }
        return [];
      });
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note-1|1700000000000\n'));

      await ownSync.syncFromOtherInstances();

      // Should only read the other profile's file
      expect(mockFs.readFile).toHaveBeenCalledTimes(1);
      expect(mockFs.readFile).toHaveBeenCalledWith(
        `/test/deleted/${otherProfileId}_${otherInstance}.log`
      );
    });
  });

  describe('getProcessedDeletions', () => {
    it('should return copy of processed deletions', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode('note-1|1700000000000\nnote-2|1700000001000\n')
      );

      await sync.syncFromOtherInstances();

      const processed = sync.getProcessedDeletions();

      expect(processed.size).toBe(1);
      expect(processed.has('other-instance')).toBe(true);
      const noteIds = processed.get('other-instance');
      expect(noteIds?.has('note:note-1')).toBe(true);
      expect(noteIds?.has('note:note-2')).toBe(true);
    });

    it('should return a deep copy (modifications do not affect internal state)', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note-1|1700000000000\n'));

      await sync.syncFromOtherInstances();

      const processed1 = sync.getProcessedDeletions();
      const noteIds = processed1.get('other-instance');
      noteIds?.add('note:note-3'); // Modify the copy

      // Get again and verify original not affected
      const processed2 = sync.getProcessedDeletions();
      const noteIds2 = processed2.get('other-instance');
      expect(noteIds2?.has('note:note-3')).toBe(false);
      expect(noteIds2?.has('note:note-1')).toBe(true);
    });
  });

  describe('new format filenames', () => {
    it('should parse new format filenames with profile ID', async () => {
      // Use valid ID lengths (22 chars)
      const otherProfileId = 'aBcDeFgHiJkLmNoPqRsTuV'; // 22 chars
      const otherInstanceId = '1234567890abcdefghijkl'; // 22 chars

      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return [`${otherProfileId}_${otherInstanceId}.log`];
        return [];
      });
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note-1|1700000000000\n'));

      await sync.syncFromOtherInstances();

      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('note', 'note-1');
    });

    it('should handle old format filenames without profile ID', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['old-instance-format.log'];
        return [];
      });
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note-1|1700000000000\n'));

      await sync.syncFromOtherInstances();

      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('note', 'note-1');
    });

    it('should handle mixed old and new format files', async () => {
      // Use valid ID lengths (22 chars)
      const profileId = 'aBcDeFgHiJkLmNoPqRsTuV'; // 22 chars
      const newInstance = '1234567890abcdefghijkl'; // 22 chars

      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['old-instance.log', `${profileId}_${newInstance}.log`];
        return [];
      });
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note-1|1700000000000\n'));

      await sync.syncFromOtherInstances();

      expect(mockFs.readFile).toHaveBeenCalledTimes(2);
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledTimes(2);
    });
  });

  describe('error handling', () => {
    it('should handle processRemoteDeletion throwing error', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode('note-1|1700000000000\nnote-2|1700000001000\n')
      );

      // First deletion fails, second succeeds
      mockCallbacks.processRemoteDeletion.mockRejectedValueOnce(new Error('Deletion failed'));
      mockCallbacks.processRemoteDeletion.mockResolvedValueOnce(true);

      const deleted = await sync.syncFromOtherInstances();

      // Should continue processing after error
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledTimes(2);
      // Only note-2 was successfully deleted
      expect(deleted.has('note-2')).toBe(true);
      expect(deleted.has('note-1')).toBe(false);

      // Both should be marked as processed
      const processed = sync.getProcessedDeletions();
      const noteIds = processed.get('other-instance');
      expect(noteIds?.has('note:note-1')).toBe(true);
      expect(noteIds?.has('note:note-2')).toBe(true);
    });

    it('should handle file read errors gracefully', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['corrupted.log', 'valid.log'];
        return [];
      });
      mockFs.readFile.mockRejectedValueOnce(new Error('Read failed'));
      mockFs.readFile.mockResolvedValueOnce(new TextEncoder().encode('note-1|1700000000000\n'));

      // Should not throw and should process the valid file
      const deleted = await sync.syncFromOtherInstances();

      expect(deleted.size).toBe(1);
      expect(deleted.has('note-1')).toBe(true);
    });

    it('should handle non-ENOENT directory errors', async () => {
      mockFs.listFiles.mockRejectedValue(new Error('Permission denied'));

      // Should not throw
      const deleted = await sync.syncFromOtherInstances();

      expect(deleted.size).toBe(0);
    });

    it('should return false from processRemoteDeletion when note does not exist', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note-1|1700000000000\n'));

      // Note doesn't exist - processRemoteDeletion returns false
      mockCallbacks.processRemoteDeletion.mockResolvedValue(false);

      const deleted = await sync.syncFromOtherInstances();

      // Should not be in deleted set
      expect(deleted.has('note-1')).toBe(false);

      // But should still be marked as processed
      const processed = sync.getProcessedDeletions();
      expect(processed.get('other-instance')?.has('note:note-1')).toBe(true);
    });
  });

  describe('new deletion log format (Phase 2)', () => {
    it('should parse and process new format: itemtype|itemid|timestamp|vectorclock', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode(
          'note|note-123|1700000000000|{"desktop-1":42}\nnote|note-456|1700000001000|{"ios-1":17}\n'
        )
      );

      const deleted = await sync.syncFromOtherInstances();

      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('note', 'note-123');
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('note', 'note-456');
      expect(deleted.has('note-123')).toBe(true);
      expect(deleted.has('note-456')).toBe(true);
    });

    it('should process all item types including tasks, folders, and projects', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode(
          'note|note-123|1700000000000|{"desktop-1":42}\n' +
            'task|task-456|1700000001000|{"desktop-1":50}\n' +
            'folder|0|1700000002000|{"desktop-1":51}\n' +
            'project|0|1700000003000|{"desktop-1":52}\n'
        )
      );

      const deleted = await sync.syncFromOtherInstances();

      // Should process ALL item types, not just notes
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledTimes(4);
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('note', 'note-123');
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('task', 'task-456');
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('folder', '0');
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('project', '0');
      expect(deleted.has('note-123')).toBe(true);
      expect(deleted.has('task-456')).toBe(true);
    });

    it('should track processed non-note items to avoid reprocessing', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode('task|task-456|1700000001000|{"desktop-1":50}\n')
      );

      await sync.syncFromOtherInstances();

      // Task should be tracked as processed
      const processed = sync.getProcessedDeletions();
      expect(processed.get('other-instance')?.has('task:task-456')).toBe(true);

      // Second sync should not reprocess
      mockCallbacks.processRemoteDeletion.mockClear();
      await sync.syncFromOtherInstances();
      expect(mockCallbacks.processRemoteDeletion).not.toHaveBeenCalled();
    });

    it('should handle mix of old and new formats in same log', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode(
          'note-1|1700000000000\nnote|note-2|1700000001000|{"desktop-1":42}\nnote-3|1700000002000\n'
        )
      );

      const deleted = await sync.syncFromOtherInstances();

      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledTimes(3);
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('note', 'note-1');
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('note', 'note-2');
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('note', 'note-3');
    });

    it('should detect resurrection using vector clocks', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });
      // Deletion with vector clock { "desktop-1": 10 }
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode('note|note-123|1700000000000|{"desktop-1":10}\n')
      );

      // Item exists locally with newer vector clock (resurrection)
      (mockCallbacks.getItemVectorClock as jest.Mock).mockResolvedValue({ 'desktop-1': 15 });

      const deleted = await sync.syncFromOtherInstances();

      // Should NOT call processRemoteDeletion (resurrection detected)
      expect(mockCallbacks.processRemoteDeletion).not.toHaveBeenCalled();
      expect(deleted.size).toBe(0);
    });

    it('should delete item when local vector clock is older than deletion', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });
      // Deletion with vector clock { "desktop-1": 10 }
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode('note|note-123|1700000000000|{"desktop-1":10}\n')
      );

      // Item exists locally with older vector clock (should be deleted)
      (mockCallbacks.getItemVectorClock as jest.Mock).mockResolvedValue({ 'desktop-1': 5 });

      const deleted = await sync.syncFromOtherInstances();

      // Should call processRemoteDeletion (local copy is older)
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('note', 'note-123');
      expect(deleted.has('note-123')).toBe(true);
    });

    it('should detect resurrection with concurrent vector clocks', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });
      // Deletion with vector clock { "desktop-1": 10 }
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode('note|note-123|1700000000000|{"desktop-1":10}\n')
      );

      // Item exists locally with concurrent vector clock (different instance modified)
      (mockCallbacks.getItemVectorClock as jest.Mock).mockResolvedValue({
        'desktop-1': 10,
        'ios-1': 5,
      });

      const deleted = await sync.syncFromOtherInstances();

      // Should NOT call processRemoteDeletion (concurrent = possible resurrection)
      expect(mockCallbacks.processRemoteDeletion).not.toHaveBeenCalled();
      expect(deleted.size).toBe(0);
    });

    it('should handle old format entries (no vector clock) without resurrection detection', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });
      // Old format has no vector clock
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note-123|1700000000000\n'));

      // Item exists locally with vector clock (but old format has none)
      (mockCallbacks.getItemVectorClock as jest.Mock).mockResolvedValue({ 'desktop-1': 15 });

      const deleted = await sync.syncFromOtherInstances();

      // Should call processRemoteDeletion (old format, no resurrection detection)
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('note', 'note-123');
      expect(deleted.has('note-123')).toBe(true);
    });

    it('should handle empty vector clock in new format', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode('note|note-123|1700000000000|{}\n')
      );

      const deleted = await sync.syncFromOtherInstances();

      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('note', 'note-123');
      expect(deleted.has('note-123')).toBe(true);
    });

    it('should handle getItemVectorClock throwing error gracefully', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });
      mockFs.readFile.mockResolvedValue(
        new TextEncoder().encode('note|note-123|1700000000000|{"desktop-1":10}\n')
      );

      // getItemVectorClock throws error
      (mockCallbacks.getItemVectorClock as jest.Mock).mockRejectedValue(
        new Error('Database error')
      );

      const deleted = await sync.syncFromOtherInstances();

      // Should still process deletion (fallback to deleting)
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('note', 'note-123');
      expect(deleted.has('note-123')).toBe(true);
    });

    it('should parse dot-delimited filenames (newest format)', async () => {
      // profileId.instanceId.log (dot delimiter)
      const profileId = 'aBcDeFgHiJkLmNoPqRsTuV'; // 22 chars
      const instanceId = '1234567890abcdefghijkl'; // 22 chars

      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return [`${profileId}.${instanceId}.log`];
        return [];
      });
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode('note-123|1700000000000\n'));

      await sync.syncFromOtherInstances();

      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('note', 'note-123');
    });

    it('should parse legacy iOS JSONL format', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });
      // Legacy iOS format: JSONL
      const jsonlEntry = JSON.stringify({
        itemType: 'note',
        itemId: 'note-jsonl',
        timestamp: 1700000000000,
        vectorClock: { 'ios-1': 42 },
      });
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode(jsonlEntry + '\n'));

      await sync.syncFromOtherInstances();

      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('note', 'note-jsonl');
    });

    it('should parse .deletions files from legacy iOS directory', async () => {
      const legacyDir = '/test/deletion'; // Legacy iOS uses "deletion" not "deleted"
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === legacyDir) return ['other-instance.deletions'];
        return [];
      });
      // Legacy iOS format: JSONL in .deletions file
      const jsonlEntry = JSON.stringify({
        itemType: 'note',
        itemId: 'note-legacy',
        timestamp: 1700000000000,
        vectorClock: { 'ios-1': 5 },
      });
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode(jsonlEntry + '\n'));

      await sync.syncFromOtherInstances();

      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('note', 'note-legacy');
    });

    it('should handle mixed pipe-delimited and JSONL in same file', async () => {
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['mixed-format.log'];
        return [];
      });
      // Mix of formats in same file
      const pipeEntry = 'note|note-pipe|1700000000000|{"desktop-1":10}';
      const jsonlEntry = JSON.stringify({
        itemType: 'note',
        itemId: 'note-json',
        timestamp: 1700000001000,
        vectorClock: { 'ios-1': 20 },
      });
      mockFs.readFile.mockResolvedValue(new TextEncoder().encode(`${pipeEntry}\n${jsonlEntry}\n`));

      await sync.syncFromOtherInstances();

      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledTimes(2);
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('note', 'note-pipe');
      expect(mockCallbacks.processRemoteDeletion).toHaveBeenCalledWith('note', 'note-json');
    });
  });

  describe('stat-size optimization', () => {
    it('should read file on first sync', async () => {
      const fileContent = new TextEncoder().encode('note-1|1700000000000\n');
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });
      mockFs.readFile.mockResolvedValue(fileContent);
      (mockFs as jest.Mocked<FileSystemAdapter> & { stat: jest.Mock }).stat = jest
        .fn()
        .mockResolvedValue({
          size: fileContent.byteLength,
          mtimeMs: 0,
          ctimeMs: 0,
          isDirectory: false,
        });

      await sync.syncFromOtherInstances();

      expect(mockFs.readFile).toHaveBeenCalledTimes(1);
    });

    it('should skip readFile when file size is unchanged on subsequent syncs', async () => {
      const fileContent = new TextEncoder().encode('note-1|1700000000000\n');
      const statMock = jest.fn().mockResolvedValue({
        size: fileContent.byteLength,
        mtimeMs: 0,
        ctimeMs: 0,
        isDirectory: false,
      });
      (mockFs as jest.Mocked<FileSystemAdapter> & { stat: jest.Mock }).stat = statMock;

      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });
      mockFs.readFile.mockResolvedValue(fileContent);

      // First sync — reads the file and caches the size
      await sync.syncFromOtherInstances();
      expect(mockFs.readFile).toHaveBeenCalledTimes(1);

      mockFs.readFile.mockClear();

      // Second sync — same size, should skip readFile entirely
      await sync.syncFromOtherInstances();
      expect(mockFs.readFile).not.toHaveBeenCalled();
    });

    it('should re-read file when size increases on subsequent syncs', async () => {
      const fileContent1 = new TextEncoder().encode('note-1|1700000000000\n');
      const fileContent2 = new TextEncoder().encode('note-1|1700000000000\nnote-2|1700000001000\n');
      const statMock = jest
        .fn()
        .mockResolvedValueOnce({
          size: fileContent1.byteLength,
          mtimeMs: 0,
          ctimeMs: 0,
          isDirectory: false,
        })
        .mockResolvedValueOnce({
          size: fileContent2.byteLength,
          mtimeMs: 0,
          ctimeMs: 0,
          isDirectory: false,
        });
      (mockFs as jest.Mocked<FileSystemAdapter> & { stat: jest.Mock }).stat = statMock;

      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });
      mockFs.readFile.mockResolvedValueOnce(fileContent1).mockResolvedValueOnce(fileContent2);

      // First sync — reads initial content
      await sync.syncFromOtherInstances();
      expect(mockFs.readFile).toHaveBeenCalledTimes(1);

      mockFs.readFile.mockClear();

      // Second sync — file grew, should re-read
      await sync.syncFromOtherInstances();
      expect(mockFs.readFile).toHaveBeenCalledTimes(1);
    });

    it('should fall back to always reading when stat is not available', async () => {
      // No stat method on fs
      const fileContent = new TextEncoder().encode('note-1|1700000000000\n');
      mockFs.listFiles.mockImplementation(async (dir: string) => {
        if (dir === deletionDir) return ['other-instance.log'];
        return [];
      });
      mockFs.readFile.mockResolvedValue(fileContent);

      await sync.syncFromOtherInstances();
      await sync.syncFromOtherInstances();

      // Without stat, readFile is called every time
      expect(mockFs.readFile).toHaveBeenCalledTimes(2);
    });
  });
});
