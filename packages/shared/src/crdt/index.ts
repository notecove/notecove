/**
 * CRDT Core - Yjs-based document management
 */

export { NoteDoc, type CommentChangeEvent, type CommentChangeEventType } from './note-doc';
export { FolderTreeDoc } from './folder-tree-doc';
export { ProjectDoc } from './project-doc';
export { ProjectsDoc } from './projects-doc';
export {
  UpdateType,
  UPDATE_FORMAT_VERSION,
  parseUpdateFilename,
  generateUpdateFilename,
  encodeUpdateFile,
  decodeUpdateFile,
  type UpdateFileMetadata,
} from './update-format';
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
} from './snapshot-format';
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
} from './pack-format';
export { DEFAULT_GC_CONFIG, type GCConfig, type GCStats } from './gc-config';
export { extractTitleFromFragment, extractTitleFromDoc } from './title-extractor';
export { extractTextFromFragment, extractSnippet, extractTextAndSnippet } from './text-extractor';
