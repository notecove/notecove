/**
 * Tests for CLI scope resolution - converting abstract scope to concrete IDs
 */

import { resolveAccessScope } from '../cli-scope-resolver';
import type { CLIAccessScope } from '../cli-auth-store';

function makeMockDatabase(options?: {
  projects?: Array<{ id: string; slugPrefix: string; sdId: string }>;
  folders?: Array<{ id: string; sdId: string; parentId: string | null }>;
  sds?: Array<{ id: string; name: string }>;
}) {
  const projects = options?.projects ?? [];
  const folders = options?.folders ?? [];
  const sds = options?.sds ?? [];

  return {
    getProjectRepository: jest.fn(() => ({
      listProjects: jest.fn(async () => projects),
    })),
    getFolder: jest.fn(async (id: string) => {
      return folders.find((f) => f.id === id) ?? null;
    }),
    getChildFolders: jest.fn(async (parentId: string) => {
      return folders.filter((f) => f.parentId === parentId);
    }),
    getAllStorageDirs: jest.fn(async () => sds),
  } as unknown as Parameters<typeof resolveAccessScope>[1];
}

describe('resolveAccessScope', () => {
  const mockProjects = [
    { id: 'proj-1', slugPrefix: 'ALPHA', sdId: 'sd-a' },
    { id: 'proj-2', slugPrefix: 'BETA', sdId: 'sd-a' },
    { id: 'proj-3', slugPrefix: 'GAMMA', sdId: 'sd-b' },
  ];

  describe('project resolution', () => {
    it('should resolve all projects mode', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'all', allowedSlugs: [] },
        storage: { mode: 'none' },
      };
      const db = makeMockDatabase({ projects: mockProjects });

      const result = await resolveAccessScope(scope, db);

      expect(result.projectIds).toEqual(new Set(['proj-1', 'proj-2', 'proj-3']));
    });

    it('should resolve single project by slug', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'allowlist', allowedSlugs: ['ALPHA'] },
        storage: { mode: 'none' },
      };
      const db = makeMockDatabase({ projects: mockProjects });

      const result = await resolveAccessScope(scope, db);

      expect(result.projectIds).toEqual(new Set(['proj-1']));
    });

    it('should resolve multiple projects by slug', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'allowlist', allowedSlugs: ['ALPHA', 'GAMMA'] },
        storage: { mode: 'none' },
      };
      const db = makeMockDatabase({ projects: mockProjects });

      const result = await resolveAccessScope(scope, db);

      expect(result.projectIds).toEqual(new Set(['proj-1', 'proj-3']));
    });

    it('should handle case-insensitive slug matching', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'allowlist', allowedSlugs: ['alpha'] },
        storage: { mode: 'none' },
      };
      const db = makeMockDatabase({ projects: mockProjects });

      const result = await resolveAccessScope(scope, db);

      expect(result.projectIds).toEqual(new Set(['proj-1']));
    });

    it('should skip unknown slugs gracefully', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'allowlist', allowedSlugs: ['ALPHA', 'UNKNOWN'] },
        storage: { mode: 'none' },
      };
      const db = makeMockDatabase({ projects: mockProjects });

      const result = await resolveAccessScope(scope, db);

      expect(result.projectIds).toEqual(new Set(['proj-1']));
    });

    it('should return empty set when no projects exist', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'all', allowedSlugs: [] },
        storage: { mode: 'none' },
      };
      const db = makeMockDatabase({ projects: [] });

      const result = await resolveAccessScope(scope, db);

      expect(result.projectIds.size).toBe(0);
    });
  });

  describe('storage resolution - none', () => {
    it('should have no notes access', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'allowlist', allowedSlugs: ['ALPHA'] },
        storage: { mode: 'none' },
      };
      const db = makeMockDatabase({ projects: mockProjects });

      const result = await resolveAccessScope(scope, db);

      expect(result.hasNotesAccess).toBe(false);
      expect(result.sdIds.size).toBe(0);
      expect(result.folderIds).toBeNull();
    });
  });

  describe('storage resolution - sd-scoped', () => {
    it('should derive SDs from authorized projects', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'allowlist', allowedSlugs: ['ALPHA', 'GAMMA'] },
        storage: { mode: 'sd-scoped' },
      };
      const db = makeMockDatabase({ projects: mockProjects });

      const result = await resolveAccessScope(scope, db);

      expect(result.hasNotesAccess).toBe(true);
      expect(result.sdIds).toEqual(new Set(['sd-a', 'sd-b']));
      expect(result.folderIds).toBeNull();
    });

    it('should use explicit allowedSdIds when provided', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'allowlist', allowedSlugs: ['ALPHA'] },
        storage: { mode: 'sd-scoped', allowedSdIds: ['sd-x', 'sd-y'] },
      };
      const db = makeMockDatabase({ projects: mockProjects });

      const result = await resolveAccessScope(scope, db);

      expect(result.sdIds).toEqual(new Set(['sd-x', 'sd-y']));
    });
  });

  describe('storage resolution - folder-scoped', () => {
    const mockFolders = [
      { id: 'f1', sdId: 'sd-a', parentId: null },
      { id: 'f2', sdId: 'sd-a', parentId: 'f1' },
      { id: 'f3', sdId: 'sd-a', parentId: 'f1' },
      { id: 'f4', sdId: 'sd-b', parentId: null },
    ];

    it('should resolve folder IDs and derive SDs', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'allowlist', allowedSlugs: ['ALPHA'] },
        storage: {
          mode: 'folder-scoped',
          folderAccess: {
            mode: 'allowlist',
            allowedFolderIds: ['f1'],
            inheritSubfolders: false,
          },
        },
      };
      const db = makeMockDatabase({ projects: mockProjects, folders: mockFolders });

      const result = await resolveAccessScope(scope, db);

      expect(result.hasNotesAccess).toBe(true);
      expect(result.folderIds).toEqual(new Set(['f1']));
      expect(result.sdIds).toEqual(new Set(['sd-a']));
    });

    it('should include child folders when inheritSubfolders is true', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'allowlist', allowedSlugs: ['ALPHA'] },
        storage: {
          mode: 'folder-scoped',
          folderAccess: {
            mode: 'allowlist',
            allowedFolderIds: ['f1'],
            inheritSubfolders: true,
          },
        },
      };
      const db = makeMockDatabase({ projects: mockProjects, folders: mockFolders });

      const result = await resolveAccessScope(scope, db);

      expect(result.folderIds).toEqual(new Set(['f1', 'f2', 'f3']));
    });

    it('should still authorize folder IDs not in DB cache (falls back to project SDs)', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'allowlist', allowedSlugs: ['ALPHA'] },
        storage: {
          mode: 'folder-scoped',
          folderAccess: {
            mode: 'allowlist',
            allowedFolderIds: ['f1', 'nonexistent'],
            inheritSubfolders: false,
          },
        },
      };
      const db = makeMockDatabase({ projects: mockProjects, folders: mockFolders });

      const result = await resolveAccessScope(scope, db);

      // Both folder IDs should be in the set (nonexistent is still a valid configured folder)
      expect(result.folderIds).toEqual(new Set(['f1', 'nonexistent']));
      // SD should be derived from f1's folder record + project SDs as fallback for nonexistent
      expect(result.sdIds).toEqual(new Set(['sd-a']));
    });

    it('should authorize notes when folder cache is empty but projects have SDs', async () => {
      // Simulates the bug: folder-scoped access with folder not in DB cache
      const scope: CLIAccessScope = {
        projects: { mode: 'allowlist', allowedSlugs: ['ALPHA'] },
        storage: {
          mode: 'folder-scoped',
          folderAccess: {
            mode: 'allowlist',
            allowedFolderIds: ['uncached-folder'],
            inheritSubfolders: true,
          },
        },
      };
      // No folders in DB cache at all
      const db = makeMockDatabase({ projects: mockProjects, folders: [] });

      const result = await resolveAccessScope(scope, db);

      // Folder should still be in the authorized set
      expect(result.folderIds!.has('uncached-folder')).toBe(true);
      // SD should fall back to project SDs
      expect(result.sdIds).toEqual(new Set(['sd-a']));
    });
  });

  describe('storage resolution - all', () => {
    it('should include all SDs', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'all', allowedSlugs: [] },
        storage: { mode: 'all' },
      };
      const db = makeMockDatabase({
        projects: mockProjects,
        sds: [
          { id: 'sd-a', name: 'SD A' },
          { id: 'sd-b', name: 'SD B' },
          { id: 'sd-c', name: 'SD C' },
        ],
      });

      const result = await resolveAccessScope(scope, db);

      expect(result.hasNotesAccess).toBe(true);
      expect(result.sdIds).toEqual(new Set(['sd-a', 'sd-b', 'sd-c']));
      expect(result.folderIds).toBeNull();
    });
  });
});
