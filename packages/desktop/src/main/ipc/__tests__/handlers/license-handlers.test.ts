/**
 * License Handlers Tests
 */

jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
    removeHandler: jest.fn(),
  },
  BrowserWindow: { getAllWindows: jest.fn(() => []) },
  app: { getPath: jest.fn(() => '/mock/path') },
}));

import { ipcMain } from 'electron';
import {
  registerLicenseHandlers,
  unregisterLicenseHandlers,
} from '../../handlers/license-handlers';
import type { HandlerContext } from '../../handlers/types';
import type { LicenseStatus } from '../../../entitlements/desktop-entitlement-service';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeCtx(
  entitlementService?: Partial<{
    getLicenseStatus: jest.Mock;
    activate: jest.Mock;
    deactivate: jest.Mock;
  }>
): HandlerContext & { broadcastToAll: jest.Mock } {
  const broadcast = jest.fn();
  return {
    broadcastToAll: broadcast,
    createWindow: jest.fn() as any,
    crdtManager: {} as any,
    database: {} as any,
    storageManager: {} as any,
    diagnosticsManager: {} as any,
    configManager: {} as any,
    logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() } as any,
    profileId: 'test-profile',
    discoverImageAcrossSDs: jest.fn() as any,
    eventBus: { emit: jest.fn() } as any,
    bibTeXWatcher: { startAll: jest.fn(), stopAll: jest.fn() } as any,
    openedEventDebouncer: { shouldEmit: jest.fn().mockReturnValue(true), clear: jest.fn() } as any,
    entitlementService: entitlementService as any,
  } as HandlerContext & { broadcastToAll: jest.Mock };
}

function captureHandlers(): Map<string, (...args: unknown[]) => Promise<unknown>> {
  const registry = new Map<string, (...args: unknown[]) => Promise<unknown>>();
  (ipcMain.handle as jest.Mock).mockImplementation(
    (channel: string, handler: (...args: unknown[]) => Promise<unknown>) => {
      registry.set(channel, handler);
    }
  );
  return registry;
}

const MOCK_EVENT = { sender: { id: 1 } } as any;

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('License Handlers', () => {
  beforeEach(() => jest.clearAllMocks());

  describe('registerLicenseHandlers / unregisterLicenseHandlers', () => {
    it('registers and unregisters the three license channels', () => {
      const ctx = makeCtx();
      registerLicenseHandlers(ctx);
      expect(ipcMain.handle).toHaveBeenCalledWith('license:getStatus', expect.any(Function));
      expect(ipcMain.handle).toHaveBeenCalledWith('license:activate', expect.any(Function));
      expect(ipcMain.handle).toHaveBeenCalledWith('license:deactivate', expect.any(Function));

      unregisterLicenseHandlers();
      expect(ipcMain.removeHandler).toHaveBeenCalledWith('license:getStatus');
      expect(ipcMain.removeHandler).toHaveBeenCalledWith('license:activate');
      expect(ipcMain.removeHandler).toHaveBeenCalledWith('license:deactivate');
    });
  });

  describe('license:getStatus', () => {
    it('returns inactive when no entitlement service', async () => {
      const registry = captureHandlers();
      const ctx = makeCtx(undefined);
      registerLicenseHandlers(ctx);
      const handler = registry.get('license:getStatus')!;
      const result = await handler(MOCK_EVENT);
      expect(result).toEqual({ active: false });
    });

    it('delegates to entitlementService.getLicenseStatus()', async () => {
      const status: LicenseStatus = {
        active: true,
        email: 'a@b.com',
        features: ['bibtex'],
        licenseType: 'one_time',
      };
      const registry = captureHandlers();
      const ctx = makeCtx({ getLicenseStatus: jest.fn().mockReturnValue(status) });
      registerLicenseHandlers(ctx);
      const handler = registry.get('license:getStatus')!;
      const result = await handler(MOCK_EVENT);
      expect(result).toEqual(status);
    });
  });

  describe('license:activate', () => {
    it('calls activate, broadcasts license:changed, returns success', async () => {
      const status: LicenseStatus = {
        active: true,
        email: 'a@b.com',
        features: ['bibtex'],
        licenseType: 'one_time',
      };
      const svc = {
        activate: jest.fn().mockResolvedValue(undefined),
        getLicenseStatus: jest.fn().mockReturnValue(status),
      };
      const registry = captureHandlers();
      const ctx = makeCtx(svc);
      registerLicenseHandlers(ctx);
      const handler = registry.get('license:activate')!;
      const result = await handler(MOCK_EVENT, 'my-jwt');
      expect(svc.activate).toHaveBeenCalledWith('my-jwt');
      expect(ctx.broadcastToAll).toHaveBeenCalledWith('license:changed', status);
      expect(result).toEqual({ success: true });
    });

    it('throws when activate throws', async () => {
      const svc = { activate: jest.fn().mockRejectedValue(new Error('bad jwt')) };
      const registry = captureHandlers();
      const ctx = makeCtx(svc);
      registerLicenseHandlers(ctx);
      const handler = registry.get('license:activate')!;
      await expect(handler(MOCK_EVENT, 'bad-jwt')).rejects.toThrow('bad jwt');
    });

    it('throws when no entitlement service', async () => {
      const registry = captureHandlers();
      const ctx = makeCtx(undefined);
      registerLicenseHandlers(ctx);
      const handler = registry.get('license:activate')!;
      await expect(handler(MOCK_EVENT, 'jwt')).rejects.toThrow();
    });
  });

  describe('license:deactivate', () => {
    it('calls deactivate, broadcasts license:changed with inactive, returns success', async () => {
      const svc = { deactivate: jest.fn().mockResolvedValue(undefined) };
      const registry = captureHandlers();
      const ctx = makeCtx(svc);
      registerLicenseHandlers(ctx);
      const handler = registry.get('license:deactivate')!;
      const result = await handler(MOCK_EVENT);
      expect(svc.deactivate).toHaveBeenCalled();
      expect(ctx.broadcastToAll).toHaveBeenCalledWith('license:changed', { active: false });
      expect(result).toEqual({ success: true });
    });

    it('throws when no entitlement service', async () => {
      const registry = captureHandlers();
      const ctx = makeCtx(undefined);
      registerLicenseHandlers(ctx);
      const handler = registry.get('license:deactivate')!;
      await expect(handler(MOCK_EVENT)).rejects.toThrow();
    });
  });
});
