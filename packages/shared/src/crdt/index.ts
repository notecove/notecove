/**
 * CRDT Core - Yjs-based document management
 */

export { NoteDoc, type CommentChangeEvent, type CommentChangeEventType } from './note-doc.js';
export { FolderTreeDoc } from './folder-tree-doc.js';
export { ProjectDoc } from './project-doc.js';
export { ProjectsDoc } from './projects-doc.js';
export { SmartFolderDoc } from './smart-folder-doc.js';
export {
  UpdateType,
  UPDATE_FORMAT_VERSION,
  parseUpdateFilename,
  generateUpdateFilename,
  encodeUpdateFile,
  decodeUpdateFile,
  type UpdateFileMetadata,
} from './update-format.js';
export {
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
  type VectorClock,
} from './snapshot-format.js';
export {
  PACK_FORMAT_VERSION,
  parsePackFilename,
  generatePackFilename,
  encodePackFile,
  decodePackFile,
  validatePackData,
  type PackData,
  type PackUpdateEntry,
  type PackFileMetadata,
} from './pack-format.js';
export { DEFAULT_GC_CONFIG, type GCConfig, type GCStats } from './gc-config.js';
export {
  NOTE_METADATA_FIELDS,
  MUTABLE_FIELD_KEYS,
  getMetadataFromMap,
  setMetadataToMap,
  updateMetadataInMap,
  type MetadataFieldDescriptor,
} from './field-registry.js';
export { extractTitleFromFragment, extractTitleFromDoc } from './title-extractor.js';
export {
  extractTextFromFragment,
  extractSnippet,
  extractTextAndSnippet,
} from './text-extractor.js';
export { type UpdateOrigin, UPDATE_ORIGINS } from './update-origin.js';
