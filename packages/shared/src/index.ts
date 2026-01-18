/**
 * @notecove/shared
 *
 * Shared TypeScript code for NoteCove.
 * This package must be environment-agnostic (no Node.js-specific APIs)
 * to run in both Node.js (Electron) and JavaScriptCore (iOS).
 */

export * from './types';
// Re-export crdt but rename VectorClock to avoid conflict with storage VectorClock
export {
  NoteDoc,
  FolderTreeDoc,
  ProjectDoc,
  UpdateType,
  UPDATE_FORMAT_VERSION,
  parseUpdateFilename,
  generateUpdateFilename,
  encodeUpdateFile,
  decodeUpdateFile,
  type UpdateFileMetadata,
  SNAPSHOT_FORMAT_VERSION,
  parseSnapshotFilename,
  generateSnapshotFilename,
  encodeSnapshotFile,
  decodeSnapshotFile,
  createEmptyVectorClock,
  updateVectorClock,
  shouldApplyUpdate,
  selectBestSnapshot,
  type SnapshotData,
  type SnapshotFileMetadata,
  type VectorClock as LegacyVectorClock,
  PACK_FORMAT_VERSION,
  parsePackFilename,
  generatePackFilename,
  encodePackFile,
  decodePackFile,
  validatePackData,
  type PackData,
  type PackUpdateEntry,
  type PackFileMetadata,
  DEFAULT_GC_CONFIG,
  type GCConfig,
  type GCStats,
  extractTitleFromFragment,
  extractTitleFromDoc,
  extractTextFromFragment,
  extractSnippet,
  extractTextAndSnippet,
} from './crdt';
export * from './storage';
export * from './database';
export * from './logging';
export * from './utils';
export * from './profiles';
export * from './markdown';
export * from './feature-flags';
export * from './oembed';
// Note: legal constants use Node.js APIs (fs/path) and should only be imported
// by main process code. Import directly from '@notecove/shared/src/constants/legal'
// Note: editor module is excluded from typecheck (browser-only code)
// Import directly from '@notecove/shared/src/editor' when needed
