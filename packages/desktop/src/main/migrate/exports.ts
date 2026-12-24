/**
 * Migration Tool Exports
 *
 * Re-exports types and utilities for use by other modules.
 */

export * from './types';
export { MigrationLog } from './log';
export { ProgressReporter } from './progress';
export { parseMigrateArgs, validateMigrateOptions, printUsage } from './cli';
export { runPreMigrationValidation, runPostMigrationValidation } from './validation';
export {
  isBase32Id,
  isBase64Id,
  generateBase32Id,
  getShardPath,
  formatNumber,
  formatDuration,
  createProgressBar,
  readJsonFile,
  writeJsonFile,
  verifyFile,
  copyFileWithVerify,
  moveFileWithVerify,
  renameDirectoryAtomic,
} from './utils';
export {
  createIdMapping,
  loadIdMapping,
  scanNotes,
  scanFolders,
  getNewId,
  getOldId,
  hasMigrationMap,
  deleteMigrationMap,
} from './id-mapping';
export { renameNoteDirectories, verifyNoteRenames } from './rename-notes';
export type { RenameNoteResult, RenameNotesOptions } from './rename-notes';
export { updateFolderTree, verifyFolderTreeMigration } from './update-folder-tree';
export type { UpdateFolderTreeResult, UpdateFolderTreeOptions } from './update-folder-tree';
export { updateNoteMetadata, verifyNoteMetadataMigration } from './update-note-metadata';
export type { UpdateNoteMetadataResult, UpdateNoteMetadataOptions } from './update-note-metadata';
export { verifyBase32Migration, generateMigrationReport } from './verify-base32-migration';
export type { Base32MigrationVerificationResult } from './verify-base32-migration';
export { shardNoteDirectories, verifyNoteSharding } from './shard-notes';
export type { ShardNotesResult, ShardNotesOptions } from './shard-notes';
export {
  buildMediaHashMapping,
  loadMediaHashMapping,
  verifyMediaHashMapping,
} from './map-media-hash';
export type { MapMediaHashResult, MapMediaHashOptions } from './map-media-hash';
export { moveMediaFiles, verifyMediaFileMove } from './move-media-files';
export type { MoveMediaFilesResult, MoveMediaFilesOptions } from './move-media-files';
export { updateContentReferences, verifyContentReferences } from './update-content-references';
export type {
  UpdateContentReferencesResult,
  UpdateContentReferencesOptions,
} from './update-content-references';
export {
  runComprehensiveMigrationVerification,
  generateComprehensiveVerificationReport,
} from './comprehensive-verification';
export type { ComprehensiveVerificationResult } from './comprehensive-verification';
