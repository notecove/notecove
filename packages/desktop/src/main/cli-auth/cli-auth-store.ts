import fs from 'fs';
import path from 'path';
import os from 'os';

export interface FolderAccessConfig {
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

export interface CLIAccessScope {
  projects: ProjectAccess;
  storage: StorageAccess;
}

export interface CLIAuthorization {
  version: 2;
  scope: CLIAccessScope;
  cwd: string;
  sharedSecret: string;
  createdAt: number;
}

function isV2Authorization(obj: unknown): obj is CLIAuthorization {
  return (
    typeof obj === 'object' &&
    obj !== null &&
    (obj as Record<string, unknown>)['version'] === 2 &&
    typeof (obj as Record<string, unknown>)['scope'] === 'object'
  );
}

/**
 * Get the path to the CLI authorizations file.
 */
function getAuthorizationsPath(): string {
  const homeDir = os.homedir();
  let configDir: string;

  switch (process.platform) {
    case 'darwin':
      configDir = path.join(homeDir, 'Library', 'Application Support', 'Notecove');
      break;
    case 'win32':
      configDir = path.join(process.env['APPDATA'] || homeDir, 'Notecove');
      break;
    case 'linux':
      configDir = path.join(homeDir, '.config', 'notecove');
      break;
    default:
      configDir = path.join(homeDir, '.notecove');
  }

  return path.join(configDir, 'cli-authorizations.json');
}

/**
 * Load all CLI authorizations from disk, filtering out old v1 entries.
 */
function loadAuthorizations(): CLIAuthorization[] {
  try {
    const filePath = getAuthorizationsPath();
    const content = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(content) as unknown[];
    return parsed.filter(isV2Authorization);
  } catch {
    return [];
  }
}

/**
 * Save CLI authorizations to disk.
 */
function saveAuthorizations(authorizations: CLIAuthorization[]): void {
  const filePath = getAuthorizationsPath();
  const dir = path.dirname(filePath);

  // Ensure directory exists
  fs.mkdirSync(dir, { recursive: true });

  fs.writeFileSync(filePath, JSON.stringify(authorizations, null, 2), {
    encoding: 'utf-8',
    mode: 0o600,
  });
}

/**
 * Store a new CLI authorization.
 */
export function storeCLIAuthorization(auth: CLIAuthorization): void {
  const authorizations = loadAuthorizations();

  // Check if authorization already exists for this cwd
  const existingIndex = authorizations.findIndex((a) => a.cwd === auth.cwd);

  if (existingIndex >= 0) {
    // Update existing authorization
    authorizations[existingIndex] = auth;
  } else {
    // Add new authorization
    authorizations.push(auth);
  }

  saveAuthorizations(authorizations);
}

/**
 * Get a CLI authorization by shared secret.
 */
export function getCLIAuthorization(sharedSecret: string): CLIAuthorization | null {
  const authorizations = loadAuthorizations();
  return authorizations.find((a) => a.sharedSecret === sharedSecret) || null;
}

/**
 * Revoke a CLI authorization by working directory.
 */
export function revokeCLIAuthorization(cwd: string): void {
  const authorizations = loadAuthorizations();
  const filtered = authorizations.filter((a) => a.cwd !== cwd);
  saveAuthorizations(filtered);
}

/**
 * List all CLI authorizations.
 */
export function listCLIAuthorizations(): CLIAuthorization[] {
  return loadAuthorizations();
}
