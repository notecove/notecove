/**
 * Database schema definitions
 * These types define the structure of the SQLite database used for caching
 * and indexing CRDT data for fast access
 */

import type { EntityId } from '../types.js';
import { SYNCABLE_ENTITY_TYPES } from '../types/entity-registry.js';
import type { ReactionTarget } from '../crdt/channel-doc.js';

/**
 * Comma-separated, single-quoted list of allowed item_type values for the
 * pending_item_sync.item_type CHECK constraint, generated from
 * SYNCABLE_ENTITY_TYPES (the single source of truth for item types) so a
 * newly added entity type can never again be missed here the way
 * chat-channel was in migration v58 - which broke every chat-channel
 * pending-sync insert until a follow-up migration (v59) rebuilt the table
 * (gh#131 code review Finding - Code Smells / Change Resistance, Critical).
 */
const PENDING_ITEM_SYNC_ALLOWED_TYPES = SYNCABLE_ENTITY_TYPES.map(
  (entry) => `'${entry.type}'`
).join(',');

/**
 * Note cache entry
 * Cached data extracted from CRDT for fast access
 */
export interface NoteCache {
  id: EntityId;
  title: string;
  sdId: string;
  folderId: EntityId | null;
  created: number;
  modified: number;
  deleted: boolean;
  pinned: boolean; // Whether note is pinned to top of list
  contentPreview: string; // First ~200 chars of note content
  contentText: string; // Full plain text for FTS5 search
  attachmentText?: string; // Aggregated OCR/extracted text from all attachments (for FTS)
  listPosition?: string | null; // Fractional index for manual ordering
  folderListPosition?: string | null; // Fractional index for unified folder manual sort
  headingsJson?: string | null; // JSON-serialized HeadingInfo[] for heading autocomplete
}

/**
 * Folder cache entry
 */
export interface FolderCache {
  id: EntityId;
  name: string;
  parentId: EntityId | null;
  sdId: string;
  order: number;
  deleted: boolean;
}

/**
 * Tag definition
 */
export interface Tag {
  id: EntityId;
  name: string; // Case-insensitive
}

/**
 * Note-Tag association
 */
export interface NoteTag {
  noteId: EntityId;
  tagId: EntityId;
}

/**
 * Inter-Note Link
 * Represents a link from one note to another
 */
export interface NoteLink {
  sourceNoteId: EntityId; // Note containing the link
  targetNoteId: EntityId; // Note being linked to
}

/**
 * Enriched backlink item
 * A note that links to the target note, with optional task metadata
 * when the source note is also a task.
 */
export interface BacklinkItem extends NoteCache {
  task?: {
    projectSlugPrefix: string;
    slug: string;
    stateName: string;
    stateColor: string;
  };
}

/**
 * Checkbox (Task) entry
 * Represents a tri-state checkbox from a note
 */
export interface Checkbox {
  id: EntityId; // Unique ID for this checkbox
  noteId: EntityId; // Note containing the checkbox
  state: 'unchecked' | 'checked' | 'nope'; // Checkbox state
  text: string; // Text content after the checkbox
  position: number; // Position in note (for ordering)
  created: number; // Timestamp when checkbox was created
  modified: number; // Timestamp when checkbox state was last changed
}

/**
 * User information
 */
export interface User {
  id: EntityId;
  username: string;
  lastSeen: number;
}

/**
 * Storage Directory (SD) entry
 */
export interface StorageDirCache {
  id: string;
  name: string;
  path: string;
  uuid: string | null; // Globally unique identifier for cross-instance coordination
  created: number;
  isActive: boolean; // Only one SD can be active at a time
  encrypted?: boolean; // SD uses encrypted storage (SD_VERSION 2)
  keyId?: string | null; // Content key id (from keys/KEYINFO) when encrypted
  bibtex_path?: string | null;
  citation_style?: string | null;
}

/**
 * Note move operation state
 */
export type NoteMoveState =
  | 'initiated'
  | 'copying'
  | 'files_copied'
  | 'db_updated'
  | 'cleaning'
  | 'completed'
  | 'cancelled'
  | 'rolled_back';

/**
 * Note move operation record
 */
export interface NoteMove {
  id: string; // EntityId for the move operation
  noteId: string; // Note being moved
  sourceSdUuid: string; // Source SD EntityId
  targetSdUuid: string; // Target SD EntityId
  targetFolderId: string | null; // Target folder (null = All Notes)
  state: NoteMoveState; // Current state
  initiatedBy: string; // Instance ID that started the move
  initiatedAt: number; // Timestamp (milliseconds)
  lastModified: number; // Timestamp (milliseconds)
  sourceSdPath: string | null; // Original path (informational)
  targetSdPath: string | null; // Original path (informational)
  error: string | null; // Last error message if any
}

/**
 * App state key-value pairs
 */
export interface AppState {
  key: string;
  value: string; // JSON-serialized value
}

/**
 * Schema version record
 */
export interface SchemaVersionRecord {
  version: number;
  appliedAt: number;
  description: string;
}

/**
 * App state keys (typed for common UI state)
 */
export enum AppStateKey {
  LastOpenedNote = 'lastOpenedNote',
  LeftPanelWidth = 'leftPanelWidth',
  RightPanelWidth = 'rightPanelWidth',
  PanelSizes = 'panelSizes', // Array of panel sizes: [left%, middle%, right%]
  LeftSidebarPanelSizes = 'leftSidebarPanelSizes', // Array of left sidebar sizes: [folder%, tags%]
  ShowFolderPanel = 'showFolderPanel', // Whether the folder panel is visible
  ShowTagPanel = 'showTagPanel', // Whether the tag panel is visible
  ShowNotesListPanel = 'showNotesListPanel', // Whether the notes list panel is visible
  LastVisibleLeftPanels = 'lastVisibleLeftPanels', // JSON: {folder: boolean, tags: boolean}
  HasSeenLeftPaneTooltip = 'hasSeenLeftPaneTooltip', // Whether user has seen the left pane collapse tooltip
  HasSeenMiddlePaneTooltip = 'hasSeenMiddlePaneTooltip', // Whether user has seen the middle pane collapse tooltip
  NoteScrollPositions = 'noteScrollPositions', // JSON object of noteId -> scrollTop
  FolderCollapseState = 'folderCollapseState',
  TagFilters = 'tagFilters',
  SearchText = 'searchText',
  WindowPosition = 'windowPosition',
  WindowSize = 'windowSize',
  ThemeMode = 'themeMode', // 'light' or 'dark' (legacy — use ThemePreset)
  ThemePreset = 'themePreset', // ThemePresetId (e.g. 'light', 'vs-code-dark')
  Username = 'username', // User's display name
  UserHandle = 'userHandle', // User's @mention handle
  WindowStates = 'windowStates', // Array of WindowState for session restoration
  ProjectWindowStates = 'projectWindowStates', // JSON object: {projectId: {viewMode: 'kanban'|'list', selectedBoardId?: EntityId}}
  InstanceId = 'instanceId', // Unique per-installation identifier (separate from profileId)
  SelectedFolderId = 'selectedFolderId', // Currently selected folder in main window
  LinkDisplayPreference = 'linkDisplayPreference', // 'none' | 'chip' | 'unfurl' | 'secure'
  BodyFontFamily = 'bodyFontFamily', // 'system' | 'serif' | 'monospace' (default: 'system')
  PageWidthDefault = 'pageWidthDefault', // 'normal' | 'wide' (default: 'normal'); per-item overrides use pageWidth:{itemId}
  ZoomFactor = 'zoomFactor', // Page zoom factor (e.g. '2' for 200%), restored on launch (WCAG 1.4.4)

  // Checkbox behavior settings
  CheckboxStrikethrough = 'checkboxStrikethrough', // Apply strikethrough to completed items (default: true)
  CheckboxAutoReorder = 'checkboxAutoReorder', // Move completed items to bottom of list (default: true)
  CheckboxNopeEnabled = 'checkboxNopeEnabled', // Enable 3-state checkbox with nope state (default: true)

  // Task state-change warning (GH #79)
  WarnOnTaskStateChangeWithUnsavedComment = 'warnOnTaskStateChangeWithUnsavedComment', // Warn before changing a task's state while a comment draft is unsaved (default: true)

  // Native tab bar visibility (gh#91)
  AlwaysShowTabBar = 'alwaysShowTabBar', // Force the native macOS tab bar visible even on lone-tab windows (default: false)

  // Polling group settings (Tier 2 sync polling)
  PollingRatePerMinute = 'pollingRatePerMinute', // Base polling rate (default 120)
  PollingHitMultiplier = 'pollingHitMultiplier', // Hit acceleration (default 0.25)
  PollingMaxBurstPerSecond = 'pollingMaxBurstPerSecond', // Max burst rate (default 10)
  PollingNormalPriorityReserve = 'pollingNormalPriorityReserve', // Normal priority reserve (default 0.2)
  RecentEditWindowMinutes = 'recentEditWindowMinutes', // Recent edit window (default 5)
  FullRepollIntervalMinutes = 'fullRepollIntervalMinutes', // Full repoll interval (default 30, 0=disabled)
  FastPathMaxDelaySeconds = 'fastPathMaxDelaySeconds', // Fast path handoff threshold (default 60)
  // Per-SD overrides stored as: pollingSettings:{sdId} -> JSON object of partial settings

