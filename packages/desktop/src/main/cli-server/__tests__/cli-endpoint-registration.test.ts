/**
 * @jest-environment node
 *
 * Tests verifying that:
 * 1. The registry check throws at startup for unregistered mutating endpoints
 * 2. All entries in CLI_MUTATING_ENDPOINTS have corresponding registered routes
 *    in the created CLI server
 *
 * @see ADR/testing/cli-endpoint-sync-coverage.md
 */

jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

jest.mock('../../sync-note-indexes.js', () => ({
  syncNoteIndexes: jest.fn().mockResolvedValue(undefined),
}));

import { assertMutatingEndpointInRegistry } from '../cli-server';
import { CLI_MUTATING_ENDPOINTS } from '../cli-endpoint-registry';
import { createCLIServer } from '../cli-server';
import { join } from 'path';
import { tmpdir } from 'os';

describe('CLI mutating endpoint registration enforcement', () => {
  describe('assertMutatingEndpointInRegistry', () => {
    it('does not throw for registered endpoints', () => {
      for (const entry of CLI_MUTATING_ENDPOINTS) {
        expect(() => assertMutatingEndpointInRegistry(entry.method, entry.path)).not.toThrow();
      }
    });

    it('throws for an unregistered mutating endpoint', () => {
      expect(() => assertMutatingEndpointInRegistry('POST', '/cli/nonexistent-mutation')).toThrow(
        /not in the registry/i
      );
    });

    it('throws with a message that names the registry file', () => {
      expect(() => assertMutatingEndpointInRegistry('DELETE', '/cli/some-new-endpoint')).toThrow(
        /cli-endpoint-registry\.json/i
      );
    });

    it('is case-sensitive for method', () => {
      // Registry uses uppercase methods — lowercase should not match
      expect(() => assertMutatingEndpointInRegistry('post' as 'POST', '/cli/notes')).toThrow(
        /not in the registry/i
      );
    });
  });

  describe('createCLIServer route coverage', () => {
    let fastify: Awaited<ReturnType<typeof createCLIServer>>;

    beforeAll(async () => {
      const socketPath = join(tmpdir(), `test-cli-reg-${Date.now()}.sock`);
      fastify = await createCLIServer({ socketPath });
      await fastify.ready();
    });

    afterAll(async () => {
      await fastify.close();
    });

    it('has a registered route for every entry in CLI_MUTATING_ENDPOINTS', () => {
      const missing: string[] = [];

      for (const entry of CLI_MUTATING_ENDPOINTS) {
        // Fastify 5: hasRoute checks if a route is registered
        const exists = fastify.hasRoute({ method: entry.method, url: entry.path });
        if (!exists) {
          missing.push(`${entry.method} ${entry.path}`);
        }
      }

      expect(missing).toEqual([]);
    });
  });
});
