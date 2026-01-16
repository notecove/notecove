/**
 * Tests for Recently Deleted folder utilities
 */

import {
  RECENTLY_DELETED_FOLDER_ID,
  RECENTLY_DELETED_FOLDER_PREFIX,
  getRecentlyDeletedFolderId,
  isRecentlyDeletedFolder,
} from '../types';

describe('Recently Deleted Folder Utilities', () => {
  describe('constants', () => {
    it('should export RECENTLY_DELETED_FOLDER_ID constant', () => {
      expect(RECENTLY_DELETED_FOLDER_ID).toBe('recently-deleted');
    });

    it('should export RECENTLY_DELETED_FOLDER_PREFIX constant', () => {
      expect(RECENTLY_DELETED_FOLDER_PREFIX).toBe('recently-deleted:');
    });
  });

  describe('getRecentlyDeletedFolderId', () => {
    it('should return base ID when no sdId provided', () => {
      const id = getRecentlyDeletedFolderId();
      expect(id).toBe('recently-deleted');
    });

    it('should return base ID when undefined sdId provided', () => {
      const id = getRecentlyDeletedFolderId(undefined);
      expect(id).toBe('recently-deleted');
    });

    it('should return prefixed ID when sdId provided', () => {
      const id = getRecentlyDeletedFolderId('sd-123');
      expect(id).toBe('recently-deleted:sd-123');
    });

    it('should handle different sdId formats', () => {
      expect(getRecentlyDeletedFolderId('abc-def-ghi')).toBe(
        'recently-deleted:abc-def-ghi'
      );
      expect(getRecentlyDeletedFolderId('12345')).toBe('recently-deleted:12345');
      expect(getRecentlyDeletedFolderId('SD_NAME')).toBe('recently-deleted:SD_NAME');
    });
  });

  describe('isRecentlyDeletedFolder', () => {
    it('should return true for base recently-deleted folder ID', () => {
      expect(isRecentlyDeletedFolder('recently-deleted')).toBe(true);
    });

    it('should return true for prefixed recently-deleted folder ID', () => {
      expect(isRecentlyDeletedFolder('recently-deleted:sd-123')).toBe(true);
    });

    it('should return true for any SD-specific recently-deleted folder', () => {
      expect(isRecentlyDeletedFolder('recently-deleted:abc')).toBe(true);
      expect(isRecentlyDeletedFolder('recently-deleted:xyz-789')).toBe(true);
    });

    it('should return false for normal folder IDs', () => {
      expect(isRecentlyDeletedFolder('folder-123')).toBe(false);
      expect(isRecentlyDeletedFolder('all-notes')).toBe(false);
      expect(isRecentlyDeletedFolder('work')).toBe(false);
    });

    it('should return false for partial matches', () => {
      expect(isRecentlyDeletedFolder('recently')).toBe(false);
      expect(isRecentlyDeletedFolder('deleted')).toBe(false);
      expect(isRecentlyDeletedFolder('recently-')).toBe(false);
    });

    it('should return false for similar but incorrect IDs', () => {
      expect(isRecentlyDeletedFolder('recently_deleted')).toBe(false);
      expect(isRecentlyDeletedFolder('recently-deleted-folder')).toBe(false);
      expect(isRecentlyDeletedFolder('folder:recently-deleted')).toBe(false);
    });

    it('should return false for empty string', () => {
      expect(isRecentlyDeletedFolder('')).toBe(false);
    });
  });
});
