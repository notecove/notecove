/**
 * Tests for CLI auth store - database-backed auth model with access scoping
 */

import {
  createTestDatabase,
  cleanupTestDatabase,
  type TestDatabaseContext,
} from '../../database/__tests__/test-utils';
import type { CLIAccessScope } from '../cli-auth-store';
import {
  storeCLIAuthorization,
  getCLIAuthorization,
  revokeCLIAuthorization,
  listCLIAuthorizations,
  touchCLIAuthorizationLastUsed,
} from '../cli-auth-store';

let ctx: TestDatabaseContext;

function makeScope(overrides?: Partial<CLIAccessScope>): CLIAccessScope {
  return {
    projects: { mode: 'allowlist', allowedSlugs: ['PROJ1'] },
    storage: { mode: 'none' },
    ...overrides,
  };
}

beforeEach(async () => {
  ctx = await createTestDatabase();
});

afterEach(async () => {
  await cleanupTestDatabase(ctx);
});

describe('CLI Auth Store (database-backed)', () => {
  describe('store and get', () => {
    it('should store and retrieve an authorization by secret', async () => {
      await storeCLIAuthorization(ctx.db.getAdapter(), {
        scope: makeScope(),
        cwd: '/tmp/test',
        sharedSecret: 'secret-abc',
        createdAt: 1000,
      });

      const result = await getCLIAuthorization(ctx.db.getAdapter(), 'secret-abc');

      expect(result).not.toBeNull();
      expect(result!.scope).toEqual(makeScope());
      expect(result!.cwd).toBe('/tmp/test');
      expect(result!.sharedSecret).toBe('secret-abc');
      expect(result!.createdAt).toBe(1000);
    });

    it('should return null for unknown secret', async () => {
      await storeCLIAuthorization(ctx.db.getAdapter(), {
        scope: makeScope(),
        cwd: '/tmp/test',
        sharedSecret: 'secret-abc',
        createdAt: 1000,
      });

      const result = await getCLIAuthorization(ctx.db.getAdapter(), 'unknown-secret');
      expect(result).toBeNull();
    });

    it('should return null when no authorizations exist', async () => {
      const result = await getCLIAuthorization(ctx.db.getAdapter(), 'any-secret');
      expect(result).toBeNull();
    });

    it('should store scope with all project access', async () => {
      const scope = makeScope({
        projects: { mode: 'all', allowedSlugs: [] },
      });

      await storeCLIAuthorization(ctx.db.getAdapter(), {
        scope,
        cwd: '/tmp/test',
        sharedSecret: 'secret-all',
        createdAt: 1000,
      });

      const result = await getCLIAuthorization(ctx.db.getAdapter(), 'secret-all');
      expect(result!.scope.projects.mode).toBe('all');
    });

    it('should store scope with folder-scoped storage access', async () => {
      const scope = makeScope({
        storage: {
          mode: 'folder-scoped',
          allowedSdIds: ['sd-1'],
          folderAccess: {
            mode: 'allowlist',
            allowedFolderIds: ['folder-1', 'folder-2'],
            inheritSubfolders: true,
          },
        },
      });

      await storeCLIAuthorization(ctx.db.getAdapter(), {
        scope,
        cwd: '/tmp/test',
        sharedSecret: 'secret-folder',
        createdAt: 1000,
      });

      const result = await getCLIAuthorization(ctx.db.getAdapter(), 'secret-folder');
      expect(result!.scope.storage.mode).toBe('folder-scoped');
      expect(result!.scope.storage.folderAccess!.allowedFolderIds).toEqual([
        'folder-1',
        'folder-2',
      ]);
    });
  });

  describe('upsert by cwd', () => {
    it('should replace existing authorization for same cwd', async () => {
      await storeCLIAuthorization(ctx.db.getAdapter(), {
        scope: makeScope(),
        cwd: '/tmp/test',
        sharedSecret: 'old-secret',
        createdAt: 1000,
      });

      await storeCLIAuthorization(ctx.db.getAdapter(), {
        scope: makeScope({ projects: { mode: 'all', allowedSlugs: [] } }),
        cwd: '/tmp/test',
        sharedSecret: 'new-secret',
        createdAt: 2000,
      });

      // Old secret should be gone
      const oldResult = await getCLIAuthorization(ctx.db.getAdapter(), 'old-secret');
      expect(oldResult).toBeNull();

      // New secret should work
      const newResult = await getCLIAuthorization(ctx.db.getAdapter(), 'new-secret');
      expect(newResult).not.toBeNull();
      expect(newResult!.scope.projects.mode).toBe('all');

      // Should only have one entry
      const all = await listCLIAuthorizations(ctx.db.getAdapter());
      expect(all).toHaveLength(1);
    });

    it('should add new authorization for different cwd', async () => {
      await storeCLIAuthorization(ctx.db.getAdapter(), {
        scope: makeScope(),
        cwd: '/tmp/a',
        sharedSecret: 'secret-a',
        createdAt: 1000,
      });

      await storeCLIAuthorization(ctx.db.getAdapter(), {
        scope: makeScope(),
        cwd: '/tmp/b',
        sharedSecret: 'secret-b',
        createdAt: 2000,
      });

      const all = await listCLIAuthorizations(ctx.db.getAdapter());
      expect(all).toHaveLength(2);
    });
  });

  describe('revoke', () => {
    it('should remove authorization by cwd', async () => {
      await storeCLIAuthorization(ctx.db.getAdapter(), {
        scope: makeScope(),
        cwd: '/tmp/a',
        sharedSecret: 'secret-a',
        createdAt: 1000,
      });

      await storeCLIAuthorization(ctx.db.getAdapter(), {
        scope: makeScope(),
        cwd: '/tmp/b',
        sharedSecret: 'secret-b',
        createdAt: 2000,
      });

      await revokeCLIAuthorization(ctx.db.getAdapter(), '/tmp/a');

      const all = await listCLIAuthorizations(ctx.db.getAdapter());
      expect(all).toHaveLength(1);
      expect(all[0]!.cwd).toBe('/tmp/b');
    });

    it('should be no-op when cwd not found', async () => {
      await storeCLIAuthorization(ctx.db.getAdapter(), {
        scope: makeScope(),
        cwd: '/tmp/a',
        sharedSecret: 'secret-a',
        createdAt: 1000,
      });

      await revokeCLIAuthorization(ctx.db.getAdapter(), '/tmp/nonexistent');

      const all = await listCLIAuthorizations(ctx.db.getAdapter());
      expect(all).toHaveLength(1);
    });
  });

  describe('list', () => {
    it('should return all authorizations', async () => {
      await storeCLIAuthorization(ctx.db.getAdapter(), {
        scope: makeScope(),
        cwd: '/tmp/a',
        sharedSecret: 'secret-a',
        createdAt: 1000,
      });

      await storeCLIAuthorization(ctx.db.getAdapter(), {
        scope: makeScope(),
        cwd: '/tmp/b',
        sharedSecret: 'secret-b',
        createdAt: 2000,
      });

      const result = await listCLIAuthorizations(ctx.db.getAdapter());
      expect(result).toHaveLength(2);
    });

    it('should return empty array when no authorizations exist', async () => {
      const result = await listCLIAuthorizations(ctx.db.getAdapter());
      expect(result).toEqual([]);
    });
  });

  describe('lastUsedAt', () => {
    it('should update last_used_at on touch', async () => {
      await storeCLIAuthorization(ctx.db.getAdapter(), {
        scope: makeScope(),
        cwd: '/tmp/test',
        sharedSecret: 'secret-abc',
        createdAt: 1000,
      });

      // Initially null
      const before = await getCLIAuthorization(ctx.db.getAdapter(), 'secret-abc');
      expect(before!.lastUsedAt).toBeNull();

      // Touch it
      const now = Date.now();
      await touchCLIAuthorizationLastUsed(ctx.db.getAdapter(), 'secret-abc');

      const after = await getCLIAuthorization(ctx.db.getAdapter(), 'secret-abc');
      expect(after!.lastUsedAt).not.toBeNull();
      expect(after!.lastUsedAt).toBeGreaterThanOrEqual(now - 1000);
    });
  });
});
