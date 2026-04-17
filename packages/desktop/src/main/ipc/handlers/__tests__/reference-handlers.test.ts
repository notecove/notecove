/**
 * Reference IPC Handler Tests
 *
 * Tests for reference operations: create, update, delete, get, listBySD, getByCitekey.
 *
 * Write operations use per-item ReferenceDoc from CRDTManager.
 * Read operations use the SQLite cache (ReferenceRepository).
 */

import type { HandlerContext } from '../types';
import type { ReferenceCache } from '../../../database/reference-repository';
import type { CreateReferenceInput, UpdateReferenceInput, ReferenceType } from '@notecove/shared';

// Mock electron
jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
    removeHandler: jest.fn(),
  },
}));

// Mock EntitlementError
jest.mock('../../../entitlements/entitlement-error', () => ({
  EntitlementError: class EntitlementError extends Error {
    constructor(feature: string) {
      super(`Not entitled to feature: ${feature}`);
      this.name = 'EntitlementError';
    }
  },
}));

// Create a mock ReferenceDoc instance
const mockReferenceDocInstance = {
  initialize: jest.fn(),
  update: jest.fn(),
  markDeleted: jest.fn(),
  getRecord: jest.fn(),
  isInitialized: jest.fn().mockReturnValue(false),
  encodeStateAsUpdate: jest.fn().mockReturnValue(new Uint8Array([1, 2, 3])),
  destroy: jest.fn(),
  doc: {},
};

// Mock @notecove/shared — keep ReferenceDoc constructor mock
jest.mock('@notecove/shared', () => {
  const actual = jest.requireActual<Record<string, unknown>>('@notecove/shared');
  return {
    ...actual,
    ReferenceDoc: jest.fn().mockImplementation(() => mockReferenceDocInstance),
  };
});

import { ipcMain } from 'electron';
import { registerReferenceHandlers, unregisterReferenceHandlers } from '../reference-handlers';

// ============================================================
// Test data helpers
// ============================================================

function createMockReferenceCache(overrides: Partial<ReferenceCache> = {}): ReferenceCache {
  return {
    id: 'ref-001',
    sdId: 'sd-1',
    citekey: 'smith2024',
    title: 'A Test Reference',
    authorsJson: JSON.stringify(['Alice Smith']),
    year: 2024,
    abstract: 'Abstract text',
    journal: 'Test Journal',
    doi: '10.1234/test',
    url: 'https://example.com',
    type: 'article',
    tagsJson: JSON.stringify([]),
    sourceFile: '',
    created: 1000,
    modified: 2000,
    deleted: false,
    ...overrides,
  };
}

function createMockCreateInput(): CreateReferenceInput & { id: string } {
  return {
    id: 'ref-001',
    sdId: 'sd-1',
    citekey: 'smith2024',
    title: 'A Test Reference',
    authors: ['Alice Smith'],
    year: 2024,
    abstract: 'Abstract text',
    journal: 'Test Journal',
    doi: '10.1234/test',
    url: 'https://example.com',
    type: 'article' as ReferenceType,
    tags: [],
    sourceFile: '',
  };
}

// ============================================================
// Context factory
// ============================================================

interface MockContextOptions {
  /**
   * Entitlement service override.
   * - Omit → default entitled (all existing tests pass through)
   * - null → simulate no service (requireBibtex throws)
   * - object → use provided mock
   */
  entitlementService?: { isFeatureEntitled: jest.Mock } | null;
}

const ENTITLED_SERVICE = { isFeatureEntitled: jest.fn().mockReturnValue(true) };

