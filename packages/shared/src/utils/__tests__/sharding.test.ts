/**
 * Sharding Utilities Tests
 */

import { getShardedPath, getShardedDir, isShardedPath } from '../sharding.js';

describe('Sharding Utilities', () => {
  describe('getShardedPath', () => {
    it('should generate sharded path with two-level hierarchy', () => {
      const result = getShardedPath('notes', 'abc123-def456');
      expect(result).toBe('notes/a/b/abc123-def456/');
    });

    it('should use lowercase for shard directories', () => {
      const result = getShardedPath('notes', 'ABC123-DEF456');
      expect(result).toBe('notes/a/b/ABC123-DEF456/');
    });

    it('should handle numeric first characters', () => {
      const result = getShardedPath('notes', '01234567-89ab');
      expect(result).toBe('notes/0/1/01234567-89ab/');
    });

    it('should handle base directory with slashes', () => {
      const result = getShardedPath('media/notes', 'abc123');
      expect(result).toBe('media/notes/a/b/abc123/');
    });

    it('should handle short item IDs (2 characters)', () => {
      const result = getShardedPath('notes', 'ab');
      expect(result).toBe('notes/a/b/ab/');
    });

    it('should handle UUIDs', () => {
      const result = getShardedPath('notes', '550e8400-e29b-41d4-a716-446655440000');
      expect(result).toBe('notes/5/5/550e8400-e29b-41d4-a716-446655440000/');
    });

    it('should throw error for item IDs less than 2 characters', () => {
      expect(() => getShardedPath('notes', 'a')).toThrow(
        'Item ID must be at least 2 characters, got: "a"'
      );
    });

    it('should throw error for empty item ID', () => {
      expect(() => getShardedPath('notes', '')).toThrow('Item ID must be at least 2 characters');
    });

    it('should handle special characters in item ID', () => {
      const result = getShardedPath('notes', 'a_b-123');
      expect(result).toBe('notes/a/_/a_b-123/');
    });

    it('should reject item IDs containing path traversal sequences', () => {
      expect(() => getShardedPath('notes', '../../../etc/passwd')).toThrow('path traversal');
      expect(() => getShardedPath('notes', 'ab/../../../etc')).toThrow('path traversal');
      expect(() => getShardedPath('notes', 'ab/cd')).toThrow('path traversal');
      expect(() => getShardedPath('notes', 'ab\\cd')).toThrow('path traversal');
      expect(() => getShardedPath('notes', 'ab\0cd')).toThrow('path traversal');
    });

    it('should always include trailing slash', () => {
      const result = getShardedPath('notes', 'abc123');
      expect(result.endsWith('/')).toBe(true);
    });

    it('should handle base directory without trailing slash', () => {
      const result = getShardedPath('notes', 'abc123');
      expect(result).toBe('notes/a/b/abc123/');
    });

    it('should handle base directory with trailing slash', () => {
      const result = getShardedPath('notes/', 'abc123');
      expect(result).toBe('notes//a/b/abc123/');
      // Note: This is expected behavior - caller should normalize base dir
    });
  });

  describe('getShardedDir', () => {
    it('should generate sharded directory without item ID', () => {
      const result = getShardedDir('notes', 'abc123-def456');
      expect(result).toBe('notes/a/b/');
    });

    it('should use lowercase for shard directories', () => {
      const result = getShardedDir('notes', 'ABC123');
      expect(result).toBe('notes/a/b/');
    });

    it('should handle numeric first characters', () => {
      const result = getShardedDir('notes', '01234567');
      expect(result).toBe('notes/0/1/');
    });

    it('should handle base directory with slashes', () => {
      const result = getShardedDir('media/notes', 'xyz456');
      expect(result).toBe('media/notes/x/y/');
    });

    it('should throw error for item IDs less than 2 characters', () => {
      expect(() => getShardedDir('notes', 'x')).toThrow(
        'Item ID must be at least 2 characters, got: "x"'
      );
    });

    it('should always include trailing slash', () => {
      const result = getShardedDir('notes', 'abc123');
      expect(result.endsWith('/')).toBe(true);
    });

    it('should match first two levels of getShardedPath', () => {
      const fullPath = getShardedPath('notes', 'abc123');
      const dirPath = getShardedDir('notes', 'abc123');

      expect(fullPath.startsWith(dirPath)).toBe(true);
    });
  });

  describe('isShardedPath', () => {
    it('should return true for valid sharded paths', () => {
      expect(isShardedPath('notes/a/b/abc123/')).toBe(true);
      expect(isShardedPath('notes/a/b/abc123/logs/')).toBe(true);
      expect(isShardedPath('media/notes/x/y/xyz456/')).toBe(true);
    });

    it('should return true for sharded paths without trailing slash', () => {
      expect(isShardedPath('notes/a/b/abc123')).toBe(true);
    });

    it('should return false for non-sharded paths', () => {
      expect(isShardedPath('notes/abc123/')).toBe(false);
      expect(isShardedPath('notes/abc123/logs/')).toBe(false);
    });

    it('should return false for paths with wrong shard structure', () => {
      // First level not single char
      expect(isShardedPath('notes/ab/c/abc123/')).toBe(false);

      // Second level not single char
      expect(isShardedPath('notes/a/bc/abc123/')).toBe(false);

      // Both levels not single char
      expect(isShardedPath('notes/ab/cd/abc123/')).toBe(false);
    });

    it('should return false for too-short paths', () => {
      expect(isShardedPath('notes/')).toBe(false);
      expect(isShardedPath('notes/a/')).toBe(false);
      expect(isShardedPath('notes/a/b/')).toBe(false); // No item ID
    });

    it('should return false for empty paths', () => {
      expect(isShardedPath('')).toBe(false);
    });

    it('should handle paths generated by getShardedPath', () => {
      const path = getShardedPath('notes', 'abc123');
      expect(isShardedPath(path)).toBe(true);
    });

    it('should handle paths with subdirectories after item ID', () => {
      expect(isShardedPath('notes/a/b/abc123/logs/file.log')).toBe(true);
      expect(isShardedPath('notes/a/b/abc123/snapshots/snap.bin')).toBe(true);
    });

    it('should return false for paths with numeric-only segments that are not single char', () => {
      expect(isShardedPath('notes/12/34/abc123/')).toBe(false);
    });

    it('should handle single-char segments correctly', () => {
      expect(isShardedPath('notes/1/2/abc123/')).toBe(true);
      expect(isShardedPath('notes/a/1/abc123/')).toBe(true);
      expect(isShardedPath('notes/0/z/abc123/')).toBe(true);
    });
  });

  describe('integration scenarios', () => {
    it('should generate consistent paths for same item ID', () => {
      const path1 = getShardedPath('notes', 'abc123');
      const path2 = getShardedPath('notes', 'abc123');

      expect(path1).toBe(path2);
    });

    it('should generate different paths for different item IDs', () => {
      const path1 = getShardedPath('notes', 'abc123');
      const path2 = getShardedPath('notes', 'xyz456');

      expect(path1).not.toBe(path2);
    });

    it('should distribute items across multiple shards', () => {
      const paths = [
        getShardedPath('notes', 'abc123'),
        getShardedPath('notes', 'bcd234'),
        getShardedPath('notes', 'cde345'),
        getShardedPath('notes', 'xyz789'),
      ];

      // All paths should be different
      const uniquePaths = new Set(paths);
      expect(uniquePaths.size).toBe(paths.length);

      // All paths should be valid sharded paths
      paths.forEach((path) => {
        expect(isShardedPath(path)).toBe(true);
      });
    });

    it('should work with note storage example', () => {
      const sdPath = '/path/to/sd';
      const noteId = 'abc123-def456';

      // Construct full path
      const shardedPath = getShardedPath('notes', noteId);
      const logsPath = `${sdPath}/${shardedPath}logs/`;

      expect(logsPath).toBe('/path/to/sd/notes/a/b/abc123-def456/logs/');
      expect(isShardedPath(logsPath)).toBe(true);
    });

    it('should work with task storage example', () => {
      const sdPath = '/path/to/sd';
      const taskId = 'task-xyz-789';

      const shardedPath = getShardedPath('tasks', taskId);
      const snapshotsPath = `${sdPath}/${shardedPath}snapshots/`;

      expect(snapshotsPath).toBe('/path/to/sd/tasks/t/a/task-xyz-789/snapshots/');
      expect(isShardedPath(snapshotsPath)).toBe(true);
    });
  });
});
