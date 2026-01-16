/**
 * Migration Tool Types
 *
 * Type definitions for the CLI migration tool.
 */

/**
 * CLI options for the migration tool
 */
export interface MigrateCliOptions {
  /** Profile ID to migrate */
  profileId: string | null;
  /** Storage directory path to migrate */
  sdPath: string;
  /** Dry-run mode - preview changes without applying */
  dryRun: boolean;
  /** Verbose output */
  verbose: boolean;
  /** Resume from previous migration (using .migration-log.jsonl) */
  resume: boolean;
  /** Skip confirmation prompts */
  yes: boolean;
}

/**
 * Migration operation types
 */
export type MigrationOperationType =
  | 'create-id-map'
  | 'rename-note-dir'
  | 'update-folder-crdt'
  | 'update-note-metadata'
  | 'shard-note-dir'
  | 'map-media-hash'
  | 'move-media-file'
  | 'update-media-reference'
  | 'verify';

/**
 * Migration operation status
 */
export type MigrationOperationStatus =
  | 'pending'
  | 'in-progress'
  | 'completed'
  | 'failed'
  | 'skipped';

/**
 * A single migration operation log entry
 */
export interface MigrationLogEntry {
  /** Timestamp of the operation */
  timestamp: number;
  /** Type of operation */
  operation: MigrationOperationType;
  /** Status of the operation */
  status: MigrationOperationStatus;
  /** Entity ID being operated on (noteId, folderId, hash, etc.) */
  entityId: string;
  /** Additional details about the operation */
  details?: Record<string, unknown>;
  /** Error message if failed */
  error?: string;
}

/**
 * Migration statistics
 */
export interface MigrationStats {
  /** Total notes to migrate */
  totalNotes: number;
  /** Notes migrated */
  notesMigrated: number;
  /** Notes sharded (flat → sharded structure) */
  notesSharded: number;
  /** Total folders to migrate */
  totalFolders: number;
  /** Folders migrated */
  foldersMigrated: number;
  /** Total media files to migrate */
  totalMediaFiles: number;
  /** Media files migrated */
  mediaFilesMigrated: number;
  /** Notes that failed migration */
  notesFailed: number;
  /** Folders that failed migration */
  foldersFailed: number;
  /** Media files that failed migration */
  mediaFilesFailed: number;
  /** Start time */
  startTime: number;
  /** End time */
  endTime?: number;
}

/**
 * Pre-migration validation result
 */
export interface PreMigrationValidation {
  /** Whether validation passed */
  valid: boolean;
  /** Errors that block migration */
  errors: string[];
  /** Warnings that don't block migration */
  warnings: string[];
  /** Estimated disk space needed (bytes) */
  estimatedSpaceNeeded: number;
  /** Available disk space (bytes) */
  availableSpace: number;
  /** Count of notes to migrate */
  noteCount: number;
  /** Count of folders to migrate */
  folderCount: number;
  /** Count of media files to migrate */
  mediaFileCount: number;
  /** Notes already using Base32 IDs (skip) */
  alreadyBase32Notes: number;
  /** Notes already sharded (skip) */
  alreadyShardedNotes: number;
}

/**
 * Post-migration validation result
 */
export interface PostMigrationValidation {
  /** Whether validation passed */
  valid: boolean;
  /** Errors found during validation */
  errors: string[];
  /** Warnings found during validation */
  warnings: string[];
  /** Notes with broken folder references */
  brokenFolderRefs: string[];
  /** Media references that couldn't be resolved */
  brokenMediaRefs: string[];
  /** Notes that weren't migrated */
  unmigrated: string[];
}

/**
 * ID mapping entry for a single entity
 */
export interface IdMappingEntry {
  /** Original ID (may be Base64 or already Base32) */
  oldId: string;
  /** New Base32 ID */
  newId: string;
  /** Whether this entity already had a Base32 ID */
  alreadyBase32: boolean;
}

/**
 * Complete ID migration map
 */
export interface IdMigrationMap {
  /** Version of the migration format */
  version: number;
  /** When the map was created */
  createdAt: number;
  /** Profile ID being migrated */
  profileId: string | null;
  /** SD path being migrated */
  sdPath: string;
  /** Note ID mappings (oldId → mapping) */
  notes: Record<string, IdMappingEntry>;
  /** Folder ID mappings (oldId → mapping) */
  folders: Record<string, IdMappingEntry>;
  /** Lookup map for quick access (base64 → base32) */
  base64ToBase32: Record<string, string>;
  /** Reverse lookup map (base32 → base64) */
  base32ToBase64: Record<string, string>;
}

/**
 * Media hash mapping entry
 */
export interface MediaHashMapping {
  /** Original content hash */
  hash: string;
  /** File extension */
  ext: string;
  /** Note ID that contains this media (Base32) */
  noteId: string;
  /** Assigned ordinal within the note */
  ordinal: number;
  /** Original filename if known */
  originalFilename?: string;
}

/**
 * Progress callback for reporting migration progress
 */
export type ProgressCallback = (
  phase: string,
  current: number,
  total: number,
  message?: string
) => void;
