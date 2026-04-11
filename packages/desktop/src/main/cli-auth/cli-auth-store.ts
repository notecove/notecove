import type { DatabaseAdapter } from '@notecove/shared';

interface FolderAccessConfig {
  mode: 'all' | 'allowlist';
  allowedFolderIds: string[];
  inheritSubfolders: boolean;
}

export interface ProjectAccess {
  mode: 'all' | 'allowlist';
  allowedSlugs: string[];
}

export interface StorageAccess {
  mode: 'none' | 'sd-scoped' | 'folder-scoped' | 'all';
  allowedSdIds?: string[];
  folderAccess?: FolderAccessConfig;
}

export interface EventsAccess {
  /** Whether this token may subscribe to the SSE /events stream */
  subscribe: boolean;
}

export interface CLIAccessScope {
  projects: ProjectAccess;
  storage: StorageAccess;
  /** Whether the token can create/rename/delete storage directories */
  sdAdmin?: boolean;
  /** Events stream subscription permission */
  events?: EventsAccess;
}

export interface CLIAuthorization {
  scope: CLIAccessScope;
  cwd: string;
  sharedSecret: string;
  createdAt: number;
  lastUsedAt: number | null;
}

/** DB row shape */
interface CLIAuthRow {
  shared_secret: string;
  cwd: string;
  scope_json: string;
  created_at: number;
  last_used_at: number | null;
}

function rowToAuth(row: CLIAuthRow): CLIAuthorization {
  let scope: CLIAccessScope;
  try {
    scope = JSON.parse(row.scope_json) as CLIAccessScope;
  } catch {
    console.error(
      `[CLI Auth] Failed to parse scope_json for cwd=${row.cwd}, using default full-access scope`
    );
    scope = {
      projects: { mode: 'all', allowedSlugs: [] },
      storage: { mode: 'all' },
    };
  }
  return {
    sharedSecret: row.shared_secret,
    cwd: row.cwd,
    scope,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
  };
}

/**
 * Store a CLI authorization. Upserts by cwd — if an entry for the same
 * working directory already exists, it is replaced (old secret deleted).
 */
export async function storeCLIAuthorization(
  db: DatabaseAdapter,
  auth: Omit<CLIAuthorization, 'lastUsedAt'>
): Promise<void> {
  // Delete any existing entry for this cwd (upsert by cwd)
  await db.exec('DELETE FROM cli_authorizations WHERE cwd = ?', [auth.cwd]);

  await db.exec(
    'INSERT INTO cli_authorizations (shared_secret, cwd, scope_json, created_at, last_used_at) VALUES (?, ?, ?, ?, NULL)',
    [auth.sharedSecret, auth.cwd, JSON.stringify(auth.scope), auth.createdAt]
  );
}

/**
 * Get a CLI authorization by shared secret.
 */
export async function getCLIAuthorization(
  db: DatabaseAdapter,
  sharedSecret: string
): Promise<CLIAuthorization | null> {
  const row = await db.get<CLIAuthRow>('SELECT * FROM cli_authorizations WHERE shared_secret = ?', [
    sharedSecret,
  ]);
  return row ? rowToAuth(row) : null;
}

/**
 * Revoke a CLI authorization by working directory.
 */
export async function revokeCLIAuthorization(db: DatabaseAdapter, cwd: string): Promise<void> {
  await db.exec('DELETE FROM cli_authorizations WHERE cwd = ?', [cwd]);
}

/**
 * List all CLI authorizations.
 */
export async function listCLIAuthorizations(db: DatabaseAdapter): Promise<CLIAuthorization[]> {
  const rows = await db.all<CLIAuthRow>(
    'SELECT * FROM cli_authorizations ORDER BY created_at DESC'
  );
  return rows.map(rowToAuth);
}

/**
 * Update last_used_at timestamp for a CLI authorization.
 * Called on each successful auth check to track active keys.
 */
export async function touchCLIAuthorizationLastUsed(
  db: DatabaseAdapter,
  sharedSecret: string
): Promise<void> {
  await db.exec('UPDATE cli_authorizations SET last_used_at = ? WHERE shared_secret = ?', [
    Date.now(),
    sharedSecret,
  ]);
}
