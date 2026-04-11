/**
 * Tests for CLI server scoping enforcement helpers.
 * Verifies that isProjectAuthorized, isTaskAuthorized, hasNotesAccess, and
 * isNoteAuthorized correctly enforce scoping.
 *
 * These helpers are used in all task/note/folder endpoints to enforce authorization.
 * The integration (calling these at the right places) is verified by:
 * 1. Grep showing they're called in every endpoint handler
 * 2. Existing CLI tests passing with mode: 'all' (proving endpoints work end-to-end)
 */

// Mock electron before any imports (needed because cli-server.ts imports cli-auth modules)
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

import {
  isProjectAuthorized,
  isTaskAuthorized,
  hasNotesAccess,
  isNoteAuthorized,
  isSdAuthorized,
} from '../cli-server';
import type { ResolvedAccessScope } from '../../cli-auth/cli-scope-resolver';

describe('isProjectAuthorized', () => {
  const restrictedScope: ResolvedAccessScope = {
    projectIds: new Set(['proj-a', 'proj-b']),
    hasNotesAccess: false,
    sdIds: new Set(),
    folderIds: null,
    hasSdAdminAccess: false,
    hasEventsSubscribeAccess: false,
  };

  it('should return true for an authorized project', () => {
    const request = { resolvedScope: restrictedScope };
    expect(isProjectAuthorized(request, 'proj-a')).toBe(true);
    expect(isProjectAuthorized(request, 'proj-b')).toBe(true);
  });

  it('should return false for an unauthorized project', () => {
    const request = { resolvedScope: restrictedScope };
    expect(isProjectAuthorized(request, 'proj-c')).toBe(false);
    expect(isProjectAuthorized(request, 'proj-unknown')).toBe(false);
  });

  it('should return true when resolvedScope is undefined (fallback)', () => {
    const request = {} as { resolvedScope?: ResolvedAccessScope };
    expect(isProjectAuthorized(request, 'any-project')).toBe(true);
  });

  it('should return false for empty projectIds set', () => {
    const emptyScope: ResolvedAccessScope = {
      projectIds: new Set(),
      hasNotesAccess: false,
      sdIds: new Set(),
      folderIds: null,
      hasSdAdminAccess: false,
      hasEventsSubscribeAccess: false,
    };
    const request = { resolvedScope: emptyScope };
    expect(isProjectAuthorized(request, 'proj-a')).toBe(false);
  });

  it('should work with single project in allowlist', () => {
    const singleScope: ResolvedAccessScope = {
      projectIds: new Set(['only-this']),
      hasNotesAccess: false,
      sdIds: new Set(),
      folderIds: null,
      hasSdAdminAccess: false,
      hasEventsSubscribeAccess: false,
    };
    const request = { resolvedScope: singleScope };
    expect(isProjectAuthorized(request, 'only-this')).toBe(true);
    expect(isProjectAuthorized(request, 'not-this')).toBe(false);
  });
});

describe('isTaskAuthorized', () => {
  const restrictedScope: ResolvedAccessScope = {
    projectIds: new Set(['proj-authorized']),
    hasNotesAccess: false,
    sdIds: new Set(),
    folderIds: null,
    hasSdAdminAccess: false,
    hasEventsSubscribeAccess: false,
  };

  it('should return true for a task in an authorized project', () => {
    const request = { resolvedScope: restrictedScope };
    const task = { projectId: 'proj-authorized' };
    expect(isTaskAuthorized(request, task)).toBe(true);
  });

  it('should return false for a task in an unauthorized project', () => {
    const request = { resolvedScope: restrictedScope };
    const task = { projectId: 'proj-unauthorized' };
    expect(isTaskAuthorized(request, task)).toBe(false);
  });

  it('should return true when resolvedScope is undefined', () => {
    const request = {} as { resolvedScope?: ResolvedAccessScope };
    const task = { projectId: 'any-project' };
    expect(isTaskAuthorized(request, task)).toBe(true);
  });

  it('should correctly delegate to isProjectAuthorized', () => {
    const multiScope: ResolvedAccessScope = {
      projectIds: new Set(['proj-1', 'proj-2', 'proj-3']),
      hasNotesAccess: true,
      sdIds: new Set(['sd-1']),
      folderIds: null,
      hasSdAdminAccess: false,
      hasEventsSubscribeAccess: false,
    };
    const request = { resolvedScope: multiScope };

    expect(isTaskAuthorized(request, { projectId: 'proj-1' })).toBe(true);
    expect(isTaskAuthorized(request, { projectId: 'proj-2' })).toBe(true);
    expect(isTaskAuthorized(request, { projectId: 'proj-3' })).toBe(true);
    expect(isTaskAuthorized(request, { projectId: 'proj-4' })).toBe(false);
  });
});

describe('hasNotesAccess', () => {
  it('should return true when notes access is granted', () => {
    const scope: ResolvedAccessScope = {
      projectIds: new Set(),
      hasNotesAccess: true,
      sdIds: new Set(['sd-1']),
      folderIds: null,
      hasSdAdminAccess: false,
      hasEventsSubscribeAccess: false,
    };
    expect(hasNotesAccess({ resolvedScope: scope })).toBe(true);
  });

  it('should return false when notes access is not granted', () => {
    const scope: ResolvedAccessScope = {
      projectIds: new Set(['proj-1']),
      hasNotesAccess: false,
      sdIds: new Set(),
      folderIds: null,
      hasSdAdminAccess: false,
      hasEventsSubscribeAccess: false,
    };
    expect(hasNotesAccess({ resolvedScope: scope })).toBe(false);
  });

  it('should return true when resolvedScope is undefined', () => {
    expect(hasNotesAccess({} as { resolvedScope?: ResolvedAccessScope })).toBe(true);
  });
});

