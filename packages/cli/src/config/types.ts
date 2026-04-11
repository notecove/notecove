/**
 * CLI access scope - mirrors server-side CLIAccessScope
 */
export interface CLIProjectAccess {
  mode: 'all' | 'allowlist';
  allowedSlugs: string[];
}

interface CLIFolderAccessConfig {
  mode: 'all' | 'allowlist';
  allowedFolderIds: string[];
  inheritSubfolders: boolean;
}

export interface CLIStorageAccess {
  mode: 'none' | 'sd-scoped' | 'folder-scoped' | 'all';
  allowedSdIds?: string[];
  folderAccess?: CLIFolderAccessConfig;
}

export interface CLIAccessScope {
  projects: CLIProjectAccess;
  storage: CLIStorageAccess;
  /** Whether the token can create/rename/delete storage directories */
  sdAdmin?: boolean;
  /** Whether the token can subscribe to the event stream */
  events?: { subscribe: boolean };
}

/**
 * On-disk format for .notecove config file (v2)
 */
export interface NotecoveConfigFile {
  version: 2;
  profileId: string;
  scope: CLIAccessScope;
  sharedSecret: string;
  instanceId?: string;
  /** Bearer token for MCP server port mode. Generated on first `notecove mcp --port` run. */
  mcpSecret?: string;
}

/**
 * In-memory configuration with computed convenience fields.
 * `projectSlugPrefix` is derived from scope for backward compatibility.
 */
export interface NotecoveConfig extends NotecoveConfigFile {
  /** Derived from scope - first/only project slug, or empty for 'all' mode */
  projectSlugPrefix: string;
}
