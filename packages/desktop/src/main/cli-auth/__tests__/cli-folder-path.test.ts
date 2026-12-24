/**
 * Tests for CLI folder path parsing and resolution
 */

import { parseFolderRef, type ParsedFolderRef } from '../cli-folder-path';

describe('parseFolderRef', () => {
  describe('detects base32 IDs', () => {
    it('should detect a valid 26-char crockford base32 ID', () => {
      const result = parseFolderRef('0a1b2c3d4e5f6g7h8j9kmn0pqr');
      expect(result).toEqual({ kind: 'id', id: '0a1b2c3d4e5f6g7h8j9kmn0pqr' });
    });

    it('should not treat a 26-char string with invalid chars as an ID', () => {
      // 'i' is not in crockford base32 alphabet
      const result = parseFolderRef('0a1b2c3d4e5f6g7h8j9kmn0pqi');
      expect(result.kind).toBe('path');
    });
  });

  describe('parses bare paths', () => {
    it('should parse a simple folder name', () => {
      const result = parseFolderRef('foo') as ParsedFolderRef & { kind: 'path' };
      expect(result.kind).toBe('path');
      expect(result.sdName).toBeUndefined();
      expect(result.segments).toEqual(['foo']);
    });

    it('should parse a nested path', () => {
      const result = parseFolderRef('foo/bar/baz') as ParsedFolderRef & { kind: 'path' };
      expect(result.kind).toBe('path');
      expect(result.sdName).toBeUndefined();
      expect(result.segments).toEqual(['foo', 'bar', 'baz']);
    });

    it('should handle escaped slashes in folder names', () => {
      const result = parseFolderRef('my\\/folder') as ParsedFolderRef & { kind: 'path' };
      expect(result.kind).toBe('path');
      expect(result.segments).toEqual(['my/folder']);
    });

    it('should handle escaped slash in nested path', () => {
      const result = parseFolderRef('foo/my\\/name/bar') as ParsedFolderRef & { kind: 'path' };
      expect(result.kind).toBe('path');
      expect(result.segments).toEqual(['foo', 'my/name', 'bar']);
    });

    it('should handle multiple escaped slashes', () => {
      const result = parseFolderRef('a\\/b\\/c') as ParsedFolderRef & { kind: 'path' };
      expect(result.kind).toBe('path');
      expect(result.segments).toEqual(['a/b/c']);
    });
  });

  describe('parses SD-prefixed paths', () => {
    it('should parse /sdname/folder', () => {
      const result = parseFolderRef('/mysd/foo') as ParsedFolderRef & { kind: 'path' };
      expect(result.kind).toBe('path');
      expect(result.sdName).toBe('mysd');
      expect(result.segments).toEqual(['foo']);
    });

    it('should parse /sdname/foo/bar', () => {
      const result = parseFolderRef('/mysd/foo/bar') as ParsedFolderRef & { kind: 'path' };
      expect(result.kind).toBe('path');
      expect(result.sdName).toBe('mysd');
      expect(result.segments).toEqual(['foo', 'bar']);
    });

    it('should handle escaped slash in SD name', () => {
      const result = parseFolderRef('/my\\/sd/foo') as ParsedFolderRef & { kind: 'path' };
      expect(result.kind).toBe('path');
      expect(result.sdName).toBe('my/sd');
      expect(result.segments).toEqual(['foo']);
    });

    it('should handle SD-prefixed path with no folder segments', () => {
      // /sdname alone - just an SD reference with no folder
      const result = parseFolderRef('/mysd');
      expect(result.kind).toBe('error');
    });
  });

  describe('edge cases', () => {
    it('should reject empty string', () => {
      const result = parseFolderRef('');
      expect(result.kind).toBe('error');
    });

    it('should reject bare slash', () => {
      const result = parseFolderRef('/');
      expect(result.kind).toBe('error');
    });

    it('should handle trailing slash by ignoring empty segment', () => {
      const result = parseFolderRef('foo/bar/') as ParsedFolderRef & { kind: 'path' };
      expect(result.kind).toBe('path');
      expect(result.segments).toEqual(['foo', 'bar']);
    });
  });
});