  // Legal terms acceptance
  AcceptedTermsVersion = 'acceptedTermsVersion', // Version of legal terms user has accepted (e.g., "1.0.0")

  // Quick search
  RecentlyOpened = 'recentlyOpened', // JSON array of {id, type} tuples for recently opened items

  // Editor outline TOC
  ShowOutlineToc = 'showOutlineToc', // Show outline table of contents panel (default: true)

  // Semantic search
  SemanticSearchEnabled = 'semanticSearchEnabled', // Enable semantic search (default: true — unset = enabled, set to 'false' to opt out)

  // Activity log (Temporal Insight Engine)
  ActivityLogRetentionDays = 'activityLogRetentionDays', // 'off' | 'infinite' | number of days (default: 90)

  // Spell check — session-ignored words (cleaned up from Electron's dictionary on next startup)
  IgnoredWords = 'ignoredWords', // JSON: string[] of session-ignored words

  // Tab behavior (macOS only)
  OpenIn = 'openIn', // 'tab' | 'window' — whether double-click/open actions use a new tab or new window (default: 'tab')
}

/**
 * Window bounds (position and size)
 */
export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Editor state for a window (scroll and cursor position)
 */
export interface EditorState {
  scrollTop: number;
  cursorPosition: number; // Character offset in document
}

/**
 * Panel layout state for a window
 * Stores sizes and visibility of resizable panels
 */
export interface PanelLayoutState {
  /** Main layout panel sizes: [leftSidebar%, notesListAndEditor%] */
  panelSizes?: number[];
  /** Left sidebar panel sizes: [folderPanel%, tagsPanel%] */
  leftSidebarSizes?: number[];
  /** Whether the folder panel is visible */
  showFolderPanel?: boolean;
  /** Whether the tags panel is visible */
  showTagPanel?: boolean;
}

/**
 * Window state for session restoration
 * Stores position, size, and content state for each window
 */
export interface WindowState {
  id: string; // Unique window ID (EntityId)
  type:
    | 'main'
    | 'minimal'
    | 'syncStatus'
    | 'noteInfo'
    | 'storageInspector'
    | 'sdPicker'
    | 'attachmentsBrowser'
    | 'about'
    | 'printPreview'
    | 'projectWindow'
    | 'presentation'
    | 'speakerNotes'
    | 'nearbySync';
  noteId?: string | undefined; // For minimal windows, or current note in main
  taskId?: string | undefined; // Current task in main (mutually exclusive with noteId)
  sdId?: string | undefined; // Storage Directory ID for the note
  projectId?: string | undefined; // For project windows
  bounds: WindowBounds;
  isMaximized: boolean;
  isFullScreen: boolean;
  editorState?: EditorState | undefined; // Scroll/cursor position
  panelLayout?: PanelLayoutState | undefined; // Panel sizes and visibility
  /** Shared ID for all windows in the same native tab group (macOS only). Undefined = standalone. */
  tabGroupId?: string | undefined;
  /** Position within the tab group (0 = leftmost tab, ascending). */
  tabIndex?: number | undefined;
  /** Whether this window was the selected (frontmost) tab in its group at quit time. */
  isSelectedTab?: boolean | undefined;
}

/**
 * Project window preferences (per-project settings)
 */
export interface ProjectWindowPreferences {
  viewMode: 'kanban' | 'list'; // Last used view mode
  /**
   * Last selected Kanban board switcher selection. This id is not validated
   * against the project's current boards when persisted or loaded — the
   * board it names may since have been deleted. Callers must treat it as a
   * hint and fall back (e.g. to the first available board) if it no longer
   * resolves.
   */
  selectedBoardId?: EntityId;
}

/**
 * Map of project ID to project window preferences
 */
export type ProjectWindowStatesMap = Record<EntityId, ProjectWindowPreferences>;

/**
 * Serialize window states array to JSON string for storage
 */
export function serializeWindowStates(states: WindowState[]): string {
  return JSON.stringify(states);
}

/**
 * Serialize project window states to JSON string for storage
 */
export function serializeProjectWindowStates(states: ProjectWindowStatesMap): string {
  return JSON.stringify(states);
}

/**
 * Deserialize project window states from JSON string
 */
export function deserializeProjectWindowStates(json: string | null): ProjectWindowStatesMap {
  if (!json) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(json);
    if (typeof parsed !== 'object' || parsed === null) {
      return {};
    }
    return parsed as ProjectWindowStatesMap;
  } catch {
    return {};
  }
}

/**
 * Deserialize window states from JSON string
 * Returns empty array if input is null, invalid, or not an array
 */
export function deserializeWindowStates(json: string | null): WindowState[] {
  if (!json) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed as WindowState[];
  } catch {
    return [];
  }
}

/**
 * Search result from FTS5
 */
export interface SearchResult {
  noteId: EntityId;
  title: string;
  snippet: string; // Highlighted snippet from search
  rank: number; // FTS5 rank score
  folderId: EntityId | null;
  created: number;
  modified: number;
  sdId: string;
}

/**
 * Unified search result that can represent either a note or task
 */
export type UnifiedSearchResult =
  | {
      type: 'note';
      noteId: EntityId;
      title: string;
      snippet: string;
      rank: number;
      folderId: EntityId | null;
      created: number;
      modified: number;
      sdId: string;
    }
  | {
      type: 'task';
      taskId: EntityId;
      noteId: EntityId; // Tasks are stored as notes
      title: string;
      snippet: string;
      rank: number;
      projectId: EntityId;
      projectSlugPrefix: string;
      stateId: string;
      stateName: string;
      stateColor: string;
      priority: 1 | 2 | 3 | 4 | 5;
      folderId: EntityId | null;
      created: number;
      modified: number;
      sdId: string;
    };

/**
 * Note sync state for new append-only log format
 */
export interface NoteSyncState {
  noteId: string;
  sdId: string;
  vectorClock: string; // JSON: { [instanceId]: { sequence, offset, file } }
  documentState: Uint8Array; // Yjs encoded state
  updatedAt: number;
}

/**
 * Task sync state (cached CRDT state for fast loading)
 * Phase 4: Separate task storage
 */
export interface TaskSyncState {
  taskId: string;
  sdId: string;
  vectorClock: string; // JSON: { [instanceId]: { sequence, offset, file } }
  documentState: Uint8Array; // Yjs encoded state
  updatedAt: number;
}

/**
 * Reference sync state (cached CRDT state for fast loading)
 */
export interface ReferenceSyncState {
  referenceId: string;
  sdId: string;
  vectorClock: string; // JSON: { [instanceId]: { sequence, offset, file } }
  documentState: Uint8Array; // Yjs encoded state
  updatedAt: number;
}

/**
 * Folder tree sync state
 */
export interface FolderSyncState {
  sdId: string;
  vectorClock: string; // JSON
  documentState: Uint8Array;
  updatedAt: number;
}

/**
 * Activity log consumption state
 */
export interface ActivityLogState {
  sdId: string;
  instanceId: string;
  lastOffset: number;
  logFile: string;
}

/**
 * Image cache entry
 * @deprecated Use AttachmentCache instead. This is kept for backward compatibility.
 * Tracks image metadata for images stored in sync directories
 */
export interface ImageCache {
  id: EntityId; // EntityId (same as filename without extension)
  sdId: string; // Which sync directory this image belongs to
  filename: string; // Full filename with extension (e.g., "abc123.png")
  mimeType: string; // e.g., "image/png"
  width: number | null; // Original width in pixels (nullable until analyzed)
  height: number | null; // Original height in pixels (nullable until analyzed)
  size: number; // File size in bytes
  created: number; // Timestamp when image was added
}

/**
 * Attachment cache entry
 * Tracks metadata for attachments (images, PDFs, videos) stored in sync directories
 * Replaces ImageCache in schema v22+
 */
export interface AttachmentCache {
  id: string; // 26-char Crockford base32 ID
  sdId: string; // Which sync directory this attachment belongs to
  itemId: string | null; // Note or task ID this attachment belongs to (null for legacy/unknown)
  filename: string; // Full filename with extension (e.g., "document.pdf")
  mimeType: string; // e.g., "application/pdf", "image/png", "video/mp4"
  type: 'image' | 'pdf' | 'video' | 'file'; // Attachment type
  size: number; // File size in bytes
  created: number; // Unix milliseconds when attachment was created/added
  deletedAt: number | null; // Soft deletion timestamp (null if not deleted)

  // Image-specific fields
  width: number | null; // Image/video width in pixels
  height: number | null; // Image/video height in pixels

  // PDF-specific fields
  pageCount: number | null; // Number of pages in PDF
  pdfTitle: string | null; // PDF title from metadata
  pdfAuthor: string | null; // PDF author from metadata
  extractedText?: string | null; // OCR/text-layer extracted text (null if not yet processed)
  dois?: string[] | null; // DOIs detected in extracted text (null if not yet processed or not entitled)

  // Video-specific fields
  duration: number | null; // Video duration in seconds
  codec: string | null; // Video codec (e.g., "h264", "vp9")
}

/**
 * Sequence state for tracking write position
 */
export interface SequenceState {
  sdId: string;
  documentId: string; // noteId or 'folders'
  currentSequence: number;
  currentFile: string;
  currentOffset: number;
}

