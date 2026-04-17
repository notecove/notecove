/**
 * BibTeX IPC Handler Tests
 *
 * Tests for per-SD BibTeX settings: getSettings and setSettings.
 */

import type { HandlerContext } from '../types';

// Mock electron
jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
    removeHandler: jest.fn(),
  },
}));

import { ipcMain } from 'electron';
import { registerBibtexHandlers, unregisterBibtexHandlers } from '../bibtex-handlers';

// ============================================================
// Context factory
// ============================================================

interface MockContextOptions {
  rows?: Record<string, unknown>[];
  /**
   * Mock entitlement service.
   * - Omit → simulate no service configured (all bibtex handlers throw)
   * - Pass `null` explicitly → same as omit
   * - Pass object → use provided mock (default: entitled=true)
   */
  entitlementService?: { isFeatureEntitled: jest.Mock } | null;
}

/** Default entitled service — used by tests that don't care about gating */
const ENTITLED_SERVICE = { isFeatureEntitled: jest.fn().mockReturnValue(true) };

function createMockContext(rowsOrOpts: Record<string, unknown>[] | MockContextOptions = []): {
  ctx: HandlerContext;
  adapter: {
    get: jest.Mock;
    exec: jest.Mock;
  };
} {
  const opts: MockContextOptions = Array.isArray(rowsOrOpts) ? { rows: rowsOrOpts } : rowsOrOpts;
  const rows = opts.rows ?? [];

  // Default: entitled unless caller explicitly opts out by passing null
  const entitlementService =
    'entitlementService' in opts ? opts.entitlementService : ENTITLED_SERVICE;

  const adapter = {
    get: jest.fn().mockResolvedValue(rows[0] ?? null),
    exec: jest.fn().mockResolvedValue(undefined),
  };

  const database = {
    getAdapter: jest.fn().mockReturnValue(adapter),
  };

  const ctx = {
    database,
    crdtManager: {},
    storageManager: {},
    broadcastToAll: jest.fn(),
    configManager: {},
    diagnosticsManager: {},
    profileId: 'test-profile',
    createWindow: jest.fn(),
    discoverImageAcrossSDs: jest.fn(),
    bibTeXWatcher: {
      updateWatcher: jest.fn(),
      triggerExport: jest.fn(),
      startAll: jest.fn().mockResolvedValue(undefined),
      stopAll: jest.fn().mockReturnValue(undefined),
    },
    openedEventDebouncer: { shouldEmit: jest.fn().mockReturnValue(true), clear: jest.fn() },
    ...(entitlementService ? { entitlementService } : {}),
  } as unknown as HandlerContext;

  return { ctx, adapter };
}

// ============================================================
// Helper to retrieve registered handler by channel name
// ============================================================

function getRegisteredHandler(channel: string): (...args: unknown[]) => Promise<unknown> {
  const calls = (ipcMain.handle as jest.Mock).mock.calls;
  const match = calls.find((call: unknown[]) => call[0] === channel);
  if (!match) {
    throw new Error(`No handler registered for channel: ${channel}`);
  }
  return match[1] as (...args: unknown[]) => Promise<unknown>;
}

// ============================================================
// Tests
// ============================================================

