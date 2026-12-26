/**
 * Zod schemas for CLI --json response shapes.
 *
 * These schemas are the single source of truth for both the real --json
 * output and the generated --json-schema document: see
 * ADR/integration/cli-json-output-conventions.md.
 */

export { toJsonSchema } from './json-schema-utils.js';

export {
  FormattedSlugSchema,
  TaskStateSchema,
  TaskSummarySchema,
  TaskListResponseSchema,
  TaskShowResponseSchema,
  TaskTreeNodeSchema,
  TaskChangeBatchResultSchema,
  TaskChangeBatchResponseSchema,
  type TaskSummary,
  type TaskTreeNode,
} from './task-summary.js';

export {
  CommentReplySchema,
  CommentThreadSchema,
  CommentThreadListResponseSchema,
  CommentAddResultSchema,
  CommentReplyResultSchema,
  type CommentThread,
} from './comment-thread.js';

export {
  ChannelSchema,
  ChannelListResponseSchema,
  ChannelCreateResultSchema,
  ChannelMutationResultSchema,
  ChannelPurgeResultSchema,
  EmbeddedLinkSchema,
  type Channel,
  type EmbeddedLink,
} from './chat-channel.js';

export {
  ReactionSchema,
  ReactionResultSchema,
  ReplySchema,
  ReplyResultSchema,
  MessageSchema,
  MessageListResponseSchema,
  MessagePostResultSchema,
  MessageListWithCursorResponseSchema,
  MessageMutationResultSchema,
  PendingLinkSchema,
  type Reaction,
  type Reply,
  type Message,
  type PendingLink,
} from './chat-message.js';

export { SuccessResultSchema, type SuccessResult } from './success-result.js';

export {
  SearchNoteResultSchema,
  SearchTaskResultSchema,
  SearchResultSchema,
  SearchResponseSchema,
  SearchAdvancedTaskResultSchema,
  SearchAdvancedResultSchema,
  SearchAdvancedResponseSchema,
} from './search-result.js';

export {
  NoteCacheSchema,
  NoteShowResponseSchema,
  NoteListResponseSchema,
  NOTE_LIST_DEFAULT_FIELDS,
  NOTE_LIST_OPTIONAL_FIELDS,
  NOTE_LIST_ALLOWED_FIELDS,
  buildNoteListItemSchema,
  buildNoteListResponseSchema,
  resolveNoteListFields,
  projectNoteFields,
  type NoteCacheShape,
  type NoteShowResponse,
  type ResolveNoteListFieldsResult,
} from './note-cache.js';

export {
  StateConfigSchema,
  TypeConfigSchema,
  ColumnResponseSchema,
  BoardResponseSchema,
  TaskFieldVisibilitySchema,
  ProjectResponseSchema,
  ProjectListResponseSchema,
  ProjectShowResponseSchema,
  BoardListResponseSchema,
  ProjectChangeResponseSchema,
  type ProjectResponseShape,
  type ProjectShowResponse,
  type ProjectChangeResponse,
} from './project-response.js';

export {
  FolderResponseSchema,
  FolderListResponseSchema,
  FolderShowResponseSchema,
  FolderMutationResponseSchema,
  type FolderResponseShape,
  type FolderShowResponse,
  type FolderMutationResponse,
} from './folder.js';

export {
  SimilarResultSchema,
  SimilarResultListResponseSchema,
  type SimilarResult,
} from './similar-result.js';

export {
  HistoryTagSchema,
  HistoryTagListResponseSchema,
  HistorySessionSchema,
  HistorySessionListResponseSchema,
  HistoryDiffHunkSchema,
  HistoryDiffResponseSchema,
  type HistoryTag,
  type HistorySession,
  type HistoryDiffResponse,
} from './history.js';

export {
  SmartFolderIconSchema,
  SortFieldSchema,
  SortConfigSchema,
  TaskFilterConfigSchema,
  FilterConfigSchema,
  SmartFolderSchema,
  SmartFolderListResponseSchema,
  SmartFolderQueryResultSchema,
  SmartFolderQueryResponseSchema,
  type SmartFolderResponse,
} from './smart-folder.js';

export {
  NoteRecentSingleResponseSchema,
  NoteRecentDualResponseSchema,
  TaskRecentSingleResponseSchema,
  TaskRecentDualResponseSchema,
  RecentSingleResponseSchema,
  RecentDualResponseSchema,
} from './recent-items.js';

export {
  EventItemSchema,
  EventSchema,
  EventWithSnapshotSchema,
  ActivityEntrySchema,
} from './events.js';

export {
  AttachmentListItemSchema,
  AttachmentListResponseSchema,
  AttachmentAddResultSchema,
  type AttachmentListItem,
} from './attachment.js';

export {
  SdUnlockModeSchema,
  SdKeySlotSchema,
  SdEncryptionDetailsSchema,
  SdLockInfoSchema,
  MigratedSdInfoSchema,
  SdStatusOverviewSchema,
  SdBasicInfoSchema,
  SdEncryptedCreateResultSchema,
  SdAttachResultSchema,
  SdListResultSchema,
  type SdEncryptionDetails,
  type SdStatusOverview,
} from './sd.js';

export {
  SyncTrustedPeerSchema,
  SyncPendingUpdateItemSchema,
  SyncStatusSchema,
  type SyncStatus,
} from './sync-status.js';

export {
  SdMismatchEntrySchema,
  MigrateSdMismatchesResultSchema,
  type MigrateSdMismatchesResult,
} from './migrate-sd-mismatches.js';

export {
  SnapshotHotItemSchema,
  SnapshotColdItemSchema,
  SnapshotWingItemSchema,
  SnapshotWingSchema,
  ContextSnapshotSchema,
  type ContextSnapshot,
} from './context-snapshot.js';

export {
  BacklinkTaskInfoSchema,
  BacklinkItemSchema,
  TaskInboundLinksResultSchema,
  type BacklinkItem,
} from './inbound-links.js';

export { HeadingInfoSchema, NoteHeadingsResultSchema, type HeadingInfo } from './heading.js';

export { AgentInstructionsDataSchema, type AgentInstructionsData } from './agent-instructions.js';
