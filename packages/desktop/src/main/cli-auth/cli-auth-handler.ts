// Not a top-level value import: see cli-server.ts's import-comment for why a top-level
// `import ... from 'electron'` crashes the packaged headless daemon at module load. `dialog`
// is only used by requestInteractiveApproval below, which the headless daemon never calls
// (it has its own non-dialog approval path).
import crypto from 'crypto';
import fs from 'fs/promises';
import type { DatabaseAdapter } from '@notecove/shared';
import { storeCLIAuthorization, type CLIAccessScope } from './cli-auth-store.js';
import type { ResolvedScopeDetails } from './cli-scope-validation.js';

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
  db: DatabaseAdapter,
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

  // eslint-disable-next-line @typescript-eslint/no-require-imports -- see import comment above
  const { dialog } = require('electron') as typeof import('electron');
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

    await storeCLIAuthorization(db, {
      scope: resolvedScope,
      cwd,
      sharedSecret,
      createdAt: Date.now(),
    });

    return { approved: true, sharedSecret, resolvedScope };
  }

  return { approved: false };
}

export interface HeadlessAuthTokenIO {
  exists: (path: string) => Promise<boolean>;
  readFile: (path: string) => Promise<string>;
  writeFile: (path: string, content: string, mode: number) => Promise<void>;
}

const nodeHeadlessAuthTokenIO: HeadlessAuthTokenIO = {
  exists: async (path) => {
    try {
      await fs.access(path);
      return true;
    } catch {
      return false;
    }
  },
  readFile: (path) => fs.readFile(path, 'utf-8'),
  writeFile: async (path, content, mode) => {
    await fs.writeFile(path, content, { mode });
  },
};

/**
 * Ensure a pre-shared CLI-authorization token file exists at `tokenPath`, generating
 * one (restrictive 0600 permissions) on first run. Returns the token, new or existing.
 *
 * Used by the headless daemon in place of the desktop app's dialog-based first-time
 * approval: at install time there may be no SSH session to lean on for trust, so the
 * CLI instead proves itself by presenting this token (see `handleHeadlessCLIAuthRequest`).
 */
export async function ensureHeadlessAuthToken(
  tokenPath: string,
  io: HeadlessAuthTokenIO = nodeHeadlessAuthTokenIO
): Promise<string> {
  if (await io.exists(tokenPath)) {
    return (await io.readFile(tokenPath)).trim();
  }
  const token = crypto.randomBytes(32).toString('hex');
  await io.writeFile(tokenPath, token, 0o600);
  return token;
}

function headlessTokensMatch(expected: string, presented: string): boolean {
  const expectedBuf = Buffer.from(expected);
  const presentedBuf = Buffer.from(presented);
  if (expectedBuf.length !== presentedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, presentedBuf);
}

/**
 * Headless counterpart to `handleCLIAuthRequest`. There is no window to show a dialog
 * in, so a CLI request is trusted directly when it presents the pre-shared token from
 * `ensureHeadlessAuthToken` — no dialog round-trip, and no dependency on SSH-session
 * trust (install time may not have one).
 */
export async function handleHeadlessCLIAuthRequest(
  db: DatabaseAdapter,
  expectedToken: string,
  presentedToken: string | undefined,
  projectSlugPrefix: string,
  cwd: string,
  scope?: CLIAccessScope
): Promise<{ approved: boolean; sharedSecret?: string; resolvedScope?: CLIAccessScope }> {
  if (!presentedToken || !headlessTokensMatch(expectedToken, presentedToken)) {
    return { approved: false };
  }

  const resolvedScope = scope || defaultScopeFromSlug(projectSlugPrefix);
  const sharedSecret = crypto.randomBytes(32).toString('hex');

  await storeCLIAuthorization(db, {
    scope: resolvedScope,
    cwd,
    sharedSecret,
    createdAt: Date.now(),
  });

  return { approved: true, sharedSecret, resolvedScope };
}

/**
 * Approve a CLI auth request, generate shared secret, and store authorization.
 * Used by IPC handler for renderer-initiated approvals.
 */
export async function approveCLIAuthRequest(db: DatabaseAdapter, requestId: string): Promise<void> {
  const request = pendingRequests.get(requestId);
  if (!request) return;

  // Generate shared secret
  const sharedSecret = crypto.randomBytes(32).toString('hex');

  const resolvedScope = request.scope || defaultScopeFromSlug(request.projectSlugPrefix);

  // Store authorization
  await storeCLIAuthorization(db, {
    scope: resolvedScope,
    cwd: request.cwd,
    sharedSecret,
    createdAt: Date.now(),
  });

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
