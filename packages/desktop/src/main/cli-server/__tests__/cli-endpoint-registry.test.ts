/**
 * Tests for the CLI mutating endpoint registry.
 *
 * Validates the structure and completeness of CLI_MUTATING_ENDPOINTS,
 * which is used to enforce that every mutating CLI endpoint has a
 * corresponding cross-machine sync test.
 *
 * @see ADR/testing/cli-endpoint-sync-coverage.md
 * @see packages/desktop/src/main/cli-server/cli-endpoint-registry.json
 */

import { CLI_MUTATING_ENDPOINTS, type CliMutatingEndpoint } from '../cli-endpoint-registry';

describe('CLI mutating endpoint registry', () => {
  it('is non-empty', () => {
    expect(CLI_MUTATING_ENDPOINTS.length).toBeGreaterThan(0);
  });

  it('has no duplicate method+path entries', () => {
    const seen = new Set<string>();
    const duplicates: string[] = [];
    for (const entry of CLI_MUTATING_ENDPOINTS) {
      const key = `${entry.method} ${entry.path}`;
      if (seen.has(key)) {
        duplicates.push(key);
      }
      seen.add(key);
    }
    expect(duplicates).toEqual([]);
  });

  it('all crossMachineTestFile values are non-empty .spec.ts strings', () => {
    const invalid = CLI_MUTATING_ENDPOINTS.filter(
      (e) => !e.crossMachineTestFile || !e.crossMachineTestFile.endsWith('.spec.ts')
    );
    expect(invalid.map((e) => `${e.method} ${e.path}`)).toEqual([]);
  });

  it('all method values are valid HTTP verbs', () => {
    const validMethods = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);
    const invalid = CLI_MUTATING_ENDPOINTS.filter((e) => !validMethods.has(e.method));
    expect(invalid.map((e) => `${e.method} ${e.path}`)).toEqual([]);
  });

  it('all path values start with /cli/', () => {
    const invalid = CLI_MUTATING_ENDPOINTS.filter((e) => !e.path.startsWith('/cli/'));
    expect(invalid.map((e) => `${e.method} ${e.path}`)).toEqual([]);
  });

  it('all entries have a non-empty description', () => {
    const invalid = CLI_MUTATING_ENDPOINTS.filter(
      (e) => !e.description || e.description.trim() === ''
    );
    expect(invalid.map((e) => `${e.method} ${e.path}`)).toEqual([]);
  });

  it('covers at least the known CRDT-backed entity types', () => {
    const paths = CLI_MUTATING_ENDPOINTS.map((e) => e.path);
    const entityPrefixes = ['/cli/notes', '/cli/tasks', '/cli/folders', '/cli/projects'];
    for (const prefix of entityPrefixes) {
      const covered = paths.some((p) => p.startsWith(prefix));
      expect(covered).toBe(true);
    }
  });

  it('snapshot of all registered endpoints', () => {
    // Snapshot test: adding/removing entries requires updating this snapshot.
    // Run `jest --updateSnapshot` after intentional registry changes.
    const summary = CLI_MUTATING_ENDPOINTS.map(
      (e: CliMutatingEndpoint) => `${e.method} ${e.path}`
    ).sort();
    expect(summary).toMatchSnapshot();
  });
});
