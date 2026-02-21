import { dialog } from 'electron';
import crypto from 'crypto';
import {
  storeCLIAuthorization,
  type CLIAuthorization,
  type CLIAccessScope,
} from './cli-auth-store.js';

export interface CLIAuthRequest {
  requestId: string;
  projectSlugPrefix: string;
  cwd: string;
  scope?: CLIAccessScope;
}

interface PendingRequest {
  projectSlugPrefix: string;
  cwd: string;
  scope?: CLIAccessScope;
  resolve: (result: { approved: boolean; sharedSecret?: string }) => void;
}

const pendingRequests = new Map<string, PendingRequest>();

/**
 * Build a default scope from a single project slug prefix (backward-compat bridge).
 */
function defaultScopeFromSlug(projectSlugPrefix: string): CLIAccessScope {
  return {
    projects: { mode: 'allowlist', allowedSlugs: [projectSlugPrefix] },
    storage: { mode: 'none' },
  };
}

/**
 * Handle a CLI access request. Shows a native OS dialog for approval/denial.
 */
export async function handleCLIAuthRequest(
  projectSlugPrefix: string,
  cwd: string,
  scope?: CLIAccessScope
): Promise<{ approved: boolean; sharedSecret?: string }> {
  const resolvedScope = scope || defaultScopeFromSlug(projectSlugPrefix);

  const result = await dialog.showMessageBox({
    type: 'question',
    buttons: ['Approve', 'Deny'],
    defaultId: 0,
    cancelId: 1,
    title: 'CLI Access Request',
    message: `CLI is requesting access to project "${projectSlugPrefix}"`,
    detail: `Working directory: ${cwd}\n\nDo you want to allow CLI access to this project?`,
  });

  // result.response is the index of the button clicked (0 = Approve, 1 = Deny)
  if (result.response === 0) {
    const sharedSecret = crypto.randomBytes(32).toString('hex');

    const auth: CLIAuthorization = {
      version: 2,
      scope: resolvedScope,
      cwd,
      sharedSecret,
      createdAt: Date.now(),
    };
    storeCLIAuthorization(auth);

    return { approved: true, sharedSecret };
  }

  return { approved: false };
}

/**
 * Approve a CLI auth request, generate shared secret, and store authorization.
 * Used by IPC handler for renderer-initiated approvals.
 */
export function approveCLIAuthRequest(requestId: string): void {
  const request = pendingRequests.get(requestId);
  if (!request) return;

  // Generate shared secret
  const sharedSecret = crypto.randomBytes(32).toString('hex');

  const resolvedScope = request.scope || defaultScopeFromSlug(request.projectSlugPrefix);

  // Store authorization
  const auth: CLIAuthorization = {
    version: 2,
    scope: resolvedScope,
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
 * Used by IPC handler for renderer-initiated denials.
 */
export function denyCLIAuthRequest(requestId: string): void {
  const request = pendingRequests.get(requestId);
  if (!request) return;

  request.resolve({ approved: false });
  pendingRequests.delete(requestId);
}