describe('isNoteAuthorized', () => {
  it('should return false when notes access is not granted', () => {
    const scope: ResolvedAccessScope = {
      projectIds: new Set(),
      hasNotesAccess: false,
      sdIds: new Set(['sd-1']),
      folderIds: null,
      hasSdAdminAccess: false,
      hasEventsSubscribeAccess: false,
    };
    expect(isNoteAuthorized({ resolvedScope: scope }, { sdId: 'sd-1' })).toBe(false);
  });

  it('should return false when SD is not in scope', () => {
    const scope: ResolvedAccessScope = {
      projectIds: new Set(),
      hasNotesAccess: true,
      sdIds: new Set(['sd-1']),
      folderIds: null,
      hasSdAdminAccess: false,
      hasEventsSubscribeAccess: false,
    };
    expect(isNoteAuthorized({ resolvedScope: scope }, { sdId: 'sd-other' })).toBe(false);
  });

  it('should return true for a note in an authorized SD (no folder scoping)', () => {
    const scope: ResolvedAccessScope = {
      projectIds: new Set(),
      hasNotesAccess: true,
      sdIds: new Set(['sd-1']),
      folderIds: null,
      hasSdAdminAccess: false,
      hasEventsSubscribeAccess: false,
    };
    expect(isNoteAuthorized({ resolvedScope: scope }, { sdId: 'sd-1' })).toBe(true);
    expect(
      isNoteAuthorized({ resolvedScope: scope }, { sdId: 'sd-1', folderId: 'any-folder' })
    ).toBe(true);
  });

  it('should enforce folder scoping when folderIds is set', () => {
    const scope: ResolvedAccessScope = {
      projectIds: new Set(),
      hasNotesAccess: true,
      sdIds: new Set(['sd-1']),
      folderIds: new Set(['folder-a', 'folder-b']),
      hasSdAdminAccess: false,
      hasEventsSubscribeAccess: false,
    };
    expect(isNoteAuthorized({ resolvedScope: scope }, { sdId: 'sd-1', folderId: 'folder-a' })).toBe(
      true
    );
    expect(isNoteAuthorized({ resolvedScope: scope }, { sdId: 'sd-1', folderId: 'folder-b' })).toBe(
      true
    );
    expect(isNoteAuthorized({ resolvedScope: scope }, { sdId: 'sd-1', folderId: 'folder-c' })).toBe(
      false
    );
  });

  it('should deny root-level notes (no folder) when folder-scoped', () => {
    const scope: ResolvedAccessScope = {
      projectIds: new Set(),
      hasNotesAccess: true,
      sdIds: new Set(['sd-1']),
      folderIds: new Set(['folder-a']),
      hasSdAdminAccess: false,
      hasEventsSubscribeAccess: false,
    };
    expect(isNoteAuthorized({ resolvedScope: scope }, { sdId: 'sd-1', folderId: null })).toBe(
      false
    );
    expect(isNoteAuthorized({ resolvedScope: scope }, { sdId: 'sd-1' })).toBe(false);
  });

  it('should return true when resolvedScope is undefined', () => {
    expect(isNoteAuthorized({} as { resolvedScope?: ResolvedAccessScope }, { sdId: 'sd-1' })).toBe(
      true
    );
  });
});

describe('isSdAuthorized', () => {
  it('should return true for an authorized SD', () => {
    const scope: ResolvedAccessScope = {
      projectIds: new Set(),
      hasNotesAccess: true,
      sdIds: new Set(['sd-1', 'sd-2']),
      folderIds: null,
      hasSdAdminAccess: false,
      hasEventsSubscribeAccess: false,
    };
    expect(isSdAuthorized({ resolvedScope: scope }, 'sd-1')).toBe(true);
    expect(isSdAuthorized({ resolvedScope: scope }, 'sd-2')).toBe(true);
  });

  it('should return false for an unauthorized SD', () => {
    const scope: ResolvedAccessScope = {
      projectIds: new Set(),
      hasNotesAccess: true,
      sdIds: new Set(['sd-1']),
      folderIds: null,
      hasSdAdminAccess: false,
      hasEventsSubscribeAccess: false,
    };
    expect(isSdAuthorized({ resolvedScope: scope }, 'sd-other')).toBe(false);
  });

  it('should return false when notes access is not granted', () => {
    const scope: ResolvedAccessScope = {
      projectIds: new Set(['proj-1']),
      hasNotesAccess: false,
      sdIds: new Set(['sd-1']),
      folderIds: null,
      hasSdAdminAccess: false,
      hasEventsSubscribeAccess: false,
    };
    expect(isSdAuthorized({ resolvedScope: scope }, 'sd-1')).toBe(false);
  });

  it('should return true when resolvedScope is undefined', () => {
    expect(isSdAuthorized({} as { resolvedScope?: ResolvedAccessScope }, 'sd-1')).toBe(true);
  });
});
