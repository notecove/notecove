/**
 * License Handlers
 *
 * IPC handlers for license activation, deactivation, and status queries.
 * All channels follow the `license:*` naming convention per event-naming-convention.md.
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { HandlerContext } from './types';
import type { LicenseStatus } from '../../entitlements/desktop-entitlement-service';

/**
 * Register all license IPC handlers
 */
export function registerLicenseHandlers(ctx: HandlerContext): void {
  ipcMain.handle('license:getStatus', handleGetStatus(ctx));
  ipcMain.handle('license:activate', handleActivate(ctx));
  ipcMain.handle('license:deactivate', handleDeactivate(ctx));
}

/**
 * Unregister all license IPC handlers
 */
export function unregisterLicenseHandlers(): void {
  ipcMain.removeHandler('license:getStatus');
  ipcMain.removeHandler('license:activate');
  ipcMain.removeHandler('license:deactivate');
}

// =============================================================================
// Handler Factories
// =============================================================================

function handleGetStatus(ctx: HandlerContext) {
  return (_event: IpcMainInvokeEvent): LicenseStatus => {
    if (!ctx.entitlementService) {
      return { active: false };
    }
    return ctx.entitlementService.getLicenseStatus();
  };
}

function handleActivate(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, jwt: string): Promise<{ success: boolean }> => {
    if (!ctx.entitlementService) {
      throw new Error('Entitlement service not available');
    }
    await ctx.entitlementService.activate(jwt);
    ctx.broadcastToAll('license:changed', ctx.entitlementService.getLicenseStatus());
    return { success: true };
  };
}

function handleDeactivate(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent): Promise<{ success: boolean }> => {
    if (!ctx.entitlementService) {
      throw new Error('Entitlement service not available');
    }
    await ctx.entitlementService.deactivate();
    ctx.broadcastToAll('license:changed', { active: false });
    return { success: true };
  };
}
