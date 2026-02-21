import { dialog } from 'electron';
import crypto from 'crypto';
import {
  storeCLIAuthorization,
  type CLIAuthorization,
  type CLIAccessScope,
} from './cli-auth-store.js';
import type { ResolvedScopeDetails } from './cli-scope-validation.js';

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
 * Format scope into a human-readable summary for the approval dialog.
 * When resolvedDetails is provided, shows human-readable names instead of raw IDs/slugs.
 */
export function formatScopeDetail(
  scope: CLIAccessScope,
  cwd: string,
  resolvedDetails?: ResolvedScopeDetails
): string {
  const lines: string[] = [];

  // Projects
  if (scope.projects.mode === 'all') {
    lines.push('Projects: All projects');
  } else {
    const projectLabels = scope.projects.allowedSlugs.map((slug) => {
      const name = resolvedDetails?.projectNames[slug];
      return name ? `${slug} (${name})` : slug;
    });
    lines.push(`Projects: ${projectLabels.join(', ')}`);
  }

  // Notes/storage access
  switch (scope.storage.mode) {
    case 'none':
      lines.push('Notes access: None');
      break;
    case 'sd-scoped':
      lines.push('Notes access: Yes (project storage directories)');
      break;
    case 'folder-scoped': {
      const folderIds = scope.storage.folderAccess?.allowedFolderIds ?? [];
      lines.push(
        `Notes access: Folders only (${folderIds.length} folder${folderIds.length !== 1 ? 's' : ''})`
      );
      break;
    }
    case 'all':
      lines.push('Notes access: All storage directories');
      break;
  }

  // Folder restrictions - show paths when available
  if (scope.storage.mode === 'folder-scoped' && scope.storage.folderAccess) {
    const folderLabels = scope.storage.folderAccess.allowedFolderIds.map((id) => {
      const path = resolvedDetails?.folderPaths[id];
      return path ?? id;
    });
    lines.push(`Folders: ${folderLabels.join(', ')}`);
  } else if (scope.storage.mode !== 'none') {
    lines.push('Folder restrictions: None');
  }

  lines.push(`Working directory: ${cwd}`);

  return lines.join('\n');
}

/**
 * Handle a CLI access request. Shows a native OS dialog for approval/denial.
 *
 * @param projectSlugPrefix Legacy slug prefix for backward compat
 * @param cwd Working directory of the CLI
 * @param scope Access scope (optional for legacy clients)
 * @param resolvedDetails Human-readable details from validation (optional)
 */
export async function handleCLIAuthRequest(
  projectSlugPrefix: string,
  cwd: string,
  scope?: CLIAccessScope,
  resolvedDetails?: ResolvedScopeDetails
): Promise<{ approved: boolean; sharedSecret?: string; resolvedScope?: CLIAccessScope }> {
  const resolvedScope = scope || defaultScopeFromSlug(projectSlugPrefix);

  const projectLabel =
    resolvedScope.projects.mode === 'all'
      ? 'all projects'
      : resolvedScope.projects.allowedSlugs
          .map((slug) => {
            const name = resolvedDetails?.projectNames[slug];
            return name ? `${slug} (${name})` : slug;
          })
          .join(', ');

  const result = await dialog.showMessageBox({
    type: 'question',
    buttons: ['Approve', 'Deny'],
    defaultId: 0,
    cancelId: 1,
    title: 'CLI Access Request',
    message: `CLI is requesting access to: ${projectLabel}`,
    detail: formatScopeDetail(resolvedScope, cwd, resolvedDetails),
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

    return { approved: true, sharedSecret, resolvedScope };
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
