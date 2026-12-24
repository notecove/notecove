/**
 * Tests for CLI scope validation and resolution at init time.
 * This validates project slugs, folder IDs/paths before showing approval dialog.
 */

import { validateAndResolveScope } from '../cli-scope-validation';
import type { CLIAccessScope } from '../cli-auth-store';
import type { SqliteDatabase } from '../../database/index.js';

function makeMockDatabase(options?: {
  projects?: Array<{ id: string; name: string; slugPrefix: string; sdId: string }>;
  folders?: Array<{
    id: string;
    name: string;
    sdId: string;
    parentId: string | null;
    order: number;
    deleted: boolean;
  }>;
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
      return folders.filter((f) => f.parentId === parentId && !f.deleted);
    }),
    getRootFolders: jest.fn(async (sdId: string) => {
      return folders.filter((f) => f.sdId === sdId && f.parentId === null && !f.deleted);
    }),
    getFoldersBySd: jest.fn(async (sdId: string) => {
      return folders.filter((f) => f.sdId === sdId && !f.deleted);
    }),
    getAllStorageDirs: jest.fn(async () => sds),
  } as unknown as SqliteDatabase;
}

const defaultProjects = [
  { id: 'proj-1', name: 'Alpha Project', slugPrefix: 'ALPHA', sdId: 'sd-a' },
  { id: 'proj-2', name: 'Beta Project', slugPrefix: 'BETA', sdId: 'sd-b' },
];

const defaultSds = [
  { id: 'sd-a', name: 'Main SD' },
  { id: 'sd-b', name: 'Other SD' },
];

const defaultFolders = [
  { id: 'f1', name: 'foo', sdId: 'sd-a', parentId: null, order: 0, deleted: false },
  { id: 'f2', name: 'bar', sdId: 'sd-a', parentId: 'f1', order: 0, deleted: false },
  { id: 'f3', name: 'baz', sdId: 'sd-a', parentId: null, order: 1, deleted: false },
  { id: 'f4', name: 'foo', sdId: 'sd-b', parentId: null, order: 0, deleted: false }, // same name, different SD
];