/**
 * Cached profile presence from SD presence files
 * @see plans/stale-sync-ux/PROFILE-PRESENCE.md
 */
export interface CachedProfilePresence {
  profileId: string;
  instanceId: string | null;
  sdId: string;
  profileName: string | null;
  user: string | null;
  username: string | null;
  hostname: string | null;
  platform: string | null;
  appVersion: string | null;
  lastUpdated: number | null;
  cachedAt: number;
}

/**
 * Comment thread cache entry
 * Cached data extracted from CRDT for fast access
 * @see plans/note-comments/PLAN.md
 */
export interface CommentThreadCache {
  id: EntityId;
  noteId: EntityId;
  anchorStart: Uint8Array;
  anchorEnd: Uint8Array;
  originalText: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  content: string;
  /** Serialized ProseMirror doc for rich comments; null for legacy plain-text comments */
  contentJson: string | null;
  created: number;
  modified: number;
  resolved: boolean;
  resolvedBy: string | null;
  resolvedAt: number | null;
}

/**
 * Comment reply cache entry
 * @see plans/note-comments/PLAN.md
 */
export interface CommentReplyCache {
  id: EntityId;
  threadId: EntityId;
  authorId: string;
  authorName: string;
  authorHandle: string;
  content: string;
  /** Serialized ProseMirror doc for rich replies; null for legacy plain-text replies */
  contentJson: string | null;
  created: number;
  modified: number;
}

/**
 * Comment reaction cache entry
 * @see plans/note-comments/PLAN.md
 */
export interface CommentReactionCache {
  id: EntityId;
  targetType: 'thread' | 'reply';
  targetId: EntityId;
  emoji: string;
  authorId: string;
  authorName: string;
  created: number;
}

/**
 * Favicon cache entry
 * Caches favicons for link chips in oEmbed unfurling
 * @see plans/oembed-link-unfurling/PLAN-PHASE-1.md
 */
export interface FaviconCache {
  domain: string; // Primary key - the domain (e.g., "youtube.com")
  dataUrl: string; // Base64 data URL of the favicon
  fetchedAt: number; // Timestamp when fetched
}

/**
 * Chat channel cache entry
 * Cached data extracted from ChannelDoc (metadata) for fast access
 * @see gh#131
 */
export interface ChatChannelCache {
  id: EntityId;
  sdId: string;
  name: string;
  /** JSON-serialized array of participant ids */
  participantsJson: string;
  pinnedLinkId: string | null;
  description: string | null;
  deleted: boolean;
  purged: boolean;
  created: number;
  modified: number;
}

/**
 * Chat message cache entry
 * @see gh#131
 */
export interface ChatMessageCache {
  id: EntityId;
  channelId: EntityId;
  authorId: string;
  authorName: string;
  authorHandle: string;
  content: string;
  /** Serialized ProseMirror doc for rich messages; null for plain-text messages */
  contentJson: string | null;
  created: number;
  modified: number;
  editedAt: number | null;
  deleted: boolean;
  deletedAt: number | null;
  /**
   * JSON-serialized array of EmbeddedLink (item links found in this message's
   * content, each stamped with that item's vector clock as of send time).
   * null for messages with no embedded links. @see gh#131
   */
  embeddedLinksJson: string | null;
}

/**
 * Chat message reply cache entry
 * @see gh#131
 */
export interface ChatMessageReplyCache {
  id: EntityId;
  messageId: EntityId;
  authorId: string;
  authorName: string;
  authorHandle: string;
  content: string;
  /** Serialized ProseMirror doc for rich replies; null for plain-text replies */
  contentJson: string | null;
  created: number;
  modified: number;
}

/**
 * Chat message reaction cache entry
 * @see gh#131
 */
export interface ChatMessageReactionCache extends ReactionTarget {
  id: EntityId;
  emoji: string;
  authorId: string;
  authorName: string;
  created: number;
}

/**
 * Chat channel sync state (cached CRDT doc state + vector clock for fast loading)
 * Follows the same pattern as ReferenceSyncState.
 * @see gh#131
 */
export interface ChatChannelSyncState {
  channelId: EntityId;
  sdId: string;
  /** JSON: { [instanceId]: { sequence, offset, file } } */
  vectorClock: string;
  documentState: Uint8Array;
  updatedAt: number;
}

/**
 * Thumbnail cache entry
 * Caches thumbnails for oEmbed unfurl cards
 * @see plans/oembed-link-unfurling/PLAN-PHASE-1.md
 */
export interface ThumbnailCache {
  url: string; // Primary key - the original thumbnail URL
  dataUrl: string; // Base64 data URL of the thumbnail
  sizeBytes: number; // Size of the data URL in bytes
  fetchedAt: number; // Timestamp when fetched
}

/**
 * oEmbed fetch cache entry (session-level)
 * Used for deduplicating fetches during a session
 * @see plans/oembed-link-unfurling/PLAN-PHASE-1.md
 */
export interface OEmbedFetchCache {
  url: string; // Primary key - the URL being unfurled
  rawJson: string; // The raw oEmbed response JSON
  fetchedAt: number; // Timestamp when fetched
}

/**
 * Database schema version
 *
 * Version history:
 * - v1: Initial schema
 * - v2: Added pinned field to notes table
 * - v3: Added uuid to storage_dirs, added note_moves table
 * - v4: Added note_links table for inter-note links
 * - v5: Added checkboxes table for tri-state task tracking
 * - v6: Added note_sync_state, folder_sync_state, activity_log_state, sequence_state tables for new append-only log format
 * - v7: Added instance_id column and index to profile_presence_cache for proper activity log lookups
 * - v8: Added images table for image metadata caching
 * - v9: Added comment_threads, comment_replies, comment_reactions tables for note comments
 * - v10: (reserved)
 * - v11: Added favicon_cache, thumbnail_cache, oembed_fetch_cache tables for oEmbed link unfurling
 * - v12: Added projects, tasks, project_states, project_types, task_relationships tables for task tracking
 * - v13: Added kanban_boards and kanban_columns tables for Kanban board caching
 * - v14: Added position column to tasks table for ordering within views
 * - v15: Added task_board_positions table for per-board task positioning in custom boards
 * - v16: Added projects_sync_state table (singleton per SD) for generalized config entity storage
 * - v17: Added task_sync_state table for CRDT sync state tracking of tasks
 * - v18: Added emoji preference columns to users table (emoji_recently_used, emoji_skin_tone_preference, emoji_animations_disabled)
 * - v24: Added purged column to projects table for permanent project deletion
 * - v25: Added note_task_links table for tracking task references in notes
 * - v26: Added smart folder tables (smart_folders, smart_folder_sync_state, smart_folder_item_positions), list_position column to notes
 * - v30: Removed color column from tasks table
 * - v31: Added cli_authorizations table (replaces shared JSON file)
 * - v38: Added references table for bibliographic reference records
 * - v39: Added bibtex_path column to storage_dirs
 * - v40: Added citation_style column to storage_dirs
 * - v41: Added pomodoro_sessions table for Pomodoro timer with word count tracking
 * - v42: Added type_ids_json column to tasks table for multi-type support
 * - v43: Added event_log table for the Activity Log feature
 * - v44: Added attachment_text to notes table (FTS for PDF OCR), extracted_text to attachments table
 * - v45: Added dois column to attachments table for DOI detection results
 * - v46: Added activity_sync_watermark and pending_item_sync tables for durable startup watermarks
 * - v51: Added attachments_fts (FTS5 over filename, PDF title/author, extracted text) for the Attachments Browser
 * - v52: Added encrypted and key_id columns to storage_dirs
 * - v53: Added sort_json column to kanban_columns for per-column card sorting
 * - v54: Added content_json (rich comment ProseMirror doc) to comment_threads and comment_replies
 * - v61: Added chat_channel_read_state table (local-only, per-device unread tracking)
 * - v62: Added chat_channels.description
 * - v63: Added chat_thread_read_state table (local-only, per-device per-thread unread tracking)
 *
 * Migration strategy:
 * - Cache tables (notes, folders, notes_fts): Rebuild from CRDT on version mismatch
 * - User data tables (tags, note_tags, note_links, checkboxes, app_state): Migrate with version-specific logic
 * - Sync state tables: Safe to recreate (will rebuild from files)
 * - Comment tables: Cache only, safe to recreate (rebuilt from CRDT)
 */
export const SCHEMA_VERSION = 64;

/**
 * SQL schema definitions
 */
