/**
 * Tests for CLI auth store - v2 auth model with access scoping
 */

import fs from 'fs';
import {
  type CLIAuthorization,
  type CLIAccessScope,
  storeCLIAuthorization,
  getCLIAuthorization,
  revokeCLIAuthorization,
  listCLIAuthorizations,
} from '../cli-auth-store';

jest.mock('fs');
const mockFs = fs as jest.Mocked<typeof fs>;

function makeScope(overrides?: Partial<CLIAccessScope>): CLIAccessScope {
  return {
    projects: { mode: 'allowlist', allowedSlugs: ['PROJ1'] },
    storage: { mode: 'none' },
    ...overrides,
  };
}

function makeAuth(overrides?: Partial<CLIAuthorization>): CLIAuthorization {
  return {
    version: 2,
    scope: makeScope(),
    cwd: '/tmp/test',
    sharedSecret: 'secret-abc',
    createdAt: 1000,
    ...overrides,
  };
}

describe('CLIAuthorization v2', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Default: no existing file
    mockFs.readFileSync.mockImplementation(() => {
      throw new Error('ENOENT');
    });
    mockFs.mkdirSync.mockReturnValue(undefined);
    mockFs.writeFileSync.mockReturnValue(undefined);
  });

  describe('serialization', () => {
    it('should round-trip a v2 authorization through store and load', () => {
      const auth = makeAuth();
      let stored: string | undefined;

      mockFs.writeFileSync.mockImplementation((_path, data) => {
        stored = data as string;
      });
      mockFs.readFileSync.mockImplementation(() => {
        if (!stored) throw new Error('ENOENT');
        return stored;
      });

      storeCLIAuthorization(auth);
      const result = getCLIAuthorization('secret-abc');

      expect(result).not.toBeNull();
      expect(result!.version).toBe(2);
      expect(result!.scope).toEqual(auth.scope);
      expect(result!.cwd).toBe('/tmp/test');
      expect(result!.sharedSecret).toBe('secret-abc');
    });

    it('should write authorizations file with owner-only permissions (0600)', () => {
      const auth = makeAuth();

      storeCLIAuthorization(auth);

      expect(mockFs.writeFileSync).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(String),
        expect.objectContaining({ mode: 0o600 })
      );
    });

    it('should serialize scope with all project access', () => {
      const auth = makeAuth({
        scope: makeScope({
          projects: { mode: 'all', allowedSlugs: [] },
        }),
      });
      let stored: string | undefined;

      mockFs.writeFileSync.mockImplementation((_path, data) => {
        stored = data as string;
      });
      mockFs.readFileSync.mockImplementation(() => stored!);

      storeCLIAuthorization(auth);
      const parsed = JSON.parse(stored!);
      expect(parsed[0].scope.projects.mode).toBe('all');
    });

    it('should serialize scope with sd-scoped storage access', () => {
      const auth = makeAuth({
        scope: makeScope({
          storage: { mode: 'sd-scoped', allowedSdIds: ['sd-1', 'sd-2'] },
        }),
      });
      let stored: string | undefined;

      mockFs.writeFileSync.mockImplementation((_path, data) => {
        stored = data as string;
      });
      mockFs.readFileSync.mockImplementation(() => stored!);

      storeCLIAuthorization(auth);
      const parsed = JSON.parse(stored!);
      expect(parsed[0].scope.storage.mode).toBe('sd-scoped');
      expect(parsed[0].scope.storage.allowedSdIds).toEqual(['sd-1', 'sd-2']);
    });

    it('should serialize scope with folder-scoped storage access', () => {
      const auth = makeAuth({
        scope: makeScope({
          storage: {
            mode: 'folder-scoped',
            allowedSdIds: ['sd-1'],
            folderAccess: {
              mode: 'allowlist',
              allowedFolderIds: ['folder-1', 'folder-2'],
              inheritSubfolders: true,
            },
          },
        }),
      });
      let stored: string | undefined;

      mockFs.writeFileSync.mockImplementation((_path, data) => {
        stored = data as string;
      });
      mockFs.readFileSync.mockImplementation(() => stored!);

      storeCLIAuthorization(auth);
      const parsed = JSON.parse(stored!);
      expect(parsed[0].scope.storage.mode).toBe('folder-scoped');
      expect(parsed[0].scope.storage.folderAccess.allowedFolderIds).toEqual([
        'folder-1',
        'folder-2',
      ]);
    });
  });

  describe('lookup', () => {
    it('should find authorization by shared secret', () => {
      const auth1 = makeAuth({ sharedSecret: 'secret-1', cwd: '/tmp/a' });
      const auth2 = makeAuth({ sharedSecret: 'secret-2', cwd: '/tmp/b' });

      mockFs.readFileSync.mockReturnValue(JSON.stringify([auth1, auth2]));

      const result = getCLIAuthorization('secret-2');
      expect(result).not.toBeNull();
      expect(result!.cwd).toBe('/tmp/b');
    });

    it('should return null for unknown secret', () => {
      mockFs.readFileSync.mockReturnValue(JSON.stringify([makeAuth()]));

      const result = getCLIAuthorization('unknown-secret');
      expect(result).toBeNull();
    });

    it('should return null when no authorizations file exists', () => {
      const result = getCLIAuthorization('any-secret');
      expect(result).toBeNull();
    });
  });

  describe('store', () => {
    it('should update existing authorization for same cwd', () => {
      const existing = makeAuth({ sharedSecret: 'old-secret', cwd: '/tmp/test' });
      mockFs.readFileSync.mockReturnValue(JSON.stringify([existing]));

      let stored: string | undefined;
      mockFs.writeFileSync.mockImplementation((_path, data) => {
        stored = data as string;
      });

      const updated = makeAuth({ sharedSecret: 'new-secret', cwd: '/tmp/test' });
      storeCLIAuthorization(updated);

      const parsed = JSON.parse(stored!);
      expect(parsed).toHaveLength(1);
      expect(parsed[0].sharedSecret).toBe('new-secret');
    });

    it('should add new authorization for different cwd', () => {
      const existing = makeAuth({ cwd: '/tmp/a' });
      mockFs.readFileSync.mockReturnValue(JSON.stringify([existing]));

      let stored: string | undefined;
      mockFs.writeFileSync.mockImplementation((_path, data) => {
        stored = data as string;
      });

      const newAuth = makeAuth({ cwd: '/tmp/b', sharedSecret: 'secret-b' });
      storeCLIAuthorization(newAuth);

      const parsed = JSON.parse(stored!);
      expect(parsed).toHaveLength(2);
    });
  });

  describe('revoke', () => {
    it('should remove authorization by cwd', () => {
      const auth1 = makeAuth({ cwd: '/tmp/a', sharedSecret: 'a' });
      const auth2 = makeAuth({ cwd: '/tmp/b', sharedSecret: 'b' });
      mockFs.readFileSync.mockReturnValue(JSON.stringify([auth1, auth2]));

      let stored: string | undefined;
      mockFs.writeFileSync.mockImplementation((_path, data) => {
        stored = data as string;
      });

      revokeCLIAuthorization('/tmp/a');

      const parsed = JSON.parse(stored!);
      expect(parsed).toHaveLength(1);
      expect(parsed[0].cwd).toBe('/tmp/b');
    });
  });

  describe('list', () => {
    it('should return all authorizations', () => {
      const auth1 = makeAuth({ cwd: '/tmp/a', sharedSecret: 'a' });
      const auth2 = makeAuth({ cwd: '/tmp/b', sharedSecret: 'b' });
      mockFs.readFileSync.mockReturnValue(JSON.stringify([auth1, auth2]));

      const result = listCLIAuthorizations();
      expect(result).toHaveLength(2);
    });

    it('should return empty array when no file exists', () => {
      const result = listCLIAuthorizations();
      expect(result).toEqual([]);
    });
  });

  describe('old format rejection', () => {
    it('should reject v1 authorizations (no version field) on lookup', () => {
      const oldAuth = {
        projectSlugPrefix: 'PROJ',
        cwd: '/tmp/test',
        sharedSecret: 'old-secret',
        createdAt: 1000,
      };
      mockFs.readFileSync.mockReturnValue(JSON.stringify([oldAuth]));

      const result = getCLIAuthorization('old-secret');
      expect(result).toBeNull();
    });

    it('should reject v1 authorizations on list', () => {
      const oldAuth = {
        projectSlugPrefix: 'PROJ',
        cwd: '/tmp/test',
        sharedSecret: 'old-secret',
        createdAt: 1000,
      };
      const newAuth = makeAuth({ sharedSecret: 'new-secret' });
      mockFs.readFileSync.mockReturnValue(JSON.stringify([oldAuth, newAuth]));

      const result = listCLIAuthorizations();
      expect(result).toHaveLength(1);
      expect(result[0]!.sharedSecret).toBe('new-secret');
    });
  });
});