describe('validateAndResolveScope', () => {
  describe('project validation', () => {
    it('should resolve valid project slugs', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'allowlist', allowedSlugs: ['ALPHA'] },
        storage: { mode: 'none' },
      };
      const db = makeMockDatabase({ projects: defaultProjects, sds: defaultSds });

      const result = await validateAndResolveScope(scope, db);

      expect(result.resolvedDetails.projectNames).toEqual({ ALPHA: 'Alpha Project' });
    });

    it('should resolve multiple project slugs', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'allowlist', allowedSlugs: ['ALPHA', 'BETA'] },
        storage: { mode: 'none' },
      };
      const db = makeMockDatabase({ projects: defaultProjects, sds: defaultSds });

      const result = await validateAndResolveScope(scope, db);

      expect(result.resolvedDetails.projectNames).toEqual({
        ALPHA: 'Alpha Project',
        BETA: 'Beta Project',
      });
    });

    it('should reject unknown project slug', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'allowlist', allowedSlugs: ['UNKNOWN'] },
        storage: { mode: 'none' },
      };
      const db = makeMockDatabase({ projects: defaultProjects, sds: defaultSds });

      await expect(validateAndResolveScope(scope, db)).rejects.toThrow(
        /project.*UNKNOWN.*not found/i
      );
    });

    it('should match project slugs case-insensitively', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'allowlist', allowedSlugs: ['alpha'] },
        storage: { mode: 'none' },
      };
      const db = makeMockDatabase({ projects: defaultProjects, sds: defaultSds });

      const result = await validateAndResolveScope(scope, db);

      expect(result.resolvedDetails.projectNames).toEqual({ alpha: 'Alpha Project' });
    });

    it('should skip validation for all-projects mode', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'all', allowedSlugs: [] },
        storage: { mode: 'none' },
      };
      const db = makeMockDatabase({ projects: defaultProjects, sds: defaultSds });

      const result = await validateAndResolveScope(scope, db);

      expect(result.resolvedScope).toEqual(scope);
    });
  });

  describe('folder ID validation', () => {
    // Use a valid 26-char crockford base32 ID for testing
    const realBase32Id = '0a1b2c3d4e5f6g7h8j9kmn0pqr';
    const foldersWithBase32 = [
      ...defaultFolders,
      {
        id: realBase32Id,
        name: 'resolved-folder',
        sdId: 'sd-a',
        parentId: 'f1',
        order: 2,
        deleted: false,
      },
    ];

    it('should resolve a valid folder ID to its path', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'allowlist', allowedSlugs: ['ALPHA'] },
        storage: {
          mode: 'folder-scoped',
          folderAccess: {
            mode: 'allowlist',
            allowedFolderIds: [realBase32Id],
            inheritSubfolders: true,
          },
        },
      };
      const db = makeMockDatabase({
        projects: defaultProjects,
        folders: foldersWithBase32,
        sds: defaultSds,
      });

      const result = await validateAndResolveScope(scope, db);

      expect(result.resolvedDetails.folderPaths).toEqual({ [realBase32Id]: 'foo/resolved-folder' });
      expect(result.resolvedScope.storage.folderAccess?.allowedFolderIds).toEqual([realBase32Id]);
    });

    it('should reject unknown folder ID', async () => {
      const unknownId = '00000000000000000000000000';
      const scope: CLIAccessScope = {
        projects: { mode: 'allowlist', allowedSlugs: ['ALPHA'] },
        storage: {
          mode: 'folder-scoped',
          folderAccess: {
            mode: 'allowlist',
            allowedFolderIds: [unknownId],
            inheritSubfolders: true,
          },
        },
      };
      const db = makeMockDatabase({
        projects: defaultProjects,
        folders: foldersWithBase32,
        sds: defaultSds,
      });

      await expect(validateAndResolveScope(scope, db)).rejects.toThrow(/folder.*not found/i);
    });
  });

  describe('folder path resolution', () => {
    it('should resolve a bare path to folder ID', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'allowlist', allowedSlugs: ['ALPHA'] },
        storage: {
          mode: 'folder-scoped',
          folderAccess: {
            mode: 'allowlist',
            allowedFolderIds: ['foo/bar'], // path, not ID
            inheritSubfolders: true,
          },
        },
      };
      const db = makeMockDatabase({
        projects: defaultProjects,
        folders: defaultFolders,
        sds: defaultSds,
      });

      const result = await validateAndResolveScope(scope, db);

      // Should have resolved path to ID
      expect(result.resolvedScope.storage.folderAccess?.allowedFolderIds).toEqual(['f2']);
      expect(result.resolvedDetails.folderPaths).toEqual({ f2: 'foo/bar' });
    });

    it('should resolve a simple folder name', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'allowlist', allowedSlugs: ['ALPHA'] },
        storage: {
          mode: 'folder-scoped',
          folderAccess: {
            mode: 'allowlist',
            allowedFolderIds: ['baz'],
            inheritSubfolders: true,
          },
        },
      };
      const db = makeMockDatabase({
        projects: defaultProjects,
        folders: defaultFolders,
        sds: defaultSds,
      });

      const result = await validateAndResolveScope(scope, db);

      expect(result.resolvedScope.storage.folderAccess?.allowedFolderIds).toEqual(['f3']);
    });

    it('should error on ambiguous path across SDs', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'allowlist', allowedSlugs: ['ALPHA', 'BETA'] },
        storage: {
          mode: 'folder-scoped',
          folderAccess: {
            mode: 'allowlist',
            allowedFolderIds: ['foo'], // exists in both sd-a and sd-b
            inheritSubfolders: true,
          },
        },
      };
      const db = makeMockDatabase({
        projects: defaultProjects,
        folders: defaultFolders,
        sds: defaultSds,
      });

      await expect(validateAndResolveScope(scope, db)).rejects.toThrow(
        /ambiguous.*multiple storage directories/i
      );
    });

    it('should resolve SD-prefixed path', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'allowlist', allowedSlugs: ['ALPHA', 'BETA'] },
        storage: {
          mode: 'folder-scoped',
          folderAccess: {
            mode: 'allowlist',
            allowedFolderIds: ['/Main SD/foo'], // SD-prefixed
            inheritSubfolders: true,
          },
        },
      };
      const db = makeMockDatabase({
        projects: defaultProjects,
        folders: defaultFolders,
        sds: defaultSds,
      });

      const result = await validateAndResolveScope(scope, db);

      expect(result.resolvedScope.storage.folderAccess?.allowedFolderIds).toEqual(['f1']);
    });

    it('should reject path not found', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'allowlist', allowedSlugs: ['ALPHA'] },
        storage: {
          mode: 'folder-scoped',
          folderAccess: {
            mode: 'allowlist',
            allowedFolderIds: ['nonexistent'],
            inheritSubfolders: true,
          },
        },
      };
      const db = makeMockDatabase({
        projects: defaultProjects,
        folders: defaultFolders,
        sds: defaultSds,
      });

      await expect(validateAndResolveScope(scope, db)).rejects.toThrow(
        /folder.*nonexistent.*not found/i
      );
    });

    it('should match folder names case-insensitively', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'allowlist', allowedSlugs: ['ALPHA'] },
        storage: {
          mode: 'folder-scoped',
          folderAccess: {
            mode: 'allowlist',
            allowedFolderIds: ['FOO/BAR'],
            inheritSubfolders: true,
          },
        },
      };
      const db = makeMockDatabase({
        projects: defaultProjects,
        folders: defaultFolders,
        sds: defaultSds,
      });

      const result = await validateAndResolveScope(scope, db);

      expect(result.resolvedScope.storage.folderAccess?.allowedFolderIds).toEqual(['f2']);
    });

    it('should match SD names case-insensitively', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'allowlist', allowedSlugs: ['ALPHA'] },
        storage: {
          mode: 'folder-scoped',
          folderAccess: {
            mode: 'allowlist',
            allowedFolderIds: ['/main sd/foo'],
            inheritSubfolders: true,
          },
        },
      };
      const db = makeMockDatabase({
        projects: defaultProjects,
        folders: defaultFolders,
        sds: defaultSds,
      });

      const result = await validateAndResolveScope(scope, db);

      expect(result.resolvedScope.storage.folderAccess?.allowedFolderIds).toEqual(['f1']);
    });
  });

  describe('passthrough for non-folder-scoped', () => {
    it('should pass through scope unchanged for sd-scoped', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'allowlist', allowedSlugs: ['ALPHA'] },
        storage: { mode: 'sd-scoped' },
      };
      const db = makeMockDatabase({ projects: defaultProjects, sds: defaultSds });

      const result = await validateAndResolveScope(scope, db);

      expect(result.resolvedScope).toEqual(scope);
    });

    it('should pass through scope unchanged for no storage', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'allowlist', allowedSlugs: ['ALPHA'] },
        storage: { mode: 'none' },
      };
      const db = makeMockDatabase({ projects: defaultProjects, sds: defaultSds });

      const result = await validateAndResolveScope(scope, db);

      expect(result.resolvedScope).toEqual(scope);
    });
  });
});
