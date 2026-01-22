import { ipcMain } from 'electron';
import {
  approveCLIAuthRequest,
  denyCLIAuthRequest,
} from '../../cli-auth/cli-auth-handler.js';
import {
  listCLIAuthorizations,
  revokeCLIAuthorization,
} from '../../cli-auth/cli-auth-store.js';

/**
 * Register CLI auth IPC handlers.
 */
export function registerCLIAuthHandlers(): void {
  // Approve CLI auth request
  ipcMain.on('cli-auth-approve', (_event, requestId: string) => {
    approveCLIAuthRequest(requestId);
  });

  // Deny CLI auth request
  ipcMain.on('cli-auth-deny', (_event, requestId: string) => {
    denyCLIAuthRequest(requestId);
  });

  // List all CLI authorizations
  ipcMain.handle('cli-auth:list', () => {
    return listCLIAuthorizations();
  });

  // Revoke a CLI authorization
  ipcMain.handle('cli-auth:revoke', (_event, cwd: string) => {
    revokeCLIAuthorization(cwd);
  });
}
