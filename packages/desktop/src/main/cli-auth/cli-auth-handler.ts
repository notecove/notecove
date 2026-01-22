import { BrowserWindow } from 'electron';
import crypto from 'crypto';
import {
  storeCLIAuthorization,
  type CLIAuthorization,
} from './cli-auth-store.js';

export interface CLIAuthRequest {
  requestId: string;
  projectSlugPrefix: string;
  cwd: string;
}

interface PendingRequest {
  projectSlugPrefix: string;
  cwd: string;
  resolve: (result: { approved: boolean; sharedSecret?: string }) => void;
}

const pendingRequests = new Map<string, PendingRequest>();

/**
 * Handle a CLI access request. Shows auth dialog to user and waits for approval/denial.
 */
export async function handleCLIAuthRequest(
  projectSlugPrefix: string,
  cwd: string
): Promise<{ approved: boolean; sharedSecret?: string }> {
  return new Promise((resolve) => {
    const requestId = crypto.randomUUID();
    pendingRequests.set(requestId, { projectSlugPrefix, cwd, resolve });

    // Show dialog in renderer
    const mainWindow = BrowserWindow.getAllWindows()[0];
    if (!mainWindow) {
      resolve({ approved: false });
      pendingRequests.delete(requestId);
      return;
    }

    mainWindow.webContents.send('cli-auth-request', {
      requestId,
      projectSlugPrefix,
      cwd,
    });
  });
}

/**
 * Approve a CLI auth request, generate shared secret, and store authorization.
 */
export function approveCLIAuthRequest(requestId: string): void {
  const request = pendingRequests.get(requestId);
  if (!request) return;

  // Generate shared secret
  const sharedSecret = crypto.randomBytes(32).toString('hex');

  // Store authorization
  const auth: CLIAuthorization = {
    projectSlugPrefix: request.projectSlugPrefix,
    cwd: request.cwd,
    sharedSecret,
    createdAt: Date.now(),
  };
  storeCLIAuthorization(auth);

  request.resolve({ approved: true, sharedSecret });
  pendingRequests.delete(requestId);
}

/**
 * Deny a CLI auth request.
 */
export function denyCLIAuthRequest(requestId: string): void {
  const request = pendingRequests.get(requestId);
  if (!request) return;

  request.resolve({ approved: false });
  pendingRequests.delete(requestId);
}
