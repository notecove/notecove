import { ipcMain } from 'electron';
import type { DatabaseAdapter } from '@notecove/shared';
import { approveCLIAuthRequest, denyCLIAuthRequest } from '../../cli-auth/cli-auth-handler.js';
import {
  listCLIAuthorizations,
  revokeCLIAuthorization,
  storeCLIAuthorization,
} from '../../cli-auth/cli-auth-store.js';

/**
 * Register CLI auth IPC handlers.
 * @param getDb - Lazy getter for the database adapter (DB may not be available at registration time)
 */
export function registerCLIAuthHandlers(getDb: () => DatabaseAdapter | null): void {
  // Approve CLI auth request
  ipcMain.on('cli-auth-approve', (_event, requestId: string) => {
    const db = getDb();
    if (db) {
      approveCLIAuthRequest(db, requestId).catch((err) => {
        console.error('[CLI Auth] Failed to approve request:', err);
      });
    }
  });

  // Deny CLI auth request
  ipcMain.on('cli-auth-deny', (_event, requestId: string) => {
    denyCLIAuthRequest(requestId);
  });

  // List all CLI authorizations
  ipcMain.handle('cli-auth:list', async () => {
    const db = getDb();
    if (!db) return [];
    return listCLIAuthorizations(db);
  });

  // Revoke a CLI authorization
  ipcMain.handle('cli-auth:revoke', async (_event, cwd: string) => {
    const db = getDb();
    if (!db) return;
    await revokeCLIAuthorization(db, cwd);
  });

  // Test-only: store a CLI authorization (for e2e test seeding)
  if (process.env['NODE_ENV'] === 'test') {
    ipcMain.handle(
      'cli-auth:store',
      async (
        _event,
        auth: { sharedSecret: string; cwd: string; scope: unknown; createdAt: number }
      ) => {
        const db = getDb();
        if (!db) return;
        await storeCLIAuthorization(db, {
          sharedSecret: auth.sharedSecret,
          cwd: auth.cwd,
          scope: auth.scope as import('../../cli-auth/cli-auth-store.js').CLIAccessScope,
          createdAt: auth.createdAt,
        });
      }
    );
  }
}