function createMockContext(opts: MockContextOptions = {}): {
  ctx: HandlerContext;
  referenceRepo: {
    getReference: jest.Mock;
    getReferenceByCitekey: jest.Mock;
    getReferencesForSD: jest.Mock;
    upsertReference: jest.Mock;
    deleteReference: jest.Mock;
  };
} {
  const referenceRepo = {
    getReference: jest.fn().mockResolvedValue(null),
    getReferenceByCitekey: jest.fn().mockResolvedValue(null),
    getReferencesForSD: jest.fn().mockResolvedValue([]),
    upsertReference: jest.fn().mockResolvedValue(undefined),
    deleteReference: jest.fn().mockResolvedValue(undefined),
  };

  const database = {
    getReferenceRepository: jest.fn().mockReturnValue(referenceRepo),
  };

  const crdtManager = {
    loadReferenceDoc: jest.fn().mockResolvedValue(mockReferenceDocInstance),
    getReferenceDoc: jest.fn().mockReturnValue(undefined),
  };

  // Default: entitled unless caller explicitly passes null
  const entitlementService =
    'entitlementService' in opts ? opts.entitlementService : ENTITLED_SERVICE;

  const ctx = {
    database,
    crdtManager,
    storageManager: {},
    broadcastToAll: jest.fn(),
    configManager: {},
    diagnosticsManager: {},
    backupManager: {},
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

  return { ctx, referenceRepo };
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

describe('ReferenceHandlers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockReferenceDocInstance.isInitialized.mockReturnValue(false);
    mockReferenceDocInstance.getRecord.mockReturnValue(null);
  });

  // ----------------------------------------------------------
  // Registration / unregistration
  // ----------------------------------------------------------

  describe('registerReferenceHandlers', () => {
    it('registers all expected IPC channels', () => {
      const { ctx } = createMockContext();
      registerReferenceHandlers(ctx);

      const expectedChannels = [
        'reference:create',
        'reference:update',
        'reference:delete',
        'reference:get',
        'reference:listBySD',
        'reference:getByCitekey',
      ];

      for (const channel of expectedChannels) {
        expect(ipcMain.handle).toHaveBeenCalledWith(channel, expect.any(Function));
      }
    });
  });

  describe('unregisterReferenceHandlers', () => {
    it('unregisters all IPC channels', () => {
      unregisterReferenceHandlers();

      const expectedChannels = [
        'reference:create',
        'reference:update',
        'reference:delete',
        'reference:get',
        'reference:listBySD',
        'reference:getByCitekey',
      ];

      for (const channel of expectedChannels) {
        expect(ipcMain.removeHandler).toHaveBeenCalledWith(channel);
      }
    });
  });

  // ----------------------------------------------------------
  // reference:create
  // ----------------------------------------------------------

  describe('reference:create', () => {
    it('loads the ReferenceDoc, calls initialize, broadcasts, and returns the record', async () => {
      const { ctx } = createMockContext();
      registerReferenceHandlers(ctx);

      const input = createMockCreateInput();
      mockReferenceDocInstance.getRecord.mockReturnValue({
        ...input,
        created: 1000,
        modified: 1000,
        deleted: false,
      });

      const handler = getRegisteredHandler('reference:create');
      const result = await handler({} as unknown, input.sdId, input);

      expect(ctx.crdtManager.loadReferenceDoc).toHaveBeenCalledWith(input.sdId, input.id);
      expect(mockReferenceDocInstance.initialize).toHaveBeenCalledWith(input);
      expect(ctx.broadcastToAll).toHaveBeenCalledWith('reference.updated', {
        sdId: input.sdId,
        operation: 'create',
        referenceId: input.id,
      });
      expect(result).not.toBeNull();
    });

    it('throws if the reference is already initialized', async () => {
      const { ctx } = createMockContext();
      mockReferenceDocInstance.isInitialized.mockReturnValue(true);
      registerReferenceHandlers(ctx);

      const input = createMockCreateInput();
      const handler = getRegisteredHandler('reference:create');

      await expect(handler({} as unknown, input.sdId, input)).rejects.toThrow(/already exists/i);
    });

    it('triggers export after create', async () => {
      const { ctx } = createMockContext();
      registerReferenceHandlers(ctx);

      const input = createMockCreateInput();
      const handler = getRegisteredHandler('reference:create');
      await handler({} as unknown, input.sdId, input);

      expect(ctx.bibTeXWatcher.triggerExport).toHaveBeenCalledWith(input.sdId);
    });
  });

  // ----------------------------------------------------------
  // reference:update
  // ----------------------------------------------------------

  describe('reference:update', () => {
    it('loads the ReferenceDoc, calls update, and broadcasts', async () => {
      const { ctx } = createMockContext();
      registerReferenceHandlers(ctx);

      const updates: UpdateReferenceInput = { title: 'New Title' };
      const handler = getRegisteredHandler('reference:update');
      await handler({} as unknown, 'sd-1', 'ref-001', updates);

      expect(ctx.crdtManager.loadReferenceDoc).toHaveBeenCalledWith('sd-1', 'ref-001');
      expect(mockReferenceDocInstance.update).toHaveBeenCalledWith(updates);
      expect(ctx.broadcastToAll).toHaveBeenCalledWith('reference.updated', {
        sdId: 'sd-1',
        operation: 'update',
        referenceId: 'ref-001',
      });
    });

    it('triggers export after update', async () => {
      const { ctx } = createMockContext();
      registerReferenceHandlers(ctx);

      const handler = getRegisteredHandler('reference:update');
      await handler({} as unknown, 'sd-1', 'ref-001', { title: 'New' });

      expect(ctx.bibTeXWatcher.triggerExport).toHaveBeenCalledWith('sd-1');
    });
  });

  // ----------------------------------------------------------
  // reference:delete
  // ----------------------------------------------------------

  describe('reference:delete', () => {
    it('loads the ReferenceDoc, calls markDeleted, and broadcasts', async () => {
      const { ctx } = createMockContext();
      registerReferenceHandlers(ctx);

      const handler = getRegisteredHandler('reference:delete');
      await handler({} as unknown, 'sd-1', 'ref-001');

      expect(ctx.crdtManager.loadReferenceDoc).toHaveBeenCalledWith('sd-1', 'ref-001');
      expect(mockReferenceDocInstance.markDeleted).toHaveBeenCalled();
      expect(ctx.broadcastToAll).toHaveBeenCalledWith('reference.updated', {
        sdId: 'sd-1',
        operation: 'delete',
        referenceId: 'ref-001',
      });
    });

    it('triggers export after delete', async () => {
      const { ctx } = createMockContext();
      registerReferenceHandlers(ctx);

      const handler = getRegisteredHandler('reference:delete');
      await handler({} as unknown, 'sd-1', 'ref-001');

      expect(ctx.bibTeXWatcher.triggerExport).toHaveBeenCalledWith('sd-1');
    });
  });

  // ----------------------------------------------------------
  // reference:get
  // ----------------------------------------------------------

  describe('reference:get', () => {
    it('returns null when reference not in SQLite cache', async () => {
      const { ctx, referenceRepo } = createMockContext();
      referenceRepo.getReference.mockResolvedValue(null);
      registerReferenceHandlers(ctx);

      const handler = getRegisteredHandler('reference:get');
      const result = await handler({} as unknown, 'ref-001');

      expect(referenceRepo.getReference).toHaveBeenCalledWith('ref-001');
      expect(result).toBeNull();
    });

    it('returns the cached reference when found', async () => {
      const { ctx, referenceRepo } = createMockContext();
      const cached = createMockReferenceCache();
      referenceRepo.getReference.mockResolvedValue(cached);
      registerReferenceHandlers(ctx);

      const handler = getRegisteredHandler('reference:get');
      const result = await handler({} as unknown, 'ref-001');

      expect(result).toEqual(cached);
    });
  });

  // ----------------------------------------------------------
  // reference:listBySD
  // ----------------------------------------------------------

  describe('reference:listBySD', () => {
    it('returns all non-deleted references for an SD', async () => {
      const { ctx, referenceRepo } = createMockContext();
      const refs = [createMockReferenceCache(), createMockReferenceCache({ id: 'ref-002' })];
      referenceRepo.getReferencesForSD.mockResolvedValue(refs);
      registerReferenceHandlers(ctx);

      const handler = getRegisteredHandler('reference:listBySD');
      const result = await handler({} as unknown, 'sd-1');

      expect(referenceRepo.getReferencesForSD).toHaveBeenCalledWith('sd-1', undefined);
      expect(result).toEqual(refs);
    });

    it('passes includeDeleted option when provided', async () => {
      const { ctx, referenceRepo } = createMockContext();
      referenceRepo.getReferencesForSD.mockResolvedValue([]);
      registerReferenceHandlers(ctx);

      const handler = getRegisteredHandler('reference:listBySD');
      await handler({} as unknown, 'sd-1', { includeDeleted: true });

      expect(referenceRepo.getReferencesForSD).toHaveBeenCalledWith('sd-1', {
        includeDeleted: true,
      });
    });
  });

  // ----------------------------------------------------------
  // reference:getByCitekey
  // ----------------------------------------------------------

  describe('reference:getByCitekey', () => {
    it('returns null when not found', async () => {
      const { ctx, referenceRepo } = createMockContext();
      referenceRepo.getReferenceByCitekey.mockResolvedValue(null);
      registerReferenceHandlers(ctx);

      const handler = getRegisteredHandler('reference:getByCitekey');
      const result = await handler({} as unknown, 'sd-1', 'unknown2024');

      expect(referenceRepo.getReferenceByCitekey).toHaveBeenCalledWith('sd-1', 'unknown2024');
      expect(result).toBeNull();
    });

    it('returns the cached reference when found by citekey', async () => {
      const { ctx, referenceRepo } = createMockContext();
      const cached = createMockReferenceCache();
      referenceRepo.getReferenceByCitekey.mockResolvedValue(cached);
      registerReferenceHandlers(ctx);

      const handler = getRegisteredHandler('reference:getByCitekey');
      const result = await handler({} as unknown, 'sd-1', 'smith2024');

      expect(result).toEqual(cached);
    });
  });

  // ----------------------------------------------------------
  // Entitlement gating
  // ----------------------------------------------------------

  describe('entitlement gating', () => {
    const ALL_REFERENCE_CHANNELS = [
      'reference:create',
      'reference:update',
      'reference:delete',
      'reference:get',
      'reference:listBySD',
      'reference:getByCitekey',
    ] as const;

    it('throws when entitlementService is absent', async () => {
      const { ctx } = createMockContext({ entitlementService: null });
      registerReferenceHandlers(ctx);

      for (const channel of ALL_REFERENCE_CHANNELS) {
        const handler = getRegisteredHandler(channel);
        await expect(handler({} as unknown, 'sd-1')).rejects.toThrow();
      }
    });

    it('throws when BIBTEX feature is not entitled', async () => {
      const { ctx } = createMockContext({
        entitlementService: { isFeatureEntitled: jest.fn().mockReturnValue(false) },
      });
      registerReferenceHandlers(ctx);

      for (const channel of ALL_REFERENCE_CHANNELS) {
        const handler = getRegisteredHandler(channel);
        await expect(handler({} as unknown, 'sd-1')).rejects.toThrow();
      }
    });

    it('succeeds when BIBTEX feature is entitled (listBySD returns array)', async () => {
      const { ctx, referenceRepo } = createMockContext({
        entitlementService: { isFeatureEntitled: jest.fn().mockReturnValue(true) },
      });
      registerReferenceHandlers(ctx);
      referenceRepo.getReferencesForSD.mockResolvedValue([]);

      const handler = getRegisteredHandler('reference:listBySD');
      await expect(handler({} as unknown, 'sd-1')).resolves.toEqual([]);
    });
  });
});
