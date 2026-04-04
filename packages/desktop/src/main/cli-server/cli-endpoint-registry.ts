/**
 * CLI Mutating Endpoint Registry
 *
 * Canonical list of all CLI endpoints that write to CRDT-backed state.
 * Every entry must have a cross-machine E2E sync test file.
 *
 * Used by:
 * - `registerMutating()` in cli-server.ts: throws at startup if an endpoint
 *   is registered without appearing in this registry
 * - `tools/check-cli-endpoint-sync-coverage.js`: CI script that verifies
 *   all crossMachineTestFile values exist on disk
 *
 * Non-mutating endpoints (auth, open, reindex, storage-dirs) are NOT listed
 * here — they use plain fastify route registration.
 *
 * @see ADR/testing/cli-endpoint-sync-coverage.md
 */

import registryData from './cli-endpoint-registry.json';

export interface CliMutatingEndpoint {
  /** HTTP method */
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  /** Fastify route path (e.g. '/cli/notes/:noteId') */
  path: string;
  /** Filename of the cross-machine E2E test (relative to packages/desktop/e2e/) */
  crossMachineTestFile: string;
  /** Human-readable description for error messages */
  description: string;
}

export const CLI_MUTATING_ENDPOINTS: CliMutatingEndpoint[] = registryData as CliMutatingEndpoint[];
