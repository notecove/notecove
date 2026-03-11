/**
 * CLI Auth API: CLI authentication and authorization management
 */

import { ipcRenderer } from 'electron';

export interface CLIAuthRequest {
  requestId: string;
  projectSlugPrefix: string;
  cwd: string;
}

export interface CLIAuthorization {
  projectSlugPrefix: string;
  cwd: string;
  sharedSecret: string;
  createdAt: number;
  allowedFolders?: string[];
}

export const cliAuthApi = {
  /**
   * Listen for CLI auth requests from the main process.
   */
  onAuthRequest: (callback: (request: CLIAuthRequest) => void): (() => void) => {
    const handler = (_event: unknown, request: CLIAuthRequest) => callback(request);
    ipcRenderer.on('cli-auth-request', handler);
    return () => ipcRenderer.off('cli-auth-request', handler);
  },

  /**
   * Approve a CLI auth request.
   */
  approveAuthRequest: (requestId: string): void => {
    ipcRenderer.send('cli-auth-approve', requestId);
  },

  /**
   * Deny a CLI auth request.
   */
  denyAuthRequest: (requestId: string): void => {
    ipcRenderer.send('cli-auth-deny', requestId);
  },

  /**
   * List all CLI authorizations.
   */
  listAuthorizations: (): Promise<CLIAuthorization[]> =>
    ipcRenderer.invoke('cli-auth:list') as Promise<CLIAuthorization[]>,

  /**
   * Revoke a CLI authorization.
   */
  revokeAuthorization: (cwd: string): Promise<void> =>
    ipcRenderer.invoke('cli-auth:revoke', cwd) as Promise<void>,

  /**
   * Store a CLI authorization (test-only, registered when NODE_ENV=test).
   */
  storeAuthorization: (auth: {
    sharedSecret: string;
    cwd: string;
    scope: unknown;
    createdAt: number;
  }): Promise<void> => ipcRenderer.invoke('cli-auth:store', auth) as Promise<void>,
};
