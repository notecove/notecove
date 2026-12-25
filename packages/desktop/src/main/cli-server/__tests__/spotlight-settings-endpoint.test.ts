/**
 * @jest-environment node
 *
 * RED tests for CLAU-df2: GET/POST /cli/settings/spotlight-index-encrypted.
 *
 * Per Plan Questions 2 (Q10/Q12): a single global opt-in setting lets the user include
 * encrypted-SD content in Spotlight while its SD is unlocked (re-excluded on lock).
 * It is forced off and non-interactive in paranoid mode — no override, matching the
 * existing iOS `SpotlightEncryptedSDIndexingPreference` behavior for the macOS companion.
 *
 * Mirrors the existing /cli/settings/auto-lock GET/POST pair exactly.
 */

// Mock electron before any imports
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

jest.mock('../../profile-state', () => ({
  getSelectedProfileMode: jest.fn(() => 'local'),
}));

import { createCLIServer, setCLIServerContext } from '../cli-server';
import { getSelectedProfileMode } from '../../profile-state';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';

function buildMockContext(storedValue: string | null) {
  const state = new Map<string, string>();
  if (storedValue !== null) state.set('spotlightIndexEncryptedSDs', storedValue);

  const database = {
    getState: jest.fn((key: string) => Promise.resolve(state.get(key) ?? null)),
    setState: jest.fn((key: string, value: string) => {
      state.set(key, value);
      return Promise.resolve();
    }),
  };

  const ctx = {
    database,
    crdtManager: {},
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, database };
}

describe('GET/POST /cli/settings/spotlight-index-encrypted', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    (getSelectedProfileMode as jest.Mock).mockReturnValue('local');
    const socketPath = testSocketPath(`spotlight-settings-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  describe('GET', () => {
    it('defaults to disabled, not forced off, in a non-paranoid profile', async () => {
      const { ctx } = buildMockContext(null);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'GET',
        url: '/cli/settings/spotlight-index-encrypted',
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body)).toEqual({ enabled: false, forcedOff: false });
    });

    it('reports the stored enabled value', async () => {
      const { ctx } = buildMockContext('true');
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'GET',
        url: '/cli/settings/spotlight-index-encrypted',
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body)).toEqual({ enabled: true, forcedOff: false });
    });

    it('reports enabled: false, forcedOff: true in paranoid mode, even if previously enabled', async () => {
      (getSelectedProfileMode as jest.Mock).mockReturnValue('paranoid');
      const { ctx } = buildMockContext('true');
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'GET',
        url: '/cli/settings/spotlight-index-encrypted',
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body)).toEqual({ enabled: false, forcedOff: true });
    });

    it('requires authentication', async () => {
      const { ctx } = buildMockContext(null);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'GET',
        url: '/cli/settings/spotlight-index-encrypted',
      });

      expect(res.statusCode).toBe(401);
    });
  });

  describe('POST', () => {
    it('persists enabled: true', async () => {
      const { ctx, database } = buildMockContext(null);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: '/cli/settings/spotlight-index-encrypted',
        headers: { authorization: AUTH_HEADER },
        payload: { enabled: true },
      });

      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body)).toEqual({ enabled: true, forcedOff: false });
      expect(database.setState).toHaveBeenCalledWith('spotlightIndexEncryptedSDs', 'true');
    });

    it('persists enabled: false', async () => {
      const { ctx, database } = buildMockContext('true');
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: '/cli/settings/spotlight-index-encrypted',
        headers: { authorization: AUTH_HEADER },
        payload: { enabled: false },
      });

      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body)).toEqual({ enabled: false, forcedOff: false });
      expect(database.setState).toHaveBeenCalledWith('spotlightIndexEncryptedSDs', 'false');
    });

    it('rejects a non-boolean enabled value', async () => {
      const { ctx } = buildMockContext(null);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: '/cli/settings/spotlight-index-encrypted',
        headers: { authorization: AUTH_HEADER },
        payload: { enabled: 'yes' },
      });

      expect(res.statusCode).toBe(400);
    });

    it('rejects any change in paranoid mode, even to false, as non-interactive/forced-off', async () => {
      (getSelectedProfileMode as jest.Mock).mockReturnValue('paranoid');
      const { ctx, database } = buildMockContext(null);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: '/cli/settings/spotlight-index-encrypted',
        headers: { authorization: AUTH_HEADER },
        payload: { enabled: true },
      });

      expect(res.statusCode).toBe(403);
      expect(database.setState).not.toHaveBeenCalled();
    });

    it('requires SD-admin scope', async () => {
      const { ctx } = buildMockContext(null);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: '/cli/settings/spotlight-index-encrypted',
        // No authorization header
        payload: { enabled: true },
      });

      expect(res.statusCode).toBe(401);
    });
  });
});
