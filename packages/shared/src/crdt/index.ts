/**
 * CRDT Core - Yjs-based document management
 */

export { NoteDoc, type CommentChangeEvent } from './note-doc.js';
export { FolderTreeDoc } from './folder-tree-doc.js';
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
export { extractTitleFromFragment, extractTitleFromDoc } from './title-extractor.js';
export {
  extractTextFromFragment,
  extractSnippet,
  extractTextAndSnippet,
  BLOCK_NODE_NAMES,
  ATTACHMENT_PLACEHOLDERS,
} from './text-extractor.js';
export { type UpdateOrigin, UPDATE_ORIGINS } from './update-origin.js';
export { RevisionTagsDoc, type RevisionTag } from './revision-tags-doc.js';
export {
  ReferenceDoc,
  type ReferenceRecord,
  type ReferenceType,
  type CreateReferenceInput,
  type UpdateReferenceInput,
} from './reference-doc.js';
export {
  ChannelDoc,
  type ChatAuthor,
  type ChannelMetadata,
  type CreateChannelInput,
  type UpdateChannelInput,
  type ChannelMessage,
  type CreateChannelMessageInput,
  type EditMessageInput,
  type ChannelReply,
  type CreateChannelReplyInput,
  type ChannelReaction,
  type CreateChannelReactionInput,
  type ReactionTarget,
} from './channel-doc.js';
