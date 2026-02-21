/**
 * Tests for formatScopeDetail with resolved details.
 */

// Mock electron before importing
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
}));

import { formatScopeDetail } from '../cli-auth-handler';
import type { CLIAccessScope } from '../cli-auth-store';
import type { ResolvedScopeDetails } from '../cli-scope-validation';

describe('formatScopeDetail', () => {
  it('should show project names when resolved details provided', () => {
    const scope: CLIAccessScope = {
      projects: { mode: 'allowlist', allowedSlugs: ['ALPHA'] },
      storage: { mode: 'none' },
    };
    const details: ResolvedScopeDetails = {
      projectNames: { ALPHA: 'Alpha Project' },
      folderPaths: {},
    };

    const result = formatScopeDetail(scope, '/tmp/test', details);

    expect(result).toContain('ALPHA (Alpha Project)');
  });

  it('should show folder paths instead of IDs when resolved details provided', () => {
    const scope: CLIAccessScope = {
      projects: { mode: 'allowlist', allowedSlugs: ['ALPHA'] },
      storage: {
        mode: 'folder-scoped',
        folderAccess: {
          mode: 'allowlist',
          allowedFolderIds: ['abc123'],
          inheritSubfolders: true,
        },
      },
    };
    const details: ResolvedScopeDetails = {
      projectNames: { ALPHA: 'Alpha Project' },
      folderPaths: { abc123: 'foo/bar' },
    };

    const result = formatScopeDetail(scope, '/tmp/test', details);

    expect(result).toContain('foo/bar');
    expect(result).not.toContain('abc123');
  });

  it('should fall back to raw values without resolved details', () => {
    const scope: CLIAccessScope = {
      projects: { mode: 'allowlist', allowedSlugs: ['ALPHA'] },
      storage: {
        mode: 'folder-scoped',
        folderAccess: {
          mode: 'allowlist',
          allowedFolderIds: ['abc123'],
          inheritSubfolders: true,
        },
      },
    };

    const result = formatScopeDetail(scope, '/tmp/test');

    expect(result).toContain('ALPHA');
    expect(result).toContain('abc123');
  });

  it('should show multiple project names', () => {
    const scope: CLIAccessScope = {
      projects: { mode: 'allowlist', allowedSlugs: ['ALPHA', 'BETA'] },
      storage: { mode: 'none' },
    };
    const details: ResolvedScopeDetails = {
      projectNames: { ALPHA: 'Alpha Project', BETA: 'Beta Project' },
      folderPaths: {},
    };

    const result = formatScopeDetail(scope, '/tmp/test', details);

    expect(result).toContain('ALPHA (Alpha Project)');
    expect(result).toContain('BETA (Beta Project)');
  });
});