export const SCHEMA_SQL = {
  /**
   * Note cache table
   */
  notes: `
    CREATE TABLE IF NOT EXISTS notes (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      sd_id TEXT NOT NULL,
      folder_id TEXT,
      created INTEGER NOT NULL,
      modified INTEGER NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0,
      pinned INTEGER NOT NULL DEFAULT 0,
      content_preview TEXT NOT NULL,
      content_text TEXT NOT NULL,
      attachment_text TEXT NOT NULL DEFAULT '',
      list_position TEXT,
      folder_list_position TEXT,
      headings_json TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_notes_sd_id ON notes(sd_id);
    CREATE INDEX IF NOT EXISTS idx_notes_folder_id ON notes(folder_id);
    CREATE INDEX IF NOT EXISTS idx_notes_deleted ON notes(deleted);
    CREATE INDEX IF NOT EXISTS idx_notes_modified ON notes(modified);
    CREATE INDEX IF NOT EXISTS idx_notes_pinned ON notes(pinned);
  `,

  /**
   * FTS5 full-text search for note content
   */
  notesFts: `
    CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
      note_id UNINDEXED,
      title,
      content,
      attachment_text
    );

    -- Triggers to keep FTS index in sync
    CREATE TRIGGER IF NOT EXISTS notes_ai AFTER INSERT ON notes BEGIN
      INSERT INTO notes_fts(rowid, note_id, title, content, attachment_text)
      VALUES (new.rowid, new.id, new.title, new.content_text, new.attachment_text);
    END;

    CREATE TRIGGER IF NOT EXISTS notes_ad AFTER DELETE ON notes BEGIN
      DELETE FROM notes_fts WHERE rowid = old.rowid;
    END;

    CREATE TRIGGER IF NOT EXISTS notes_au AFTER UPDATE ON notes BEGIN
      DELETE FROM notes_fts WHERE rowid = old.rowid;
      INSERT INTO notes_fts(rowid, note_id, title, content, attachment_text)
      VALUES (new.rowid, new.id, new.title, new.content_text, new.attachment_text);
    END;
  `,

  /**
   * Folder cache table
   */
  folders: `
    CREATE TABLE IF NOT EXISTS folders (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      parent_id TEXT,
      sd_id TEXT NOT NULL,
      "order" INTEGER NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_folders_sd_id ON folders(sd_id);
    CREATE INDEX IF NOT EXISTS idx_folders_parent_id ON folders(parent_id);
  `,

  /**
   * Tags table
   */
  tags: `
    CREATE TABLE IF NOT EXISTS tags (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE
    );

    CREATE INDEX IF NOT EXISTS idx_tags_name ON tags(name COLLATE NOCASE);
  `,

  /**
   * Note-Tag association table
   */
  noteTags: `
    CREATE TABLE IF NOT EXISTS note_tags (
      note_id TEXT NOT NULL,
      tag_id TEXT NOT NULL,
      PRIMARY KEY (note_id, tag_id),
      FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE,
      FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_note_tags_note_id ON note_tags(note_id);
    CREATE INDEX IF NOT EXISTS idx_note_tags_tag_id ON note_tags(tag_id);
  `,

  /**
   * Inter-Note Links table
   * Tracks links from one note to another
   */
  noteLinks: `
    CREATE TABLE IF NOT EXISTS note_links (
      source_note_id TEXT NOT NULL,
      target_note_id TEXT NOT NULL,
      PRIMARY KEY (source_note_id, target_note_id),
      FOREIGN KEY (source_note_id) REFERENCES notes(id) ON DELETE CASCADE,
      FOREIGN KEY (target_note_id) REFERENCES notes(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_note_links_source ON note_links(source_note_id);
    CREATE INDEX IF NOT EXISTS idx_note_links_target ON note_links(target_note_id);
  `,

  /**
   * Note-Task Links table
   * Tracks links from notes to tasks (task references within note content)
   */
  noteTaskLinks: `
    CREATE TABLE IF NOT EXISTS note_task_links (
      source_note_id TEXT NOT NULL,
      target_task_id TEXT NOT NULL,
      PRIMARY KEY (source_note_id, target_task_id),
      FOREIGN KEY (source_note_id) REFERENCES notes(id) ON DELETE CASCADE,
      FOREIGN KEY (target_task_id) REFERENCES tasks(note_id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_note_task_links_source ON note_task_links(source_note_id);
    CREATE INDEX IF NOT EXISTS idx_note_task_links_target ON note_task_links(target_task_id);
  `,

  /**
   * Note-Folder Links table
   * Tracks links from notes to folders (folder references within note content)
   */
  noteFolderLinks: `
    CREATE TABLE IF NOT EXISTS note_folder_links (
      source_note_id TEXT NOT NULL,
      target_folder_id TEXT NOT NULL,
      PRIMARY KEY (source_note_id, target_folder_id),
      FOREIGN KEY (source_note_id) REFERENCES notes(id) ON DELETE CASCADE,
      FOREIGN KEY (target_folder_id) REFERENCES folders(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_note_folder_links_source ON note_folder_links(source_note_id);
    CREATE INDEX IF NOT EXISTS idx_note_folder_links_target ON note_folder_links(target_folder_id);
  `,

  /**
   * Checkboxes table
   * Tracks tri-state checkboxes/tasks from notes
   */
  checkboxes: `
    CREATE TABLE IF NOT EXISTS checkboxes (
      id TEXT PRIMARY KEY,
      note_id TEXT NOT NULL,
      state TEXT NOT NULL CHECK(state IN ('unchecked', 'checked', 'nope')),
      text TEXT NOT NULL,
      position INTEGER NOT NULL,
      created INTEGER NOT NULL,
      modified INTEGER NOT NULL,
      FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_checkboxes_note_id ON checkboxes(note_id);
    CREATE INDEX IF NOT EXISTS idx_checkboxes_state ON checkboxes(state);
    CREATE INDEX IF NOT EXISTS idx_checkboxes_modified ON checkboxes(modified);
  `,

  /**
   * Users table
   *
   * Note: emoji_recently_used, emoji_skin_tone_preference, and emoji_animations_disabled
   * columns are added via migration v16 for existing databases. For new databases,
   * the migration also runs to ensure these columns are created.
   */
  users: `
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      last_seen INTEGER NOT NULL
    );
  `,

  /**
   * Storage Directories table
   */
  storageDirs: `
    CREATE TABLE IF NOT EXISTS storage_dirs (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      path TEXT NOT NULL UNIQUE,
      uuid TEXT,
      created INTEGER NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 0,
      encrypted INTEGER NOT NULL DEFAULT 0,
      key_id TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_storage_dirs_is_active ON storage_dirs(is_active);
    CREATE INDEX IF NOT EXISTS idx_storage_dirs_uuid ON storage_dirs(uuid);
  `,

  /**
   * Note Moves table (for atomic cross-SD move operations)
   */
  noteMoves: `
    CREATE TABLE IF NOT EXISTS note_moves (
      id TEXT PRIMARY KEY,
      note_id TEXT NOT NULL,
      source_sd_uuid TEXT NOT NULL,
      target_sd_uuid TEXT NOT NULL,
      target_folder_id TEXT,
      state TEXT NOT NULL,
      initiated_by TEXT NOT NULL,
      initiated_at INTEGER NOT NULL,
      last_modified INTEGER NOT NULL,
      source_sd_path TEXT,
      target_sd_path TEXT,
      error TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_note_moves_state ON note_moves(state);
    CREATE INDEX IF NOT EXISTS idx_note_moves_note_id ON note_moves(note_id);
    CREATE INDEX IF NOT EXISTS idx_note_moves_last_modified ON note_moves(last_modified);
  `,

  /**
   * App state table
   */
  appState: `
    CREATE TABLE IF NOT EXISTS app_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `,

  /**
   * Schema version table
   * Tracks current schema version and migration history
   */
  version: `
    CREATE TABLE IF NOT EXISTS schema_version (
      version INTEGER PRIMARY KEY,
      applied_at INTEGER NOT NULL,
      description TEXT NOT NULL
    );
  `,

  /**
   * Note sync state table
   * Stores vector clock and document state for each note
   */
  noteSyncState: `
    CREATE TABLE IF NOT EXISTS note_sync_state (
      note_id TEXT NOT NULL,
      sd_id TEXT NOT NULL,
      vector_clock TEXT NOT NULL,
      document_state BLOB NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (note_id, sd_id)
    );

    CREATE INDEX IF NOT EXISTS idx_note_sync_state_sd_id ON note_sync_state(sd_id);
    CREATE INDEX IF NOT EXISTS idx_note_sync_state_updated_at ON note_sync_state(updated_at);
  `,

  /**
   * Folder sync state table
   * Stores vector clock and document state for folder tree per SD
   */
  folderSyncState: `
    CREATE TABLE IF NOT EXISTS folder_sync_state (
      sd_id TEXT PRIMARY KEY,
      vector_clock TEXT NOT NULL,
      document_state BLOB NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `,

  /**
   * Activity log state table
   * Tracks consumption position in other instances' activity logs
   */
  activityLogState: `
    CREATE TABLE IF NOT EXISTS activity_log_state (
      sd_id TEXT NOT NULL,
      instance_id TEXT NOT NULL,
      last_offset INTEGER NOT NULL,
      log_file TEXT NOT NULL,
      PRIMARY KEY (sd_id, instance_id)
    );

    CREATE INDEX IF NOT EXISTS idx_activity_log_state_sd_id ON activity_log_state(sd_id);
  `,

  /**
   * Sequence state table
   * Tracks current write position for each document
   */
  sequenceState: `
    CREATE TABLE IF NOT EXISTS sequence_state (
      sd_id TEXT NOT NULL,
      document_id TEXT NOT NULL,
      current_sequence INTEGER NOT NULL,
      current_file TEXT NOT NULL,
      current_offset INTEGER NOT NULL,
      PRIMARY KEY (sd_id, document_id)
    );

    CREATE INDEX IF NOT EXISTS idx_sequence_state_sd_id ON sequence_state(sd_id);
  `,

  /**
   * Profile presence cache table
   * Caches profile presence info from SDs for the Stale Sync UI
   * @see plans/stale-sync-ux/PROFILE-PRESENCE.md
   *
   * Note: instance_id column and its index are added via migration (v7) to support
   * existing databases. For new databases, the migration also runs to ensure the
   * index is created.
   */
  profilePresenceCache: `
    CREATE TABLE IF NOT EXISTS profile_presence_cache (
      profile_id TEXT NOT NULL,
      sd_id TEXT NOT NULL,
      profile_name TEXT,
      user TEXT,
      username TEXT,
      hostname TEXT,
      platform TEXT,
      app_version TEXT,
      last_updated INTEGER,
      cached_at INTEGER NOT NULL,
      PRIMARY KEY (profile_id, sd_id)
    );

    CREATE INDEX IF NOT EXISTS idx_profile_presence_cache_sd_id ON profile_presence_cache(sd_id);
  `,

  /**
   * Images table
   * @deprecated Use attachments table instead (schema v22+)
   * Tracks metadata for images stored in sync directory media folders
   * @see plans/add-images/PLAN-PHASE-1.md
   */
  images: `
    CREATE TABLE IF NOT EXISTS images (
      id TEXT PRIMARY KEY,
      sd_id TEXT NOT NULL,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      width INTEGER,
      height INTEGER,
      size INTEGER NOT NULL,
      created INTEGER NOT NULL,
      FOREIGN KEY (sd_id) REFERENCES storage_dirs(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_images_sd_id ON images(sd_id);
  `,

  /**
   * Attachments table (replaces images table in v22+)
   * Tracks metadata for all attachments (images, PDFs, videos) stored in sync directories
   * @see plans/task-attachments/PLAN.md
   */
  attachments: `
    CREATE TABLE IF NOT EXISTS attachments (
      id TEXT PRIMARY KEY,
      sd_id TEXT NOT NULL,
      item_id TEXT,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      type TEXT NOT NULL,
      size INTEGER NOT NULL,
      created INTEGER NOT NULL,
      deleted_at INTEGER,

      -- Image/video fields
      width INTEGER,
      height INTEGER,

      -- PDF fields
      page_count INTEGER,
      pdf_title TEXT,
      pdf_author TEXT,
      extracted_text TEXT,
      dois TEXT,

      -- Video fields
      duration REAL,
      codec TEXT,

      FOREIGN KEY (sd_id) REFERENCES storage_dirs(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_attachments_sd_id ON attachments(sd_id);
    CREATE INDEX IF NOT EXISTS idx_attachments_type ON attachments(type);
    CREATE INDEX IF NOT EXISTS idx_attachments_mime_type ON attachments(mime_type);
    CREATE INDEX IF NOT EXISTS idx_attachments_deleted_at ON attachments(deleted_at);
  `,

  /**
   * FTS5 full-text search over attachment metadata and extracted text (v51)
   * Cache only: rebuilt from the attachments table by the v51 migration.
   * Owner (note/task) titles are NOT indexed here; they are matched at query time
   * so that renaming a note never leaves a stale index.
   */
  attachmentsFts: `
    CREATE VIRTUAL TABLE IF NOT EXISTS attachments_fts USING fts5(
      attachment_id UNINDEXED,
      filename,
      pdf_title,
      pdf_author,
      extracted_text
    );

    CREATE TRIGGER IF NOT EXISTS attachments_ai AFTER INSERT ON attachments BEGIN
      INSERT INTO attachments_fts(rowid, attachment_id, filename, pdf_title, pdf_author, extracted_text)
      VALUES (new.rowid, new.id, new.filename, COALESCE(new.pdf_title, ''), COALESCE(new.pdf_author, ''), COALESCE(new.extracted_text, ''));
    END;

    CREATE TRIGGER IF NOT EXISTS attachments_ad AFTER DELETE ON attachments BEGIN
      DELETE FROM attachments_fts WHERE rowid = old.rowid;
    END;

    CREATE TRIGGER IF NOT EXISTS attachments_au AFTER UPDATE ON attachments BEGIN
      DELETE FROM attachments_fts WHERE rowid = old.rowid;
      INSERT INTO attachments_fts(rowid, attachment_id, filename, pdf_title, pdf_author, extracted_text)
      VALUES (new.rowid, new.id, new.filename, COALESCE(new.pdf_title, ''), COALESCE(new.pdf_author, ''), COALESCE(new.extracted_text, ''));
    END;
  `,

  /**
   * Comment threads table
   * Stores comment threads anchored to text selections in notes
   * @see plans/note-comments/PLAN.md
   */
  commentThreads: `
    CREATE TABLE IF NOT EXISTS comment_threads (
      id TEXT PRIMARY KEY,
      note_id TEXT NOT NULL,
      anchor_start BLOB NOT NULL,
      anchor_end BLOB NOT NULL,
      original_text TEXT NOT NULL,
      author_id TEXT NOT NULL,
      author_name TEXT NOT NULL,
      author_handle TEXT NOT NULL,
      content TEXT NOT NULL,
      content_json TEXT,
      created INTEGER NOT NULL,
      modified INTEGER NOT NULL,
      resolved INTEGER NOT NULL DEFAULT 0,
      resolved_by TEXT,
      resolved_at INTEGER,
      FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_comment_threads_note_id ON comment_threads(note_id);
    CREATE INDEX IF NOT EXISTS idx_comment_threads_resolved ON comment_threads(resolved);
  `,

  /**
   * Comment replies table
   * Stores replies to comment threads (single-level threading)
   * @see plans/note-comments/PLAN.md
   */
  commentReplies: `
    CREATE TABLE IF NOT EXISTS comment_replies (
      id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      author_id TEXT NOT NULL,
      author_name TEXT NOT NULL,
      author_handle TEXT NOT NULL,
      content TEXT NOT NULL,
      content_json TEXT,
      created INTEGER NOT NULL,
      modified INTEGER NOT NULL,
      FOREIGN KEY (thread_id) REFERENCES comment_threads(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_comment_replies_thread_id ON comment_replies(thread_id);
  `,

  /**
   * Comment reactions table
   * Stores emoji reactions on threads or replies
   * @see plans/note-comments/PLAN.md
   */
  commentReactions: `
    CREATE TABLE IF NOT EXISTS comment_reactions (
      id TEXT PRIMARY KEY,
      target_type TEXT NOT NULL CHECK(target_type IN ('thread', 'reply')),
      target_id TEXT NOT NULL,
      emoji TEXT NOT NULL,
      author_id TEXT NOT NULL,
      author_name TEXT NOT NULL,
      created INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_comment_reactions_target ON comment_reactions(target_type, target_id);
  `,

  /**
   * Favicon cache table
   * Caches favicons for link chips in oEmbed unfurling
   * Favicons are small and shared across all documents
   * @see plans/oembed-link-unfurling/PLAN-PHASE-1.md
   */
  faviconCache: `
    CREATE TABLE IF NOT EXISTS favicon_cache (
      domain TEXT PRIMARY KEY,
      data_url TEXT NOT NULL,
      fetched_at INTEGER NOT NULL
    );
  `,

  /**
   * Thumbnail cache table
   * Caches thumbnails for oEmbed unfurl cards
   * Thumbnails can be larger, so we track size for cache management
   * @see plans/oembed-link-unfurling/PLAN-PHASE-1.md
   */
  thumbnailCache: `
    CREATE TABLE IF NOT EXISTS thumbnail_cache (
      url TEXT PRIMARY KEY,
      data_url TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      fetched_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_thumbnail_cache_fetched_at ON thumbnail_cache(fetched_at);
  `,

  /**
   * oEmbed fetch cache table
   * Session-level cache for deduplicating oEmbed fetches
   * Can be cleared on app restart
   * @see plans/oembed-link-unfurling/PLAN-PHASE-1.md
   */
  oembedFetchCache: `
    CREATE TABLE IF NOT EXISTS oembed_fetch_cache (
      url TEXT PRIMARY KEY,
      raw_json TEXT NOT NULL,
      fetched_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_oembed_fetch_cache_fetched_at ON oembed_fetch_cache(fetched_at);
  `,

  // ============================================================================
  // TASK TRACKING SYSTEM (v12)
  // ============================================================================

  /**
   * Projects table
   * Projects are first-class entities that group related tasks
   * @see plans/task-tracking-system/PLAN-PHASE-1.md
   */
  projects: `
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      sd_id TEXT NOT NULL,
      name TEXT NOT NULL,
      slug_prefix TEXT NOT NULL,
      description TEXT,
      default_folder_id TEXT,
      deleted INTEGER NOT NULL DEFAULT 0,
      purged INTEGER NOT NULL DEFAULT 0,
      created INTEGER NOT NULL,
      modified INTEGER NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      UNIQUE(sd_id, slug_prefix)
    );

    CREATE INDEX IF NOT EXISTS idx_projects_sd_id ON projects(sd_id);
    CREATE INDEX IF NOT EXISTS idx_projects_slug_prefix ON projects(slug_prefix);
    CREATE INDEX IF NOT EXISTS idx_projects_deleted ON projects(deleted);
  `,

  /**
   * Project states configuration table
   * Stores workflow states for each project (e.g., To Do, In Progress, Done)
   * @see plans/task-tracking-system/PLAN-PHASE-1.md
   */
  projectStates: `
    CREATE TABLE IF NOT EXISTS project_states (
      id TEXT NOT NULL,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      color TEXT NOT NULL,
      is_terminal INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL,
      PRIMARY KEY (project_id, id)
    );

    CREATE INDEX IF NOT EXISTS idx_project_states_project_id ON project_states(project_id);
  `,

  /**
   * Project types configuration table
   * Stores task type categories for each project (e.g., Bug, Feature, Chore)
   * @see plans/task-tracking-system/PLAN-PHASE-1.md
   */
  projectTypes: `
    CREATE TABLE IF NOT EXISTS project_types (
      id TEXT NOT NULL,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      icon TEXT,
      sort_order INTEGER NOT NULL,
      PRIMARY KEY (project_id, id)
    );

    CREATE INDEX IF NOT EXISTS idx_project_types_project_id ON project_types(project_id);
  `,

  /**
   * Tasks table
   * Tasks are notes with additional project management metadata
   * References the notes table via note_id (task content is stored as a note)
   * @see plans/task-tracking-system/PLAN-PHASE-1.md
   */
  tasks: `
    CREATE TABLE IF NOT EXISTS tasks (
      note_id TEXT PRIMARY KEY REFERENCES notes(id) ON DELETE CASCADE,
      project_id TEXT NOT NULL REFERENCES projects(id),
      state_id TEXT NOT NULL,
      priority INTEGER NOT NULL DEFAULT 3 CHECK (priority >= 1 AND priority <= 5),
      type_id TEXT,
      type_ids_json TEXT,
      parent_task_id TEXT REFERENCES tasks(note_id) ON DELETE SET NULL,
      position TEXT,
      list_position TEXT,
      folder_list_position TEXT,
      assignee_id TEXT,
      created INTEGER NOT NULL,
      modified INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tasks_project_id ON tasks(project_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_state_id ON tasks(state_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_parent_task_id ON tasks(parent_task_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_priority ON tasks(priority);
    CREATE INDEX IF NOT EXISTS idx_tasks_modified ON tasks(modified);
    -- Note: idx_tasks_position index is created in migrateToVersion14 for existing databases
    -- For new databases, it will be created when v14 migration runs
    -- Note: idx_tasks_list_position index is created in migrateToVersion20 for existing databases
  `,

  /**
   * Task sync state table
   * Stores vector clock and document state for each task (CRDT sync)
   */
  taskSyncState: `
    CREATE TABLE IF NOT EXISTS task_sync_state (
      task_id TEXT NOT NULL,
      sd_id TEXT NOT NULL,
      vector_clock TEXT NOT NULL,
      document_state BLOB NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (task_id, sd_id)
    );

    CREATE INDEX IF NOT EXISTS idx_task_sync_state_sd_id ON task_sync_state(sd_id);
    CREATE INDEX IF NOT EXISTS idx_task_sync_state_updated_at ON task_sync_state(updated_at);
  `,

  /**
   * Task relationships table
   * Stores relationships between tasks (blocks, discovered_from)
   * @see plans/task-tracking-system/PLAN-PHASE-1.md
   */
  taskRelationships: `
    CREATE TABLE IF NOT EXISTS task_relationships (
      task_id TEXT NOT NULL REFERENCES tasks(note_id) ON DELETE CASCADE,
      related_task_id TEXT NOT NULL REFERENCES tasks(note_id) ON DELETE CASCADE,
      relationship_type TEXT NOT NULL CHECK (relationship_type IN ('blocks', 'discovered_from')),
      created INTEGER NOT NULL,
      PRIMARY KEY (task_id, related_task_id, relationship_type)
    );

    CREATE INDEX IF NOT EXISTS idx_task_relationships_related_task_id ON task_relationships(related_task_id);
    CREATE INDEX IF NOT EXISTS idx_task_relationships_type ON task_relationships(relationship_type);
  `,

  /**
   * Tasks FTS (full-text search) table
   * Enables searching tasks by title and content
   * @see plans/task-tracking-system/PLAN-PHASE-1.md
   */
  tasksFts: `
    CREATE VIRTUAL TABLE IF NOT EXISTS tasks_fts USING fts5(
      note_id UNINDEXED,
      title,
      content
    );
  `,

  /**
   * Project sync state table (DEPRECATED — superseded by projects_sync_state)
   * Originally stored per-project CRDT sync state keyed by (project_id, sd_id).
   * Replaced by projects_sync_state which stores all projects in a single CRDT
   * document per SD. This DDL is retained because it ran in the v12 migration;
   * no code reads from or writes to this table.
   * @deprecated Use projects_sync_state instead
   */
  projectSyncState: `
    CREATE TABLE IF NOT EXISTS project_sync_state (
      project_id TEXT NOT NULL,
      sd_id TEXT NOT NULL,
      vector_clock TEXT NOT NULL,
      document_state BLOB NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (project_id, sd_id)
    );

    CREATE INDEX IF NOT EXISTS idx_project_sync_state_sd_id ON project_sync_state(sd_id);
    CREATE INDEX IF NOT EXISTS idx_project_sync_state_updated_at ON project_sync_state(updated_at);
  `,

  /**
   * Projects sync state table (singleton per SD)
   * Stores vector clock and document state for ProjectsDoc CRDT (all projects in one doc)
   * @see plans/task-tracking-system/PLAN-PHASE-4-BIS.md
   */
  projectsSyncState: `
    CREATE TABLE IF NOT EXISTS projects_sync_state (
      sd_id TEXT PRIMARY KEY,
      vector_clock TEXT NOT NULL,
      document_state BLOB NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `,

  // ============================================================================
  // KANBAN BOARD SYSTEM (v13)
  // ============================================================================

  /**
   * Kanban boards table
   * Caches board configurations from ProjectDoc CRDT
   * @see plans/task-tracking-system/PLAN-PHASE-4.md
   */
  kanbanBoards: `
    CREATE TABLE IF NOT EXISTS kanban_boards (
      id TEXT NOT NULL,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      board_type TEXT NOT NULL CHECK (board_type IN ('state-based', 'custom')),
      sort_order INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (project_id, id)
    );

    CREATE INDEX IF NOT EXISTS idx_kanban_boards_project_id ON kanban_boards(project_id);
  `,

  /**
   * Kanban columns table
   * Caches column configurations from ProjectDoc CRDT
   * @see plans/task-tracking-system/PLAN-PHASE-4.md
   */
  kanbanColumns: `
    CREATE TABLE IF NOT EXISTS kanban_columns (
      id TEXT NOT NULL,
      board_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      name TEXT NOT NULL,
      sort_order INTEGER NOT NULL,
      color TEXT,
      state_id TEXT,
      filter_json TEXT,
      sort_json TEXT,
      PRIMARY KEY (project_id, board_id, id),
      FOREIGN KEY (project_id, board_id) REFERENCES kanban_boards(project_id, id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_kanban_columns_board_id ON kanban_columns(project_id, board_id);
  `,

  /**
   * Task board positions table
   * Stores per-board positioning for tasks in custom Kanban boards.
   * Allows manual column assignment and ordering within columns.
   * For state-based boards, position is derived from task.state_id.
   */
  taskBoardPositions: `
    CREATE TABLE IF NOT EXISTS task_board_positions (
      task_id TEXT NOT NULL REFERENCES tasks(note_id) ON DELETE CASCADE,
      board_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      column_id TEXT,
      position REAL NOT NULL,
      PRIMARY KEY (task_id, board_id),
      FOREIGN KEY (project_id, board_id) REFERENCES kanban_boards(project_id, id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_task_board_positions_board ON task_board_positions(project_id, board_id);
    CREATE INDEX IF NOT EXISTS idx_task_board_positions_column ON task_board_positions(project_id, board_id, column_id);
  `,

  // ============================================================================
  // SMART FOLDERS (v25)
  // ============================================================================

  /**
   * Smart folders table
   * Caches smart folder definitions from SmartFolderDoc CRDT
   */
  smartFolders: `
    CREATE TABLE IF NOT EXISTS smart_folders (
      id TEXT PRIMARY KEY,
      sd_id TEXT NOT NULL,
      name TEXT NOT NULL,
      icon TEXT NOT NULL,
      filter_json TEXT NOT NULL,
      sort_json TEXT NOT NULL,
      created INTEGER NOT NULL,
      modified INTEGER NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_smart_folders_sd_id ON smart_folders(sd_id);
  `,

  /**
   * Smart folder sync state table (singleton per SD)
   * Stores vector clock and document state for SmartFolderDoc CRDT
   */
  smartFolderSyncState: `
    CREATE TABLE IF NOT EXISTS smart_folder_sync_state (
      sd_id TEXT PRIMARY KEY,
      vector_clock TEXT NOT NULL,
      document_state BLOB NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `,

  /**
   * Smart folder item positions table
   * SQLite cache of CRDT item positions for query ordering
   */
  smartFolderItemPositions: `
    CREATE TABLE IF NOT EXISTS smart_folder_item_positions (
      smart_folder_id TEXT NOT NULL,
      item_id TEXT NOT NULL,
      item_type TEXT NOT NULL,
      position TEXT NOT NULL,
      PRIMARY KEY (smart_folder_id, item_id)
    );

    CREATE INDEX IF NOT EXISTS idx_smart_folder_item_positions_folder ON smart_folder_item_positions(smart_folder_id);
  `,

  // ============================================================================
  // CLI AUTHORIZATIONS (v31)
  // ============================================================================

  /**
   * CLI authorizations table
   * Stores CLI access tokens per profile (replaces shared cli-authorizations.json file)
   * Each entry grants a CLI client access with a specific scope
   */
  cliAuthorizations: `
    CREATE TABLE IF NOT EXISTS cli_authorizations (
      shared_secret TEXT PRIMARY KEY,
      cwd TEXT NOT NULL,
      scope_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      last_used_at INTEGER
    );

    CREATE INDEX IF NOT EXISTS idx_cli_authorizations_cwd ON cli_authorizations(cwd);
  `,

  /**
   * Note section embeddings table
   * Stores vector embeddings for semantic search. Each row is one section
   * of a note or task, chunked on ## headings. Embeddings are derived data
   * (not synced via CRDT) — rebuilt from content when needed.
   */
  noteSectionEmbeddings: `
    CREATE TABLE IF NOT EXISTS note_section_embeddings (
      id TEXT PRIMARY KEY,
      note_id TEXT NOT NULL,
      sd_id TEXT NOT NULL,
      heading TEXT,
      heading_id TEXT,
      section_index INTEGER NOT NULL,
      content_hash TEXT NOT NULL,
      model_version TEXT NOT NULL,
      embedding BLOB NOT NULL,
      embedded_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_nse_note_id ON note_section_embeddings(note_id);
    CREATE INDEX IF NOT EXISTS idx_nse_sd_id ON note_section_embeddings(sd_id);
    CREATE INDEX IF NOT EXISTS idx_nse_content_hash ON note_section_embeddings(content_hash);
    CREATE INDEX IF NOT EXISTS idx_nse_model_version ON note_section_embeddings(model_version);
  `,

  // ============================================================================
  // REFERENCES (v38)
  // ============================================================================

  /**
   * Reference sync state table
   * Stores CRDT snapshot state per reference per SD for fast loading.
   * Follows the same pattern as note_sync_state and task_sync_state.
   */
  referenceSyncState: `
    CREATE TABLE IF NOT EXISTS reference_sync_state (
      reference_id TEXT NOT NULL,
      sd_id TEXT NOT NULL,
      vector_clock TEXT NOT NULL,
      document_state BLOB NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (reference_id, sd_id)
    );

    CREATE INDEX IF NOT EXISTS idx_reference_sync_state_sd_id ON reference_sync_state(sd_id);
    CREATE INDEX IF NOT EXISTS idx_reference_sync_state_updated_at ON reference_sync_state(updated_at);
  `,

  /**
   * References table
   * SQLite cache for bibliographic reference records.
   * CRDT is the source of truth; this table is a write-through cache.
   * Per-item sharded CRDT: {SD}/references/{a}/{b}/{id}/logs/
   */
  references: `
    CREATE TABLE IF NOT EXISTS reference_cache (
      id TEXT PRIMARY KEY,
      sd_id TEXT NOT NULL,
      citekey TEXT NOT NULL,
      title TEXT NOT NULL,
      authors_json TEXT NOT NULL DEFAULT '[]',
      year INTEGER,
      abstract TEXT NOT NULL DEFAULT '',
      journal TEXT NOT NULL DEFAULT '',
      doi TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL DEFAULT '',
      type TEXT NOT NULL DEFAULT 'misc',
      tags_json TEXT NOT NULL DEFAULT '[]',
      source_file TEXT NOT NULL DEFAULT '',
      created INTEGER NOT NULL,
      modified INTEGER NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_reference_cache_sd_id ON reference_cache(sd_id);
    CREATE INDEX IF NOT EXISTS idx_reference_cache_citekey ON reference_cache(sd_id, citekey);
    CREATE INDEX IF NOT EXISTS idx_reference_cache_modified ON reference_cache(modified);
  `,

  /**
   * v39 migration: Add bibtex_path column to storage_dirs
   */
  bibtexMigration: `ALTER TABLE storage_dirs ADD COLUMN bibtex_path TEXT;`,

  /**
   * v40 migration: Add citation_style column to storage_dirs
   */
  citationStyleMigration: `ALTER TABLE storage_dirs ADD COLUMN citation_style TEXT;`,

  /**
   * Pomodoro sessions table (v41)
   * Stores completed Pomodoro work/break sessions with word count data.
   */
  pomodoroSessions: `
    CREATE TABLE IF NOT EXISTS pomodoro_sessions (
      id TEXT PRIMARY KEY,
      sd_id TEXT NOT NULL,
      start_time INTEGER NOT NULL,
      end_time INTEGER NOT NULL,
      word_count INTEGER NOT NULL DEFAULT 0,
      session_type TEXT NOT NULL CHECK(session_type IN ('work', 'short_break', 'long_break'))
    );

    CREATE INDEX IF NOT EXISTS idx_pomodoro_sessions_sd_id ON pomodoro_sessions(sd_id);
    CREATE INDEX IF NOT EXISTS idx_pomodoro_sessions_start_time ON pomodoro_sessions(start_time DESC);
  `,

  /**
   * Event log table (v43) — persistent per-device record of mutations and
   * debounced "opened" events. Populated by EventLogSink which subscribes
   * to the in-process EventBus. Not synced across devices.
   *
   * Naming: internal code uses `event_log` / `EventLogRepository` to avoid
   * collision with the sync-coordination `activity-logger.ts` in shared.
   * User-facing name is "Activity Log".
   */
  eventLog: `
    CREATE TABLE IF NOT EXISTS event_log (
      id TEXT PRIMARY KEY,
      seq INTEGER,
      type TEXT NOT NULL,
      item_type TEXT NOT NULL,
      item_id TEXT NOT NULL,
      item_slug TEXT,
      timestamp_ms INTEGER NOT NULL,
      source TEXT NOT NULL CHECK(source IN ('local', 'sync')),
      payload_json TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_event_log_timestamp ON event_log(timestamp_ms DESC);
    CREATE INDEX IF NOT EXISTS idx_event_log_item ON event_log(item_type, item_id, timestamp_ms DESC);
    CREATE INDEX IF NOT EXISTS idx_event_log_type ON event_log(type, timestamp_ms DESC);
  `,

  /**
   * Activity-sync watermark table (v45).
   * Tracks how many lines of each other instance's activity log we have
   * processed. Keyed by (sd_id, file) so file-name changes (log rollover)
   * are handled naturally. On SD detach, cascade-delete by sd_id.
   */
  activitySyncWatermark: `
    CREATE TABLE IF NOT EXISTS activity_sync_watermark (
      sd_id      TEXT NOT NULL,
      file       TEXT NOT NULL,
      line_count INTEGER NOT NULL,
      file_size  INTEGER NOT NULL,
      updated_ts INTEGER NOT NULL,
      PRIMARY KEY (sd_id, file)
    );
  `,

  /**
   * Pending item sync table (v45).
   * One row per (sd_id, item_id, source_instance_id) that has been seen in an
   * activity log but whose CRDT content has not yet reached the expected
   * sequence on disk. Rows are removed only when the on-disk vector clock
   * for that source instance is >= expected_sequence (INV-5). On SD detach,
   * cascade-delete by sd_id.
   */
  pendingItemSync: `
    CREATE TABLE IF NOT EXISTS pending_item_sync (
      sd_id               TEXT NOT NULL,
      item_id             TEXT NOT NULL,
      item_type           TEXT NOT NULL
                            CHECK (item_type IN
                              (${PENDING_ITEM_SYNC_ALLOWED_TYPES})),
      source_instance_id  TEXT NOT NULL,
      expected_sequence   INTEGER NOT NULL,
      expected_profile_seq TEXT NOT NULL DEFAULT '',
      first_seen_ts       INTEGER NOT NULL,
      last_attempt_ts     INTEGER,
      attempt_count       INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (sd_id, item_id, source_instance_id)
    );

    CREATE INDEX IF NOT EXISTS idx_pending_item_sync_sd ON pending_item_sync(sd_id);
  `,

  /**
   * Peer pending updates table (v48).
   * Temporary holding area for Yjs updates received from peer devices via MPC
   * (Multipeer Connectivity). Rows are applied to in-memory Y.Docs immediately
   * and cleaned up once iCloud delivers the canonical .crdtlog SD files.
   * This is a deliberate exception to the CRDT→activity-log→SQL write invariant.
   * See ADR/storage/peer-received-updates.md.
   */
  peerPendingUpdates: `
    CREATE TABLE IF NOT EXISTS peer_pending_updates (
      id                 TEXT     PRIMARY KEY,
      item_id            TEXT     NOT NULL,
      item_type          TEXT     NOT NULL,
      sender_instance_id TEXT     NOT NULL,
      sender_sequence    INTEGER  NOT NULL,
      update_data        BLOB     NOT NULL,
      received_at        INTEGER  NOT NULL
    );

    CREATE INDEX IF NOT EXISTS peer_pending_updates_by_item
      ON peer_pending_updates(item_id, item_type);

    CREATE INDEX IF NOT EXISTS peer_pending_updates_by_sender
      ON peer_pending_updates(sender_instance_id, item_id, sender_sequence);
  `,

  /**
   * Trusted peers for MPC peer-to-peer sync.
   * Keyed by instanceId (per-installation); approved_at records when trust was granted.
   * shared_sd_keys stored as JSON array of SD uuid strings.
   * See ADR/storage/peer-received-updates.md and ios-desktop-schema-alignment ADR.
   */
  trustedPeers: `
    CREATE TABLE IF NOT EXISTS trusted_peers (
      instance_id     TEXT     PRIMARY KEY,
      device_name     TEXT     NOT NULL,
      shared_sd_keys  TEXT     NOT NULL,
      approved_at     INTEGER  NOT NULL
    );
  `,

  /**
   * Pending SD deletions (v55).
   * Tracks the old copy of an SD left behind after an encrypt/decrypt conversion's
   * switchOver, so the user can be offered a backup-then-delete of it immediately
   * or at any later time via a persistent "come back later" list. A row's presence
   * means the old directory is still pending cleanup; it is removed once the user
   * deletes (backs up + removes) it or dismisses it. See ADR/security/encryption-at-rest.md.
   */
  pendingSdDeletions: `
    CREATE TABLE IF NOT EXISTS pending_sd_deletions (
      sd_id          TEXT     PRIMARY KEY,
      path           TEXT     NOT NULL,
      name           TEXT     NOT NULL,
      was_encrypted  INTEGER  NOT NULL,
      new_sd_id      TEXT     NOT NULL,
      recorded_at    INTEGER  NOT NULL
    );
  `,

  /**
   * Local (non-synced) notification rules (v56; broken added v57).
   * Per-profile settings — never written to the project CRDT, since different
   * viewers of the same Storage Directory may want different rules. Each rule
   * names a project plus an independent, optional from/to TransitionFilter
   * (stored as JSON; see packages/shared/src/utils/kanban-filter.ts).
   * notify_on_catchup (default off) is a per-rule opt-in to also fire on bulk
   * catch-up/replay origins, not just live sync/CLI changes.
   * broken (default off) is set when a rule's from/to filter references a
   * state/type id that no longer exists in the project's board config.
   * See ADR/storage/Storage_Implementation_Tenets.md (App-Local Profile Configuration).
   */
  notificationRules: `
    CREATE TABLE IF NOT EXISTS notification_rules (
      id                 TEXT     PRIMARY KEY,
      project_id         TEXT     NOT NULL,
      name               TEXT     NOT NULL,
      from_filter_json    TEXT,
      to_filter_json      TEXT,
      notify_on_catchup   INTEGER  NOT NULL DEFAULT 0,
      enabled            INTEGER  NOT NULL DEFAULT 1,
      broken             INTEGER  NOT NULL DEFAULT 0,
      created_at         INTEGER  NOT NULL,
      updated_at         INTEGER  NOT NULL
    );
  `,

  /**
   * Chat channel sync state (v58): cached CRDT doc state + vector clock for
   * fast loading, mirroring reference_sync_state. vector_clock stores the
   * rich per-instance { sequence, offset, file } shape (see VectorClock in
   * storage-types.ts) - project it down with toSimpleVectorClock() before
   * comparing it against the simple delivery-gating VectorClock.
   * @see gh#131
   */
  chatChannelSyncState: `
    CREATE TABLE IF NOT EXISTS chat_channel_sync_state (
      channel_id      TEXT     NOT NULL,
      sd_id           TEXT     NOT NULL,
      vector_clock    TEXT     NOT NULL,
      document_state  BLOB     NOT NULL,
      updated_at      INTEGER  NOT NULL,
      PRIMARY KEY (channel_id, sd_id)
    );

    CREATE INDEX IF NOT EXISTS idx_chat_channel_sync_state_sd_id ON chat_channel_sync_state(sd_id);
    CREATE INDEX IF NOT EXISTS idx_chat_channel_sync_state_updated_at ON chat_channel_sync_state(updated_at);
  `,

  /**
   * Chat channel cache (v58): mirrors ChannelMetadata from ChannelDoc.
   * purged mirrors projects.purged - set on hard delete, alongside deleted.
   * @see gh#131
   */
  chatChannels: `
    CREATE TABLE IF NOT EXISTS chat_channels (
      id                  TEXT     PRIMARY KEY,
      sd_id               TEXT     NOT NULL,
      name                TEXT     NOT NULL,
      participants_json   TEXT     NOT NULL DEFAULT '[]',
      pinned_link_id      TEXT,
      deleted             INTEGER  NOT NULL DEFAULT 0,
      purged              INTEGER  NOT NULL DEFAULT 0,
      created             INTEGER  NOT NULL,
      modified            INTEGER  NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_chat_channels_sd_id ON chat_channels(sd_id);
    CREATE INDEX IF NOT EXISTS idx_chat_channels_deleted ON chat_channels(deleted);
  `,

  /**
   * Chat messages cache (v58): mirrors ChannelMessage from ChannelDoc.
   * @see gh#131
   */
  chatMessages: `
    CREATE TABLE IF NOT EXISTS chat_messages (
      id            TEXT     PRIMARY KEY,
      channel_id    TEXT     NOT NULL,
      author_id     TEXT     NOT NULL,
      author_name   TEXT     NOT NULL,
      author_handle TEXT     NOT NULL,
      content       TEXT     NOT NULL,
      content_json  TEXT,
      created       INTEGER  NOT NULL,
      modified      INTEGER  NOT NULL,
      edited_at     INTEGER,
      deleted       INTEGER  NOT NULL DEFAULT 0,
      deleted_at    INTEGER,
      FOREIGN KEY (channel_id) REFERENCES chat_channels(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_chat_messages_channel_id ON chat_messages(channel_id);
    CREATE INDEX IF NOT EXISTS idx_chat_messages_channel_created_id ON chat_messages(channel_id, created, id);
  `,

  /**
   * Chat message replies cache (v58): mirrors ChannelReply from ChannelDoc.
   * @see gh#131
   */
  chatMessageReplies: `
    CREATE TABLE IF NOT EXISTS chat_message_replies (
      id            TEXT     PRIMARY KEY,
      message_id    TEXT     NOT NULL,
      author_id     TEXT     NOT NULL,
      author_name   TEXT     NOT NULL,
      author_handle TEXT     NOT NULL,
      content       TEXT     NOT NULL,
      content_json  TEXT,
      created       INTEGER  NOT NULL,
      modified      INTEGER  NOT NULL,
      FOREIGN KEY (message_id) REFERENCES chat_messages(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_chat_message_replies_message_id ON chat_message_replies(message_id);
  `,

  /**
   * Chat message reactions cache (v58): mirrors ChannelReaction from ChannelDoc.
   * target_type is 'message' or 'reply', so no single FK applies.
   * @see gh#131
   */
  chatMessageReactions: `
    CREATE TABLE IF NOT EXISTS chat_message_reactions (
      id            TEXT     PRIMARY KEY,
      target_type   TEXT     NOT NULL CHECK(target_type IN ('message', 'reply')),
      target_id     TEXT     NOT NULL,
      emoji         TEXT     NOT NULL,
      author_id     TEXT     NOT NULL,
      author_name   TEXT     NOT NULL,
      created       INTEGER  NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_chat_message_reactions_target ON chat_message_reactions(target_type, target_id);
  `,

  /**
   * Local-only cache (v60) of messages whose embedded links have been
   * confirmed delivered: once a message's gating evaluation finds every
   * embedded link caught up, its id is recorded here so it's never
   * re-evaluated. Deliberately not synced (no sd_id/vector_clock) - it is a
   * local observation about this instance's own catch-up state.
   * @see gh#131
   */
  chatMessageDeliveryCache: `
    CREATE TABLE IF NOT EXISTS chat_message_delivery_cache (
      message_id    TEXT     PRIMARY KEY,
      delivered_at  INTEGER  NOT NULL,
      FOREIGN KEY (message_id) REFERENCES chat_messages(id) ON DELETE CASCADE
    );
  `,

  /**
   * Local-only read-state cache (v61) of the last message each channel has
   * been read up to, from this device. Deliberately not synced (no sd_id/
   * vector_clock) - unread tracking was explicitly scoped to be per-device,
   * not a profile-wide/cross-device concept (gh#131 unread indicators).
   * last_read_created defaults to 0 so a channel with no row is "fully
   * unread" (every message's created timestamp is > 0).
   * @see gh#131
   */
  chatChannelReadState: `
    CREATE TABLE IF NOT EXISTS chat_channel_read_state (
      channel_id            TEXT     PRIMARY KEY,
      last_read_created     INTEGER  NOT NULL DEFAULT 0,
      last_read_message_id  TEXT,
      FOREIGN KEY (channel_id) REFERENCES chat_channels(id) ON DELETE CASCADE
    );
  `,

  /**
   * Local-only read-state cache (v63) of the last reply each thread (a
   * message with replies) has been read up to, from this device. Mirrors
   * chatChannelReadState exactly, keyed by the thread's root message id
   * instead of a channel id. Deliberately not synced (no sd_id/
   * vector_clock) - unread tracking is per-device, not profile-wide
   * (gh#131 Threads nav item).
   * @see gh#131
   */
  chatThreadReadState: `
    CREATE TABLE IF NOT EXISTS chat_thread_read_state (
      message_id          TEXT     PRIMARY KEY,
      last_read_created   INTEGER  NOT NULL DEFAULT 0,
      last_read_reply_id  TEXT,
      FOREIGN KEY (message_id) REFERENCES chat_messages(id) ON DELETE CASCADE
    );
  `,
};
