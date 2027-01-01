/**
 * @notecove/shared
 *
 * Shared TypeScript code for NoteCove.
 * This package must be environment-agnostic (no Node.js-specific APIs)
 * to run in both Node.js (Electron) and JavaScriptCore (iOS).
 */

export * from './types.js';
export * from './mpc/index.js';
export {
  NoteDoc,
  FolderTreeDoc,
  SmartFolderDoc,
  UpdateType,
  UPDATE_FORMAT_VERSION,
  parseUpdateFilename,
  generateUpdateFilename,
  encodeUpdateFile,
  decodeUpdateFile,
  type UpdateFileMetadata,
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
  BLOCK_NODE_NAMES,
  ATTACHMENT_PLACEHOLDERS,
  type UpdateOrigin,
  UPDATE_ORIGINS,
  ReferenceDoc,
  type ReferenceRecord,
  type ReferenceType,
  type CreateReferenceInput,
  type UpdateReferenceInput,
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
} from './crdt/index.js';
export * from './storage/index.js';
export * from './sync/index.js';
export * from './database/index.js';
export * from './logging/index.js';
export * from './utils/index.js';
export * from './profiles/index.js';
export * from './markdown/index.js';
export * from './diff/apply-unified-diff.js';
export * from './diff/diff-source-hint.js';
export * from './diff/apply-surgical-diff.js';
export * from './feature-flags/index.js';
export * from './oembed/index.js';
export * from './emojis/index.js';
export * from './filters/index.js';
export * from './constants/fonts.js';
export * from './constants/page-width.js';
export * from './constants/menu-channels.js';
export * from './research/index.js';
// Note: legal constants use Node.js APIs (fs/path) and should only be imported
// by main process code. Import directly from '@notecove/shared/src/constants/legal'
// Note: editor module is excluded from typecheck (browser-only code)
// Import directly from '@notecove/shared/src/editor' when needed
export * from './crypto/encryption-scope-notice.js';
export * from './crypto/encryption-beta-notice.js';
