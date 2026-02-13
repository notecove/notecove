import fs from 'fs';
import path from 'path';
import os from 'os';

export interface FolderAccessConfig {
  mode: 'all' | 'allowlist';
  allowedFolderIds: string[];
  inheritSubfolders: boolean;
}

export const DEFAULT_FOLDER_ACCESS: FolderAccessConfig = {
  mode: 'all', // Default to full access (no restrictions yet)
  allowedFolderIds: [],
  inheritSubfolders: true,
};

export interface CLIAuthorization {
  projectSlugPrefix: string;
  cwd: string;
  sharedSecret: string;
  createdAt: number;

  // Folder access control (reserved for future Phase 9.x implementation)
  // Currently defaults to 'all' mode - no restrictions
  folderAccess?: FolderAccessConfig;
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
 * Load all CLI authorizations from disk.
 */
function loadAuthorizations(): CLIAuthorization[] {
  try {
    const filePath = getAuthorizationsPath();
    const content = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(content) as CLIAuthorization[];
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

  fs.writeFileSync(filePath, JSON.stringify(authorizations, null, 2), 'utf-8');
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