describe('BibtexHandlers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // ----------------------------------------------------------
  // Registration / unregistration
  // ----------------------------------------------------------

  describe('registerBibtexHandlers', () => {
    it('registers all expected IPC channels', () => {
      const { ctx } = createMockContext();
      registerBibtexHandlers(ctx);

      expect(ipcMain.handle).toHaveBeenCalledWith('bibtex:getSettings', expect.any(Function));
      expect(ipcMain.handle).toHaveBeenCalledWith('bibtex:setSettings', expect.any(Function));
    });
  });

  describe('unregisterBibtexHandlers', () => {
    it('unregisters all IPC channels', () => {
      unregisterBibtexHandlers();

      expect(ipcMain.removeHandler).toHaveBeenCalledWith('bibtex:getSettings');
      expect(ipcMain.removeHandler).toHaveBeenCalledWith('bibtex:setSettings');
    });
  });

  // ----------------------------------------------------------
  // bibtex:getSettings
  // ----------------------------------------------------------

  describe('bibtex:getSettings', () => {
    it('returns { bibPath: null } when no path is set', async () => {
      const { ctx } = createMockContext([{ bibtex_path: null, citation_style: null }]);
      registerBibtexHandlers(ctx);

      const handler = getRegisteredHandler('bibtex:getSettings');
      const result = await handler({} as unknown, 'sd-1');

      expect(result).toEqual({ bibPath: null, citationStyle: 'apa' });
    });

    it('returns { bibPath: null } when SD row not found', async () => {
      const { ctx } = createMockContext([]);
      registerBibtexHandlers(ctx);

      const handler = getRegisteredHandler('bibtex:getSettings');
      const result = await handler({} as unknown, 'sd-1');

      expect(result).toEqual({ bibPath: null, citationStyle: 'apa' });
    });

    it('returns the bib path when one is set', async () => {
      const { ctx } = createMockContext([
        { bibtex_path: '/path/to/refs.bib', citation_style: null },
      ]);
      registerBibtexHandlers(ctx);

      const handler = getRegisteredHandler('bibtex:getSettings');
      const result = await handler({} as unknown, 'sd-1');

      expect(result).toEqual({ bibPath: '/path/to/refs.bib', citationStyle: 'apa' });
    });

    it('queries with the correct SQL and sdId', async () => {
      const { ctx, adapter } = createMockContext([{ bibtex_path: null, citation_style: null }]);
      registerBibtexHandlers(ctx);

      const handler = getRegisteredHandler('bibtex:getSettings');
      await handler({} as unknown, 'sd-abc');

      expect(adapter.get).toHaveBeenCalledWith(
        'SELECT bibtex_path, citation_style FROM storage_dirs WHERE id = ?',
        ['sd-abc']
      );
    });
  });

  // ----------------------------------------------------------
  // bibtex:setSettings
  // ----------------------------------------------------------

  describe('bibtex:setSettings', () => {
    it('calls the correct UPDATE query with the bib path', async () => {
      const { ctx, adapter } = createMockContext();
      registerBibtexHandlers(ctx);

      const handler = getRegisteredHandler('bibtex:setSettings');
      await handler({} as unknown, 'sd-1', '/some/path.bib');

      expect(adapter.exec).toHaveBeenCalledWith(
        'UPDATE storage_dirs SET bibtex_path = ?, citation_style = ? WHERE id = ?',
        ['/some/path.bib', null, 'sd-1']
      );
    });

    it('calls the correct UPDATE query with null to clear the path', async () => {
      const { ctx, adapter } = createMockContext();
      registerBibtexHandlers(ctx);

      const handler = getRegisteredHandler('bibtex:setSettings');
      await handler({} as unknown, 'sd-1', null);

      expect(adapter.exec).toHaveBeenCalledWith(
        'UPDATE storage_dirs SET bibtex_path = ?, citation_style = ? WHERE id = ?',
        [null, null, 'sd-1']
      );
    });

    it('returns undefined (void)', async () => {
      const { ctx } = createMockContext();
      registerBibtexHandlers(ctx);

      const handler = getRegisteredHandler('bibtex:setSettings');
      const result = await handler({} as unknown, 'sd-1', '/path.bib');

      expect(result).toBeUndefined();
    });

    it('calls updateWatcher with sdId and new bibPath', async () => {
      const { ctx } = createMockContext();
      registerBibtexHandlers(ctx);

      const handler = getRegisteredHandler('bibtex:setSettings');
      await handler({} as unknown, 'sd-1', '/new/path.bib');

      expect(ctx.bibTeXWatcher.updateWatcher).toHaveBeenCalledWith('sd-1', '/new/path.bib');
    });

    it('calls updateWatcher with null when clearing the path', async () => {
      const { ctx } = createMockContext();
      registerBibtexHandlers(ctx);

      const handler = getRegisteredHandler('bibtex:setSettings');
      await handler({} as unknown, 'sd-1', null);

      expect(ctx.bibTeXWatcher.updateWatcher).toHaveBeenCalledWith('sd-1', null);
    });
  });

  // ----------------------------------------------------------
  // Entitlement gating
  // ----------------------------------------------------------

  describe('entitlement gating', () => {
    const BIBTEX_CHANNELS = ['bibtex:getSettings', 'bibtex:setSettings', 'bibtex:reload'];

    it('throws when entitlementService is absent', async () => {
      // Explicitly pass null to simulate no service configured
      const { ctx } = createMockContext({ rows: [], entitlementService: null });
      registerBibtexHandlers(ctx);

      for (const channel of BIBTEX_CHANNELS) {
        const handler = getRegisteredHandler(channel);
        await expect(handler({} as unknown, 'sd-1')).rejects.toThrow();
      }
    });

    it('throws when BIBTEX feature is not entitled', async () => {
      const { ctx } = createMockContext({
        rows: [{ bibtex_path: null, citation_style: null }],
        entitlementService: { isFeatureEntitled: jest.fn().mockReturnValue(false) },
      });
      registerBibtexHandlers(ctx);

      for (const channel of BIBTEX_CHANNELS) {
        const handler = getRegisteredHandler(channel);
        await expect(handler({} as unknown, 'sd-1')).rejects.toThrow();
      }
    });

    it('succeeds when BIBTEX feature is entitled', async () => {
      const { ctx } = createMockContext({
        rows: [{ bibtex_path: null, citation_style: null }],
        entitlementService: { isFeatureEntitled: jest.fn().mockReturnValue(true) },
      });
      registerBibtexHandlers(ctx);

      const handler = getRegisteredHandler('bibtex:getSettings');
      await expect(handler({} as unknown, 'sd-1')).resolves.toEqual({
        bibPath: null,
        citationStyle: 'apa',
      });
    });
  });
});
