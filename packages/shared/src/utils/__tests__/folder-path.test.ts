/**
 * Tests for folder path utilities
 */

import { buildFolderPath, getFolderPathForNote, type FolderInfo } from '../folder-path.js';

describe('folder-path', () => {
  const mockFolders: FolderInfo[] = [
    { id: 'folder-1', name: 'Work', parentId: null },
    { id: 'folder-2', name: 'Projects', parentId: 'folder-1' },
    { id: 'folder-3', name: 'Q1', parentId: 'folder-2' },
    { id: 'folder-4', name: 'Personal', parentId: null },
    { id: 'folder-5', name: 'Notes', parentId: 'folder-4' },
  ];

  describe('buildFolderPath', () => {
    it('should build path for single folder (root level)', () => {
      const path = buildFolderPath('folder-1', mockFolders);
      expect(path).toBe('Work');
    });

    it('should build path for nested folder (2 levels)', () => {
      const path = buildFolderPath('folder-2', mockFolders);
      expect(path).toBe('Work / Projects');
    });

    it('should build path for deeply nested folder (3 levels)', () => {
      const path = buildFolderPath('folder-3', mockFolders);
      expect(path).toBe('Work / Projects / Q1');
    });

    it('should return empty string for non-existent folder', () => {
      const path = buildFolderPath('non-existent', mockFolders);
      expect(path).toBe('');
    });

    it('should handle folder with missing parent gracefully', () => {
      const foldersWithMissingParent: FolderInfo[] = [
        { id: 'folder-1', name: 'Child', parentId: 'missing-parent' },
      ];
      const path = buildFolderPath('folder-1', foldersWithMissingParent);
      expect(path).toBe('Child');
    });

    it('should handle empty folder list', () => {
      const path = buildFolderPath('folder-1', []);
      expect(path).toBe('');
    });
  });

  describe('getFolderPathForNote', () => {
    it('should return full path with SD name and folder path', () => {
      const path = getFolderPathForNote('folder-3', 'My SD', mockFolders);
      expect(path).toBe('My SD / Work / Projects / Q1');
    });

    it('should return just SD name for root note (no folder)', () => {
      const path = getFolderPathForNote(null, 'My SD', mockFolders);
      expect(path).toBe('My SD');
    });

    it('should return just folder path when SD name not provided', () => {
      const path = getFolderPathForNote('folder-2', undefined, mockFolders);
      expect(path).toBe('Work / Projects');
    });

    it('should return null when no SD name and no folder', () => {
      const path = getFolderPathForNote(null, undefined, mockFolders);
      expect(path).toBeNull();
    });

    it('should return SD name when SD provided but folder not found', () => {
      const path = getFolderPathForNote('non-existent', 'My SD', mockFolders);
      expect(path).toBe('My SD');
    });

    it('should handle SD name with no folder gracefully', () => {
      const path = getFolderPathForNote(null, 'Storage Directory', mockFolders);
      expect(path).toBe('Storage Directory');
    });

    it('should return folder path alone when SD name is undefined', () => {
      const path = getFolderPathForNote('folder-5', undefined, mockFolders);
      expect(path).toBe('Personal / Notes');
    });

    it('should return null when SD name is undefined and folderId is null', () => {
      const path = getFolderPathForNote(null, undefined, mockFolders);
      expect(path).toBeNull();
    });
  });
});
