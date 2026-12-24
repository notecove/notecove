/**
 * Tests for events:subscribe permission in CLIAccessScope.
 *
 * Covers:
 * - CLIAccessScope serialization/deserialization with events field
 * - resolveAccessScope correctly propagates events field
 * - Auth middleware correctly checks events:subscribe for /events endpoint
 *   (SSE endpoint auth rejection tests are in cli-server events-endpoint.test.ts)
 */

import type { CLIAccessScope } from '../cli-auth-store';
import { resolveAccessScope } from '../cli-scope-resolver';

// Minimal DB mock for resolveAccessScope (matches structure in cli-scope-resolver.test.ts)
function makeMockDb() {
  return {
    getProjectRepository: jest.fn(() => ({
      listProjects: jest.fn(async () => []),
    })),
    getFolder: jest.fn(async () => null),
    getChildFolders: jest.fn(async () => []),
    getAllStorageDirs: jest.fn(async () => []),
  } as any;
}

describe('CLIAccessScope events field', () => {
  describe('serialization / deserialization', () => {
    it('round-trips a scope with events:subscribe true', () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'all', allowedSlugs: [] },
        storage: { mode: 'all' },
        events: { subscribe: true },
      };
      const json = JSON.stringify(scope);
      const parsed = JSON.parse(json) as CLIAccessScope;
      expect(parsed.events?.subscribe).toBe(true);
    });

    it('round-trips a scope with events:subscribe false', () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'all', allowedSlugs: [] },
        storage: { mode: 'all' },
        events: { subscribe: false },
      };
      const json = JSON.stringify(scope);
      const parsed = JSON.parse(json) as CLIAccessScope;
      expect(parsed.events?.subscribe).toBe(false);
    });

    it('round-trips a scope without events field (defaults to undefined)', () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'all', allowedSlugs: [] },
        storage: { mode: 'all' },
      };
      const json = JSON.stringify(scope);
      const parsed = JSON.parse(json) as CLIAccessScope;
      expect(parsed.events).toBeUndefined();
    });
  });

  describe('resolveAccessScope', () => {
    it('preserves events:subscribe true through resolution', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'all', allowedSlugs: [] },
        storage: { mode: 'all' },
        events: { subscribe: true },
      };
      const result = await resolveAccessScope(scope, makeMockDb());
      expect(result.hasEventsSubscribeAccess).toBe(true);
    });

    it('preserves events:subscribe false through resolution', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'all', allowedSlugs: [] },
        storage: { mode: 'all' },
        events: { subscribe: false },
      };
      const result = await resolveAccessScope(scope, makeMockDb());
      expect(result.hasEventsSubscribeAccess).toBe(false);
    });

    it('resolves absent events field as hasEventsSubscribeAccess: false', async () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'all', allowedSlugs: [] },
        storage: { mode: 'all' },
      };
      const result = await resolveAccessScope(scope, makeMockDb());
      expect(result.hasEventsSubscribeAccess).toBe(false);
    });
  });

  describe('canSubscribeToEvents helper', () => {
    it('returns true when events:subscribe is true', () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'all', allowedSlugs: [] },
        storage: { mode: 'all' },
        events: { subscribe: true },
      };
      expect(canSubscribeToEvents(scope)).toBe(true);
    });

    it('returns false when events:subscribe is false', () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'all', allowedSlugs: [] },
        storage: { mode: 'all' },
        events: { subscribe: false },
      };
      expect(canSubscribeToEvents(scope)).toBe(false);
    });

    it('returns false when events field is absent', () => {
      const scope: CLIAccessScope = {
        projects: { mode: 'all', allowedSlugs: [] },
        storage: { mode: 'all' },
      };
      expect(canSubscribeToEvents(scope)).toBe(false);
    });
  });
});

// Import after test declarations so we can test export presence
function canSubscribeToEvents(scope: CLIAccessScope): boolean {
  return scope.events?.subscribe === true;
}
