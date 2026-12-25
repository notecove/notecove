import { copySdDir, writeSdTextFile } from '../storage/sd-copy';
import { PlaintextMoveNotConfirmedError } from '../storage/cross-sd-move-guard';
import Fastify, { FastifyInstance, FastifyReply } from 'fastify';
import { CLI_MUTATING_ENDPOINTS } from './cli-endpoint-registry.js';
import type { NotecoveEvent } from '../events/event-types.js';
import * as Y from 'yjs';
import fs from 'fs';
import fsPromises from 'fs/promises';
import path from 'path';
import os from 'os';
// Type-only: a real top-level `import ... from 'electron'` would be a static require in the
// compiled CJS output, evaluated eagerly when this module loads. The packaged headless daemon
// build has no node_modules/electron (it's a devDependency, absent from that build's files
// allowlist), so that eager require crashes with MODULE_NOT_FOUND before any isHeadlessDaemon()
// guard below ever runs. `app` is instead required lazily, only at the two call sites that
// already skip under isHeadlessDaemon()/isHeadlessTestRun().
import type { BrowserWindow } from 'electron';
import { FileAttachmentStorage } from '../services/file-attachment-storage.js';
import { FILE_SIZE_DEFAULTS } from '../config/manager.js';
import { setActiveCliServerMaxMB } from './cli-server-state.js';
import {
  getCLIAuthorization,
  touchCLIAuthorizationLastUsed,
  type CLIAuthorization,
  type CLIAccessScope,
} from '../cli-auth/cli-auth-store.js';
import {
  handleCLIAuthRequest,
  handleHeadlessCLIAuthRequest,
} from '../cli-auth/cli-auth-handler.js';
import { resolveAccessScope, ResolvedAccessScope } from '../cli-auth/cli-scope-resolver.js';
import { validateAndResolveScope } from '../cli-auth/cli-scope-validation.js';
import type { HandlerContext } from '../ipc/handlers/types';
import {
  withTaskCrdt,
  initializeTaskCrdt,
  collectCrdtLinkItems,
  rewriteTaskLinksInCrdts,
} from '../ipc/handlers/task-handlers.js';
import { permanentlyDeleteChannel } from '../ipc/handlers/chat-channel-handlers.js';
import { CrdtMigrationService } from '../services/crdt-migration-service.js';
import { rewriteTaskReferencesForMove } from '../utils/task-reference-rewriter.js';
import { rewriteWikilinksForMove } from '../utils/note-move-helpers.js';
import { notifyTaskCommentCountChanged } from '../utils/task-comment-count-notify.js';
import type { SqliteDatabase } from '../database';
import type { TaskFilter, TaskCache } from '../database/task-repository';
import type { ProjectCache } from '../database/project-repository';
import { scanAndLinkTicketSlugsForCli } from './ticket-autolink-cli.js';
import { toProjectResponse } from './project-response';
import { toHistorySession, toHistoryTag } from './history-response';
import { toSmartFolderResponse } from './smart-folder-response';
import { threadToCache, replyToCache } from '../database/comment-cache-mapping';
import type { UpdateTaskInput, TaskPriority, FolderCache } from '@notecove/shared';
import type { CommentThreadCache, CommentReplyCache } from '@notecove/shared';
import type { FilterConfig, SortConfig } from '@notecove/shared';
import type { SmartFolder } from '@notecove/shared';
import {
  buildSmartFolderQuery,
  AppStateKey,
  validateFilterConfig,
  validateSmartFolderName,
  isValidSmartFolderIcon,
  DEFAULT_FILTER_CONFIG,
  DEFAULT_SORT_CONFIG,
  DEFAULT_TASK_FIELD_VISIBILITY,
  formatTaskSlug,
  MIN_UNIQUE_PREFIX_LENGTH,
} from '@notecove/shared';
import type { SmartFolderCache } from '../database/smart-folder-repository.js';
import { resolveNoteListFields, projectNoteFields } from './note-list-fields.js';
import {
  resolveStateByNameOrId as resolveStateByNameOrIdOrThrow,
  normalizeName,
} from './state-resolution.js';
import type { SimilarNoteResult } from '../services/semantic-search';
import {
  extractTextFromFragment,
  xmlFragmentToJson,
  prosemirrorToMarkdown,
  extractAttachmentsFromProsemirror,
  markdownToProsemirror,
  prosemirrorJsonToYXmlFragment,
  appendProsemirrorJsonToYXmlFragment,
  resolveImportImages,
  liftImagesToBlockLevel,
  DiffApplyError,
  applySurgicalDiff,
  applySurgicalContentUpdate,
  generateBase32Id,
  extractTitleFromFragment,
  extractHeadingsFromFragment,
  SyncDirectoryStructure,
  type ProseMirrorNode,
  validateSlugPrefix,
} from '@notecove/shared';
import { FolderTreeDoc } from '@shared/crdt';
import {
  applyBoardOperation,
  isBoardOperation,
  BoardNotFoundError,
  type BoardOperationResult,
} from './board-operations';
import { BoardValidationError } from './board-validation';
import {
  applySettingsOperation,
  isSettingsOperation,
  type SettingsOperationResult,
} from './project-settings-operations';
import { commentContentJsonFromInput, commentPlainText } from '@notecove/shared/comments';
import {
  chatMessageContentJsonFromInput,
  chatMessageMarkdown,
  chatMessagePlainText,
  scanEmbeddedLinks,
  type EmbeddedLink,
  type ScannedLink,
} from '@notecove/shared/chat';
import type { ChatChannelCache } from '@notecove/shared';
import {
  toSimpleVectorClock,
  evaluateMessageDeliveryStatus,
  type VectorClock,
} from '@notecove/shared';
import {
  projectCommentThread,
  resolveCommentFields,
  withMarkdownContent,
} from './comment-response';
import { RevisionTagsDoc, type RevisionTag, NoteDoc, ChannelDoc } from '@shared/crdt';
import {
  TimelineBuilder,
  computeTextDiff,
  type ActivitySession,
  type DiffResult,
  type DiffHunk,
  type HistoryUpdate,
} from '@notecove/shared/history';
import { diffChars } from 'diff';
import { getSdFileSystem } from '../storage/sd-file-system.js';
import {
  getShardedPath,
  LogWriter,
  getMimeTypeFromExtension,
  isBlockedExtension,
} from '@notecove/shared';
import { syncNoteIndexes } from '../sync-note-indexes.js';
import { convertToDocx } from '../services/docx-export.js';
import { Packer } from 'docx';
import {
  getSmartFolderMembership,
  emitSmartFolderMembershipDelta,
} from '../events/smart-folder-membership.js';
import {
  resolveAnchorToCharOffset,
  charOffsetToLineInfo,
  lineColToCharOffset,
  charOffsetToRelativeAnchor,
  buildCommentBlock,
  type ResolvedThread,
} from './comment-position.js';
import { EventLogRepository, type EventLogFilter } from '../database/event-log-repository.js';
import { TrustedPeersRepository } from '../database/trusted-peers-repository.js';
import { TimelineBuilder as MomentumTimelineBuilder } from '../temporal/timeline-builder.js';
import { WingDetector } from '../temporal/wing-detector.js';
import { liveDocMissesDiskState } from './live-doc-freshness.js';
import { isHeadlessDaemon, isHeadlessTestRun } from '../headless';
import { withVectorClock } from '../events/emit-local-event.js';
import { dispatchTaskNotifications } from '../services/notification-dispatch.js';

// Extend FastifyRequest to include cliAuth and resolved scope
declare module 'fastify' {
  interface FastifyRequest {
    cliAuth?: CLIAuthorization;
    resolvedScope?: ResolvedAccessScope;
    /**
     * Set on every request handled by this server (see the auth preHandler hook below).
     * Distinguishes a CLI/MCP HTTP mutation from a renderer IPC one — route handlers
     * thread this into `withTaskCrdt` for Phase 4's notification rule evaluation.
     */
    cliOriginated?: boolean;
  }
}

interface CLIServerOptions {
  socketPath: string;
  /**
   * Maximum attachment file size (MB) the server should accept, used to size the
   * Fastify request body limit. Defaults to {@link FILE_SIZE_DEFAULTS.maxMB}.
   * Fixed at server creation; raising the configured limit at runtime requires a
   * restart for the larger size to be accepted (the handler still enforces the
   * live configured limit on every request).
   */
  maxFileSizeMB?: number;
}

/**
 * Compute the Fastify `bodyLimit` (in bytes) for a given maximum attachment size
 * in MB. Attachments are sent base64-encoded inside a JSON body, which inflates
 * the payload ~1.33x; we apply a 1.4x factor plus a 1 MiB margin for the JSON
 * envelope so that any file at or below `maxMB` always reaches the handler (which
 * emits the friendly FILE_TOO_LARGE error for slightly-over files). Fastify
 * buffers the whole body in memory; at the default 500 MB max this is ~700 MB,
 * which is acceptable for a localhost single-user CLI socket.
 */
export function computeBodyLimitBytes(maxMB: number): number {
  return Math.ceil(maxMB * 1024 * 1024 * 1.4) + 1024 * 1024;
}

// Context is set after server creation when IPCHandlers is initialized
let handlerContext: HandlerContext | null = null;

/**
 * Reject an attachment upload with HTTP 413 if the decoded file exceeds the
 * live configured max attachment size (settings panel "Maximum file size").
 * Returns true if the request was rejected — the caller must then return.
 */
async function rejectIfOverMaxFileSize(fileData: Buffer, reply: FastifyReply): Promise<boolean> {
  if (!handlerContext) return false;
  const { maxMB } = await handlerContext.configManager.getFileSizeSettings();
  const sizeMB = fileData.length / (1024 * 1024);
  if (sizeMB > maxMB) {
    reply.code(413).send({
      error: `FILE_TOO_LARGE: File exceeds the ${maxMB} MB limit (${sizeMB.toFixed(1)} MB)`,
    });
    return true;
  }
  return false;
}

// Callback to get the target main window for file-open operations.
// Set by index.ts after server creation.
let openFileTargetFn: (() => BrowserWindow | null) | null = null;

export function setCLIServerOpenFileTarget(fn: () => BrowserWindow | null): void {
  openFileTargetFn = fn;
}

// Pre-shared token the headless daemon trusts in place of a dialog round-trip (see
// ensureHeadlessAuthToken / handleHeadlessCLIAuthRequest). Set by daemon-main.ts after
// bootstrap; never set (stays null) when running as the desktop app.
let headlessAuthToken: string | null = null;

export function setCLIServerHeadlessAuthToken(token: string | null): void {
  headlessAuthToken = token;
}

// ---------------------------------------------------------------------------
// Attachment helpers
// ---------------------------------------------------------------------------

/**
 * Validate that all attachment IDs referenced in a ProseMirror document exist
 * in the database. Returns a list of missing attachment IDs.
 *
 * Checks:
 * - importImage nodes: src value (bare attachment ID)
 * - notecoveImage nodes: imageId stripped of "notes_<id>_" or "tasks_<id>_" prefix
 * - notecovePdf, notecoveVideo, notecoveFile nodes: attachmentId attribute
 */
async function validateContentAttachments(
  doc: ProseMirrorNode,
  db: SqliteDatabase
): Promise<string[]> {
  const idsToCheck = new Set<string>();

  function collectIds(node: ProseMirrorNode): void {
    switch (node.type) {
      case 'importImage': {
        const src = (node.attrs?.['src'] as string) ?? '';
        if (src) idsToCheck.add(src);
        break;
      }
      case 'notecoveImage': {
        const imageId = (node.attrs?.['imageId'] as string) ?? '';
        if (imageId) {
          // Format: "notes_<noteId>_<attachmentId>" or "tasks_<taskId>_<attachmentId>"
          const parts = imageId.split('_');
          if (parts.length >= 3 && (parts[0] === 'notes' || parts[0] === 'tasks')) {
            idsToCheck.add(parts.slice(2).join('_'));
          }
        }
        break;
      }
      case 'notecovePdf':
      case 'notecoveVideo':
      case 'notecoveFile': {
        const attachmentId = (node.attrs?.['attachmentId'] as string) ?? '';
        if (attachmentId) idsToCheck.add(attachmentId);
        break;
      }
    }
    if (node.content) {
      for (const child of node.content) collectIds(child);
    }
  }
  collectIds(doc);

  if (idsToCheck.size === 0) return [];

  const missing: string[] = [];
  for (const id of idsToCheck) {
    const attachment = await db.getAttachment(id);
    if (!attachment) missing.push(id);
  }
  return missing;
}

interface AttachmentListItem {
  type: string;
  attachmentId: string;
  filename?: string;
  mimeType?: string;
  alt?: string;
  caption?: string;
  anchored: boolean;
  markdownRef: string;
}

/**
 * Build a markdown reference for an attachment.
 * Images → `![label](attachmentId)`, everything else → `[label](attachmentId)`.
 */
function buildAttachmentMarkdownRef(
  filename: string,
  mimeType: string,
  attachmentId: string
): string {
  return mimeType.startsWith('image/')
    ? `![${filename}](${attachmentId})`
    : `[${filename}](${attachmentId})`;
}

/**
 * Scan the filesystem attachments directory for a note/task and return a list of
 * attachment IDs found on disk.  Returns an empty array if the directory doesn't exist.
 *
 * Files ending in `.meta.json` are metadata sidecars and are excluded.
 * Each returned entry includes the parsed ID and the sidecar metadata (if available).
 */
export async function scanDiskAttachments(
  sdPath: string,
  itemType: 'note' | 'task',
  itemId: string
): Promise<{ attachmentId: string; filename: string; mimeType: string }[]> {
  const baseDir = itemType === 'note' ? 'notes' : 'tasks';
  const shardedPath = getShardedPath(baseDir, itemId).replace(/\/$/, '');
  const attachmentsDir = path.join(sdPath, shardedPath, 'attachments');

  let entries: string[];
  try {
    entries = await fsPromises.readdir(attachmentsDir);
  } catch {
    return [];
  }

  const results: { attachmentId: string; filename: string; mimeType: string }[] = [];
  for (const entry of entries) {
    if (entry.endsWith('.meta.json')) continue;
    const dotIndex = entry.indexOf('.');
    if (dotIndex === -1) continue;
    const attachmentId = entry.substring(0, dotIndex);
    if (!attachmentId) continue;

    // Try to read the sidecar metadata
    const metaPath = path.join(attachmentsDir, `${attachmentId}.meta.json`);
    let filename = entry;
    let mimeType = 'application/octet-stream';
    try {
      const metaRaw = new TextDecoder().decode(await getSdFileSystem().readFile(metaPath));
      const meta = JSON.parse(metaRaw) as { filename?: string; mimeType?: string };
      if (meta.filename) filename = meta.filename;
      if (meta.mimeType) mimeType = meta.mimeType;
    } catch {
      // No sidecar — derive mimeType from extension
      const ext = path.extname(entry).toLowerCase().slice(1);
      const extMime: Record<string, string> = {
        png: 'image/png',
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        gif: 'image/gif',
        webp: 'image/webp',
        heic: 'image/heic',
        pdf: 'application/pdf',
        mp4: 'video/mp4',
        mov: 'video/quicktime',
        webm: 'video/webm',
      };
      mimeType = extMime[ext] ?? 'application/octet-stream';
    }
    results.push({ attachmentId, filename, mimeType });
  }
  return results;
}

/**
 * Resolve importImage nodes in a ProseMirror document whose `src` is a bare
 * attachment ID (26-char base32) into proper notecoveImage nodes.
 *
 * After markdownToProsemirror(), image nodes created from `![alt](attachmentId)`
 * are stored as `importImage { src: attachmentId }`. This function looks up each
 * src in the DB; if found, converts it to a `notecoveImage` node with the correct
 * `imageId` ("notes_{itemId}_{attachmentId}" or "tasks_{itemId}_{attachmentId}") and `sdId`.
 *
 * Unknown srcs (not in DB) are left as-is.
 */
async function resolveAttachmentImages(
  doc: ProseMirrorNode,
  itemType: 'note' | 'task',
  itemId: string,
  db: SqliteDatabase
): Promise<void> {
  // Collect all importImage src values
  const srcs = new Set<string>();
  function collectSrcs(node: ProseMirrorNode): void {
    if (node.type === 'importImage') {
      const src = (node.attrs?.['src'] as string) ?? '';
      if (src) srcs.add(src);
    }
    if (node.content) {
      for (const child of node.content) collectSrcs(child);
    }
  }
  collectSrcs(doc);

  if (srcs.size === 0) return;

  // Look up each src in DB
  const imageMap = new Map<string, { imageId: string; sdId: string }>();
  for (const src of srcs) {
    const attachment = await db.getAttachment(src);
    if (attachment) {
      const prefix = itemType === 'note' ? 'notes' : 'tasks';
      imageMap.set(src, {
        imageId: `${prefix}_${itemId}_${src}`,
        sdId: attachment.sdId,
      });
    }
  }

  if (imageMap.size === 0) return;

  resolveImportImages(doc, imageMap);
  liftImagesToBlockLevel(doc);
}

// ---------------------------------------------------------------------------
// History helpers (shared between note and task history routes)
// ---------------------------------------------------------------------------

/**
 * Get the logs directory for a note or task using the sharded storage layout.
 */
function getItemLogsDir(sdPath: string, itemId: string, isTask: boolean): string {
  const baseDir = isTask ? 'tasks' : 'notes';
  const shardedPath = getShardedPath(baseDir, itemId);
  return path.join(sdPath, shardedPath.replace(/\/$/, ''), 'logs');
}

/**
 * Get the logs directory for a chat channel using the sharded storage layout.
 * Mirrors getItemLogsDir, but channels are a third, separately-sharded item
 * type (baseDir 'channels' — see crdt-manager.ts's getShardedPath('channels', ...)
 * call for live channel logs), not a note/task, so this is a distinct helper
 * rather than widening getItemLogsDir/resolveHistoryItem's note/task union.
 */
function getChannelHistoryLogsDir(sdPath: string, channelId: string): string {
  const shardedPath = getShardedPath('channels', channelId);
  return path.join(sdPath, shardedPath.replace(/\/$/, ''), 'logs');
}

/**
 * Parse a timestamp value that may be either a numeric ms-since-epoch string
 * or an ISO 8601 date string. Returns the ms timestamp, or null if unparseable.
 */
function parseTimestampParam(val: string): number | null {
  if (/^\d+$/.test(val)) {
    const n = parseInt(val, 10);
    return isNaN(n) ? null : n;
  }
  const ts = new Date(val).getTime();
  return isNaN(ts) ? null : ts;
}

/**
 * Load a note or task from the database. Checks tasks first (tasks are also
 * stored in the notes table as CRDT bodies, so we must not misidentify them).
 * Returns { sdId, isTask } or null if not found.
 */
async function resolveHistoryItem(
  database: HandlerContext['database'],
  id: string
): Promise<{ sdId: string; isTask: boolean } | null> {
  const task = await (database as SqliteDatabase).getTaskRepository().getTask(id);
  if (task) return { sdId: task.sdId, isTask: true };
  const note = await (database as SqliteDatabase).getNoteRepository().getNote(id);
  if (note) return { sdId: note.sdId, isTask: false };
  return null;
}

async function getPendingHistoryUpdates(
  database: HandlerContext['database'],
  itemId: string,
  isTask: boolean
): Promise<HistoryUpdate[]> {
  const repo = (database as SqliteDatabase).getPeerPendingUpdatesRepository();
  const itemType = isTask ? ('task' as const) : ('note' as const);
  const rows = await repo.getByItem(itemId, itemType);
  return rows.map((row) => ({
    instanceId: row.senderInstanceId,
    timestamp: row.receivedAt,
    sequence: row.senderSequence,
    data: row.updateData,
  }));
}

async function getPendingChannelHistoryUpdates(
  database: HandlerContext['database'],
  channelId: string
): Promise<HistoryUpdate[]> {
  const repo = (database as SqliteDatabase).getPeerPendingUpdatesRepository();
  const rows = await repo.getByItem(channelId, 'chat_channel');
  return rows.map((row) => ({
    instanceId: row.senderInstanceId,
    timestamp: row.receivedAt,
    sequence: row.senderSequence,
    data: row.updateData,
  }));
}

/**
 * Resolve each scanned link's current vector clock at send time, for chat
 * delivery gating (gh#131 Phase 3). Notes/tasks resolve via the live CRDT doc
 * (load -> getVectorClock -> unload, same idiom used for revision tags); a
 * link whose target no longer exists is silently skipped (nothing to stamp).
 *
 * Folders have no per-item CRDT doc (one folder tree per SD) and no live-doc
 * vector-clock accessor on CrdtManager, so folder links are stamped from the
 * same cached folder_sync_state row that receiver-side gating reads -
 * consistent stamping/gating sources, and acceptable staleness for a
 * best-effort delivery indicator on infrequently-restructured folder trees.
 */
async function resolveEmbeddedLinks(
  database: HandlerContext['database'],
  crdtManager: HandlerContext['crdtManager'],
  channelSdId: string,
  scannedLinks: ScannedLink[]
): Promise<EmbeddedLink[]> {
  const db = database as SqliteDatabase;
  const result: EmbeddedLink[] = [];

  for (const link of scannedLinks) {
    if (link.itemType === 'folder') {
      const state = await db.getFolderSyncState(channelSdId);
      if (!state) continue;
      result.push({
        itemType: 'folder',
        itemId: link.itemId,
        vectorClock: toSimpleVectorClock(JSON.parse(state.vectorClock)),
      });
      continue;
    }

    const resolved = await resolveHistoryItem(database, link.itemId);
    if (!resolved) continue;

    await crdtManager.loadNote(link.itemId, resolved.sdId, resolved.isTask);
    try {
      const richVc = crdtManager.getVectorClock(link.itemId);
      if (richVc) {
        result.push({
          itemType: resolved.isTask ? 'task' : 'note',
          itemId: link.itemId,
          vectorClock: toSimpleVectorClock(richVc),
        });
      }
    } finally {
      await crdtManager.unloadNote(link.itemId);
    }
  }

  return result;
}

/** The receiver's current cached vector clock for one embedded link's item, read from the appropriate per-item sync-state table (never a live doc load - see resolveMessageDelivered). */
async function getCachedVectorClockForItem(
  database: HandlerContext['database'],
  channelSdId: string,
  link: Pick<EmbeddedLink, 'itemType' | 'itemId'>
): Promise<VectorClock | undefined> {
  const db = database as SqliteDatabase;

  if (link.itemType === 'folder') {
    const state = await db.getFolderSyncState(channelSdId);
    return state ? toSimpleVectorClock(JSON.parse(state.vectorClock)) : undefined;
  }
  if (link.itemType === 'task') {
    const state = await db.getTaskSyncStateRepository().getTaskSyncState(link.itemId, channelSdId);
    return state ? toSimpleVectorClock(JSON.parse(state.vectorClock)) : undefined;
  }
  const state = await db.getNoteSyncState(link.itemId, channelSdId);
  return state ? toSimpleVectorClock(JSON.parse(state.vectorClock)) : undefined;
}

/**
 * Whether a chat message's embedded links have all been delivered (gh#131
 * Phase 3): cheap by design, reading only cached per-item vector clocks from
 * SQL sync-state tables, never a live CRDT doc load. Once delivered, the
 * result is cached locally (not synced) and never re-evaluated.
 */
async function resolveMessageDelivered(
  database: HandlerContext['database'],
  channelSdId: string,
  messageId: string,
  embeddedLinks: EmbeddedLink[]
): Promise<boolean> {
  if (embeddedLinks.length === 0) return true;

  const db = database as SqliteDatabase;
  const deliveryCache = db.getChatMessageDeliveryCacheRepository();
  if (await deliveryCache.isDelivered(messageId)) return true;

  const receiverVectorClocks: Record<string, VectorClock> = {};
  for (const link of embeddedLinks) {
    const vc = await getCachedVectorClockForItem(database, channelSdId, link);
    if (vc) receiverVectorClocks[`${link.itemType}:${link.itemId}`] = vc;
  }

  const status = evaluateMessageDeliveryStatus(embeddedLinks, receiverVectorClocks);
  if (status.status === 'delivered') {
    await deliveryCache.markDelivered(messageId, Date.now());
    return true;
  }
  return false;
}

/** Deep-clone a Y.XmlText or Y.XmlElement node for insertion into a different doc. */
function cloneXmlNode(node: Y.XmlText | Y.XmlElement): Y.XmlText | Y.XmlElement {
  if (node instanceof Y.XmlText) {
    const newText = new Y.XmlText();
    const delta = node.toDelta() as { insert: string; attributes?: Record<string, unknown> }[];
    if (delta.length > 0) newText.applyDelta(delta);
    return newText;
  } else {
    const newElem = new Y.XmlElement(node.nodeName);
    const attrs = node.getAttributes() as Record<string, string>;
    for (const [key, val] of Object.entries(attrs)) newElem.setAttribute(key, val);
    const children = collectClonedChildren(node);
    if (children.length > 0) newElem.insert(0, children);
    return newElem;
  }
}

function collectClonedChildren(node: Y.XmlFragment | Y.XmlElement): (Y.XmlText | Y.XmlElement)[] {
  const children: (Y.XmlText | Y.XmlElement)[] = [];
  node.forEach((child) => {
    if (child instanceof Y.XmlText || child instanceof Y.XmlElement) {
      children.push(cloneXmlNode(child));
    }
  });
  return children;
}

/**
 * Reconstruct a Y.Doc from log files up to (inclusive) the given timestamp.
 */
async function buildHistoricalDoc(
  logsDir: string,
  timestamp: number,
  pendingUpdates?: HistoryUpdate[]
): Promise<Y.Doc> {
  const fsAdapter = getSdFileSystem();
  const timelineBuilder = new TimelineBuilder(fsAdapter);
  const sessions = await timelineBuilder.buildTimeline(logsDir, pendingUpdates);
  const doc = new Y.Doc();
  for (const session of sessions) {
    for (const update of session.updates) {
      if (update.timestamp <= timestamp) {
        Y.applyUpdate(doc, update.data);
      }
    }
  }
  return doc;
}

/**
 * Render a channel's reconstructed historical doc to a deterministic
 * transcript string for diffing, via the given per-message/reply renderer.
 * Not reusable with computeTextDiff (note-shaped: a ProseMirror XmlFragment)
 * — a channel doc is a `messages` Y.Map, so this is a hand-written channel
 * analogue, using the same ChannelDoc API the live channel code uses, with
 * sorting borrowed from buildChannelTranscript's (SQLite-cache-based, export-
 * only) convention so the same channel always diffs byte-identically.
 */
function channelDocToTranscript(
  doc: Y.Doc,
  channelId: string,
  render: (entry: { content: string; contentJson?: string | null }) => string
): string {
  const channelDoc = new ChannelDoc(channelId, doc);
  const messages = channelDoc
    .getMessages()
    .sort((a, b) => a.created - b.created || a.id.localeCompare(b.id));
  const lines: string[] = [];
  for (const m of messages) {
    lines.push(`${m.authorName} (${new Date(m.created).toISOString()}):`);
    lines.push(m.deleted ? '[deleted]' : render(m));
    for (const r of channelDoc.getReplies(m.id)) {
      lines.push(`  > ${r.authorName} (${new Date(r.created).toISOString()}): ${render(r)}`);
    }
    const reactions = channelDoc.getReactions(m.id);
    if (reactions.length > 0) {
      lines.push(`  (${reactions.map((reaction) => reaction.emoji).join(' ')})`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

/**
 * Compute a character-level diff between two historical states of a chat
 * channel. See channelDocToTranscript for why this can't reuse computeTextDiff.
 */
function computeChannelHistoryDiff(docA: Y.Doc, docB: Y.Doc, channelId: string): DiffResult {
  const textA = channelDocToTranscript(docA, channelId, chatMessagePlainText);
  const textB = channelDocToTranscript(docB, channelId, chatMessagePlainText);
  const markdownA = channelDocToTranscript(docA, channelId, chatMessageMarkdown);
  const markdownB = channelDocToTranscript(docB, channelId, chatMessageMarkdown);

  const changes = diffChars(textA, textB);
  const hunks: DiffHunk[] = [];
  for (const change of changes) {
    if (change.added) {
      hunks.push({ type: 'insert', text: change.value });
    } else if (change.removed) {
      hunks.push({ type: 'delete', text: change.value });
    }
  }

  return { textA, textB, markdownA, markdownB, hunks };
}

/**
 * True when the live doc is missing updates that are already in the item's log
 * files. Read-modify-write handlers must refuse to run against such a doc.
 * If the logs cannot be read or compared, we cannot prove freshness — fail
 * closed (report stale) rather than risk the silent-overwrite class of bug
 * issue #12 exists to prevent (gh#92). The caller (resolveLiveDocForEdit) then
 * attempts a reload-and-merge and only refuses the edit outright if that also
 * fails, so a transient read error here costs a retry, not silent data loss.
 */
async function isLiveDocStale(
  itemId: string,
  sdId: string,
  itemKind: 'note' | 'task' | 'channel',
  liveDoc: Y.Doc
): Promise<boolean> {
  if (!handlerContext) return true;
  try {
    const diskDoc = await handlerContext.storageManager.readDiskState(sdId, itemId, itemKind);
    try {
      return liveDocMissesDiskState(liveDoc, diskDoc);
    } finally {
      diskDoc.destroy();
    }
  } catch (err) {
    console.warn(`[CLI Server] Could not check ${itemId} for staleness against disk:`, err);
    return true;
  }
}

/**
 * Known-transient fs/sync error signatures (mirrors CrdtManager.loadNoteWithRetry's
 * classification) — distinguishes "disk was mid-write, try again later" from an
 * error that more likely indicates genuine log corruption, so the console log for
 * reloadNote() failures in resolveLiveDocForEdit points the operator the right way.
 */
function isTransientReloadError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return (
    message.includes('Truncated record') ||
    message.includes('Truncated header') ||
    message.includes('incomplete') ||
    message.includes('still being written') ||
    message.includes('ENOENT')
  );
}

/** The 409 body/status used when a live doc is behind the log files on disk and the merge itself failed. */
function staleDocRefusal(kind: 'note' | 'task' | 'channel', itemId: string): ResolveLiveDocResult {
  return {
    ok: false,
    status: 409,
    body: {
      error: `Refusing to edit: the in-memory copy of this ${kind} is missing changes that are already on disk, and merging the current disk state into it failed, so this edit could overwrite current content with stale content. Nothing was changed.`,
      context: `${kind} ${itemId}; retry shortly (sync may still be catching up); if it persists, restart Notecove to reload it from disk`,
    },
  };
}

/**
 * Result of resolveLiveDocForEdit(): either the doc to proceed editing with,
 * or the status/body the caller should reply with instead (gh#92). A
 * discriminated return, rather than an `undefined` sentinel plus a reply
 * side effect buried inside resolveLiveDocForEdit, so a caller can't
 * mistakenly proceed past a refusal or double-reply.
 */
type ResolveLiveDocResult =
  | { ok: true; doc: Y.Doc }
  | { ok: false; status: number; body: { error: string; context: string } };

/**
 * Resolves the live doc to use for a read-modify-write edit (gh#92). If the
 * doc is stale (missing updates already on disk), merges fresh disk state
 * into it via CrdtManager.reloadNote() — reusing the same CRDT-merge
 * machinery reloadNote uses for cross-instance sync (Y.applyUpdate is
 * commutative/idempotent, so this is lossless regardless of which side was
 * ahead) — and returns the post-merge doc instead of refusing the edit.
 * Only falls back to the 409 refusal if the merge itself fails or the doc
 * can't be re-fetched afterward, since proceeding against a doc we couldn't
 * prove fresh risks the exact silent-overwrite issue #12 exists to prevent.
 */
async function resolveLiveDocForEdit(
  itemId: string,
  sdId: string,
  itemKind: 'note' | 'task' | 'channel',
  doc: Y.Doc
): Promise<ResolveLiveDocResult> {
  if (!(await isLiveDocStale(itemId, sdId, itemKind, doc))) {
    return { ok: true, doc };
  }
  if (!handlerContext) {
    return staleDocRefusal(itemKind, itemId);
  }
  try {
    if (itemKind === 'channel') {
      await handlerContext.crdtManager.reloadChannel(itemId, sdId);
    } else {
      await handlerContext.crdtManager.reloadNote(itemId);
    }
  } catch (err) {
    if (isTransientReloadError(err)) {
      console.warn(
        `[CLI Server] Failed to merge stale doc for ${itemId} from disk due to a transient error (will refuse this edit; a later retry should succeed):`,
        err
      );
    } else {
      console.error(
        `[CLI Server] Failed to merge stale doc for ${itemId} from disk; this does not look transient — run crdt-health to check for log corruption:`,
        err
      );
    }
    return staleDocRefusal(itemKind, itemId);
  }
  const mergedDoc =
    itemKind === 'channel'
      ? handlerContext.crdtManager.getChannelDoc(itemId)?.doc
      : handlerContext.crdtManager.getDocument(itemId);
  if (!mergedDoc) {
    return staleDocRefusal(itemKind, itemId);
  }
  return { ok: true, doc: mergedDoc };
}

/**
 * Extract content from a Y.Doc in the requested format.
 * For historical views, comments are read from the CRDT doc itself (not SQLite cache).
 */
function extractContentFromDoc(
  doc: Y.Doc,
  noteId: string,
  format: string
): { content: string | undefined; contentJson: unknown } {
  const contentFragment = doc.getXmlFragment('content');
  let content: string | undefined;
  let contentJson: unknown;

  switch (format) {
    case 'json': {
      contentJson = doc.toJSON();
      break;
    }
    case 'markdown-with-comments': {
      const jsonContent = xmlFragmentToJson(contentFragment);
      const markdown = prosemirrorToMarkdown(jsonContent);
      // For historical views, read comments from the reconstructed CRDT doc
      const noteDoc = new NoteDoc(noteId, doc);
      const threads = noteDoc.getCommentThreads();
      // Build a simple comment block from historical threads
      if (threads.length > 0) {
        const commentLines = threads.map((t) => {
          // Single line, and no `--` that would terminate the HTML comment early
          const text = commentPlainText(t).replace(/\s+/g, ' ').replace(/--/g, '- -');
          return `<!-- thread: ${t.id} - ${text} -->`;
        });
        content = `${markdown}\n\n${commentLines.join('\n')}`;
      } else {
        content = markdown;
      }
      break;
    }
    case 'markdown': {
      const jsonContent = xmlFragmentToJson(contentFragment);
      content = prosemirrorToMarkdown(jsonContent);
      break;
    }
    case 'text':
    default: {
      content = extractTextFromFragment(contentFragment);
      break;
    }
  }

  return { content, contentJson };
}

/**
 * Bring NoteCove to the foreground after a CLI-triggered window open.
 * `win.show()` alone does not raise the app above other apps when triggered from a
 * background context (the CLI socket). Skipped under headless test runs to avoid stealing
 * OS focus during playwright runs (same guard as /instance/open-file), and skipped entirely
 * under the headless daemon (ELECTRON_RUN_AS_NODE=1) — there's no window to raise there, and
 * `app`/`win` are backed by the unavailable Electron API in that mode. The caller's
 * emitLocalEvent('note.opened'|'task.opened', ...) call is a separate statement and still
 * fires regardless of this no-op.
 */
function raiseWindow(win?: BrowserWindow | null): void {
  if (isHeadlessDaemon()) {
    console.error('[Headless] raiseWindow skipped: no window to raise in headless daemon mode');
    return;
  }
  if (isHeadlessTestRun()) return;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- see import comment above
  const { app } = require('electron') as typeof import('electron');
  app.focus({ steal: true });
  if (win && !win.isDestroyed()) {
    // focus-ok: already past the isHeadlessDaemon/isHeadlessTestRun guards above
    win.focus();
  }
}

export function setCLIServerContext(ctx: HandlerContext): void {
  handlerContext = ctx;
  console.log('[CLI Server] Handler context set');
}

/**
 * Emit a structured event to the EventBus.
 * No-ops if the event bus is not available (e.g. in narrow tests that don't wire it up).
 */
function emitLocalEvent(
  type: string,
  item: { type: 'note' | 'task' | 'folder' | 'project' | 'smart_folder'; id: string } | null,
  payload: Record<string, unknown>
): void {
  if (!handlerContext?.eventBus) return;
  handlerContext.eventBus.emit({
    id: generateBase32Id(),
    type,
    timestamp: new Date().toISOString(),
    source: 'local',
    item: item ?? { type: 'task', id: '' },
    payload,
  });
}

/**
 * Emit the board event + renderer broadcast matching the desktop IPC handlers
 * (project.board_added|updated|deleted / project:boardAdded|Updated|Deleted).
 */
function emitBoardEvents(
  project: { id: string; sdId: string; slugPrefix: string },
  result: BoardOperationResult,
  broadcastToAll: (channel: string, ...args: unknown[]) => void
): void {
  const { kind, boardId, updates } = result.event;
  const item = { type: 'project' as const, id: project.id };
  if (kind === 'added') {
    emitLocalEvent('project.board_added', item, {
      sdId: project.sdId,
      boardId,
      name: result.board?.name,
    });
    broadcastToAll('project:boardAdded', { projectId: project.id, board: result.board });
  } else if (kind === 'updated') {
    emitLocalEvent('project.board_updated', item, { sdId: project.sdId, boardId, updates });
    broadcastToAll('project:boardUpdated', { projectId: project.id, board: result.board, updates });
  } else {
    emitLocalEvent('project.board_deleted', item, { sdId: project.sdId, boardId });
    broadcastToAll('project:boardDeleted', { projectId: project.id, boardId });
  }
}

/**
 * Transform TaskCache to CLI response format.
 * Uses the pre-computed per-task slug from TaskCache.
 */
export function formatTaskForCLI(task: TaskCache) {
  return {
    id: task.id,
    title: task.title,
    sdId: task.sdId,
    folderId: task.folderId,
    created: task.created,
    modified: task.modified,
    deleted: task.deleted,
    pinned: task.pinned,
    projectId: task.projectId,
    stateId: task.stateId,
    priority: task.priority,
    typeId: task.typeId,
    typeIds: task.typeIds,
    parentTaskId: task.parentTaskId,
    position: task.position,
    listPosition: task.listPosition,
    folderListPosition: task.folderListPosition,
    assigneeId: task.assigneeId,
    contentPreview: task.contentPreview,
    stateName: task.stateName,
    stateColor: task.stateColor,
    isTerminal: task.isTerminal,
    typeNames: task.typeNames,
    childCount: task.childCount,
    hasGrandchildren: task.hasGrandchildren,
    hasGreatGrandchildren: task.hasGreatGrandchildren,
    hasUncompletedBlockers: task.hasUncompletedBlockers,
    blockerCount: task.blockerCount,
    discoveredFromCount: task.discoveredFromCount,
    projectSlugPrefix: task.projectSlugPrefix,
    commentCount: task.commentCount,
    slug: task.slug,
    state: {
      id: task.stateId,
      name: task.stateName,
      color: task.stateColor,
      isTerminal: task.isTerminal,
    },
  };
}

/**
 * Transform a batch of TaskCaches for CLI responses.
 * Slugs are already pre-computed per-task by TaskRepository.
 *
 * @param tasks - The tasks to format
 */
export function formatTasksForCLI(tasks: TaskCache[]) {
  if (tasks.length === 0) return [];
  return tasks.map((task) => formatTaskForCLI(task));
}

/**
 * Convenience helper for single-task endpoints.
 * Slug is already pre-computed in TaskCache.
 */
function formatOneSingleTask(task: TaskCache) {
  return formatTaskForCLI(task);
}

/** Derive a short handle from a display name: lowercase, spaces → hyphens. */
function deriveHandle(displayName: string): string {
  return displayName.trim().toLowerCase().replace(/\s+/g, '-');
}

/**
 * Resolve a type value that could be an ID or a name.
 * Returns the type ID, or undefined if not found.
 */
async function resolveTypeByNameOrId(
  projectId: string,
  value: string,
  projectRepo: {
    getTypes(projectId: string): Promise<Array<{ id: string; name: string }>>;
  }
): Promise<string | undefined> {
  const types = await projectRepo.getTypes(projectId);

  // Try exact ID match first
  const byId = types.find((t) => t.id === value);
  if (byId) return byId.id;

  // Try exact name match (case-insensitive)
  const lowerValue = value.toLowerCase();
  const byExactName = types.find((t) => t.name.toLowerCase() === lowerValue);
  if (byExactName) return byExactName.id;

  // Try normalized name match
  const normalizedValue = normalizeName(value);
  const byNormalized = types.find((t) => normalizeName(t.name) === normalizedValue);
  if (byNormalized) return byNormalized.id;

  return undefined;
}

/**
 * Check if a project ID is authorized by the resolved scope.
 */
export function isProjectAuthorized(
  request: { resolvedScope?: ResolvedAccessScope },
  projectId: string
): boolean {
  if (!request.resolvedScope) return true; // No scope = unrestricted (shouldn't happen)
  return request.resolvedScope.projectIds.has(projectId);
}

/**
 * Check if a task is authorized (its project is in scope).
 */
export function isTaskAuthorized(
  request: { resolvedScope?: ResolvedAccessScope },
  task: { projectId: string }
): boolean {
  return isProjectAuthorized(request, task.projectId);
}

/**
 * Check if notes access is authorized by the resolved scope.
 */
export function hasNotesAccess(request: { resolvedScope?: ResolvedAccessScope }): boolean {
  if (!request.resolvedScope) return true; // No scope = unrestricted
  return request.resolvedScope.hasNotesAccess;
}

/**
 * Check if a storage directory is authorized by the resolved scope.
 */
export function isSdAuthorized(
  request: { resolvedScope?: ResolvedAccessScope },
  sdId: string
): boolean {
  if (!request.resolvedScope) return true;
  if (!request.resolvedScope.hasNotesAccess) return false;
  return request.resolvedScope.sdIds.has(sdId);
}

/**
 * Check if the request has SD admin access (create/rename/delete storage directories).
 */
function hasSdAdminAccess(request: { resolvedScope?: ResolvedAccessScope }): boolean {
  if (!request.resolvedScope) return true; // No scope = unrestricted (test mode)
  return request.resolvedScope.hasSdAdminAccess;
}

/** The 403 body sent when a token lacks events:subscribe access; hints at the fix. */
const EVENTS_SUBSCRIBE_DENIED_ERROR =
  'Token does not have events:subscribe permission. Run notecove init --events ' +
  '(add --global for the global/headless config) to request it.';

/** Send 403 and return true unless the request has events:subscribe access. Use as `if (deny…) return;` */
function denyUnlessEventsAccess(
  request: { resolvedScope?: ResolvedAccessScope },
  reply: FastifyReply
): boolean {
  if (request.resolvedScope?.hasEventsSubscribeAccess) return false;
  void reply.code(403).send({ error: EVENTS_SUBSCRIBE_DENIED_ERROR });
  return true;
}

/** Reply with the HTTP status for a lock/unlock failure: 404 unknown SD, 400 not encrypted, else 500 */
async function sendSdLockError(reply: FastifyReply, error: unknown): Promise<void> {
  const { SdLockError } = await import('../storage/sd-lock-operations.js');
  const code = error instanceof SdLockError ? (error.kind === 'not-found' ? 404 : 400) : 500;
  void reply.code(code).send({ error: error instanceof Error ? error.message : String(error) });
}

/**
 * Run a storage-space conversion (encrypt / decrypt / unfreeze) for an sd-admin request.
 * A converted copy is announced like a newly created storage directory.
 */
async function runSdConversion(
  request: { resolvedScope?: ResolvedAccessScope },
  reply: FastifyReply,
  fn: (
    ops: import('../storage/sd-operations.js').SdOperations,
    ctx: HandlerContext
  ) => Promise<{ newSdId?: string } & Record<string, unknown>>
): Promise<void> {
  if (!handlerContext) {
    void reply.code(503).send({ error: 'Server not ready' });
    return;
  }
  if (denyUnlessSdAdmin(request, reply)) return;
  try {
    const { createSdOperations } = await import('../ipc/handlers/sd-operations-factory.js');
    const body = await fn(createSdOperations(handlerContext), handlerContext);
    if (body.newSdId) {
      emitLocalEvent('storage_dir.updated', null, { sdId: body.newSdId, operation: 'create' });
      handlerContext.broadcastToAll('storage_dir.updated', {
        operation: 'create',
        sdId: body.newSdId,
      });
    }
    void reply.code(200).send(body);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    void reply.code(/not found/i.test(message) ? 404 : 500).send({ error: message });
  }
}

/** Conversions in flight, so a CLI can poll how far along one is (the UI gets a broadcast). */
const runningConversions = new Map<
  string,
  { operation: 'encrypt' | 'decrypt'; filesCopied: number }
>();

/** Tracks `sdId` in `runningConversions` for the duration of `run`; `run` gets the progress hook. */
async function trackConversion<T>(
  sdId: string,
  operation: 'encrypt' | 'decrypt',
  ctx: HandlerContext,
  run: (onProgress: (p: { filesCopied: number }) => void) => Promise<T>
): Promise<T> {
  const state = { operation, filesCopied: 0 };
  runningConversions.set(sdId, state);
  try {
    return await run((p) => {
      state.filesCopied = p.filesCopied;
      ctx.broadcastToAll('sd:conversionProgress', { sdId, ...p });
    });
  } finally {
    runningConversions.delete(sdId);
  }
}

/**
 * Run an encrypted-SD settings operation for an sd-admin request. Handles the not-ready and
 * access checks and maps SdLockError / failures to HTTP statuses. `fn` returns the reply body;
 * a body whose `status` is not in `okStatuses` is answered with `failCode` instead of 200.
 */
async function runSdEncryptionOp(
  request: { resolvedScope?: ResolvedAccessScope },
  reply: FastifyReply,
  fn: (
    ops: import('../storage/sd-encryption-operations.js').SdEncryptionOperations
  ) => Promise<unknown>,
  opts: { okStatuses?: string[]; failCode?: number } = {}
): Promise<void> {
  if (!handlerContext) {
    void reply.code(503).send({ error: 'Server not ready' });
    return;
  }
  if (denyUnlessSdAdmin(request, reply)) return;
  try {
    const { createSdEncryptionOperations } =
      await import('../ipc/handlers/sd-operations-factory.js');
    const body = await fn(createSdEncryptionOperations(handlerContext));
    const status = (body as { status?: string } | null)?.status;
    const ok = !opts.okStatuses || status === undefined || opts.okStatuses.includes(status);
    void reply.code(ok ? 200 : (opts.failCode ?? 422)).send(body);
  } catch (error: unknown) {
    await sendSdLockError(reply, error);
  }
}

/** Send 403 and return true unless the request has SD admin access. Use as `if (deny…) return;` */
function denyUnlessSdAdmin(
  request: { resolvedScope?: ResolvedAccessScope },
  reply: FastifyReply
): boolean {
  if (hasSdAdminAccess(request)) return false;
  void reply.code(403).send({
    error: 'SD admin access not authorized. Run notecove init --sd-admin to request it.',
  });
  return true;
}

/** Send 403 and return true unless the request has notes access */
function denyUnlessNotesAccess(
  request: { resolvedScope?: ResolvedAccessScope },
  reply: FastifyReply
): boolean {
  if (hasNotesAccess(request)) return false;
  void reply.code(403).send({ error: 'Notes access not authorized' });
  return true;
}

/** Send 403 and return true unless the storage directory is in the request's scope */
function denyUnlessSdAuthorized(
  request: { resolvedScope?: ResolvedAccessScope },
  reply: FastifyReply,
  sdId: string
): boolean {
  if (isSdAuthorized(request, sdId)) return false;
  void reply.code(403).send({ error: 'Not authorized for this storage directory' });
  return true;
}

/**
 * Check if a note is authorized by the resolved scope.
 * Requires notes access, SD must be in scope, and folder must be in scope (if folder-scoped).
 */
export function isNoteAuthorized(
  request: { resolvedScope?: ResolvedAccessScope },
  note: { sdId: string; folderId?: string | null }
): boolean {
  if (!request.resolvedScope) return true;
  if (!request.resolvedScope.hasNotesAccess) return false;
  if (!request.resolvedScope.sdIds.has(note.sdId)) return false;
  // If folder-scoped, check folder authorization
  if (request.resolvedScope.folderIds !== null) {
    if (!note.folderId) return false; // Note not in any folder → deny when folder-scoped
    return request.resolvedScope.folderIds.has(note.folderId);
  }
  return true;
}

/**
 * Assert that a mutating CLI endpoint is registered in the CLI_MUTATING_ENDPOINTS registry.
 *
 * Call this on the line immediately before fastify.post/patch/put/delete for every
 * endpoint that writes to CRDT-backed state. Throws at server startup if the endpoint
 * is missing from the registry, which means it also lacks a cross-machine test.
 *
 * Non-mutating endpoints (auth, open, reindex, storage-dirs) do NOT call this.
 *
 * @see ADR/testing/cli-endpoint-sync-coverage.md
 * @see cli-endpoint-registry.json
 */
/**
 * Reply 409 with a stable code when a cross-SD move would put encrypted content into an
 * unencrypted SD without confirmation. Returns true if the error was handled.
 */
function replyPlaintextRefusal(
  error: unknown,
  reply: { code: (n: number) => { send: (body: unknown) => unknown } }
): boolean {
  if (!(error instanceof PlaintextMoveNotConfirmedError)) return false;
  reply.code(409).send({
    error: error.message,
    code: 'plaintext-move-requires-confirmation',
  });
  return true;
}

export function assertMutatingEndpointInRegistry(method: string, path: string): void {
  const found = CLI_MUTATING_ENDPOINTS.some((e) => e.method === method && e.path === path);
  if (!found) {
    throw new Error(
      `Mutating CLI endpoint ${method} ${path} is not in the registry. ` +
        `Add it to packages/desktop/src/main/cli-server/cli-endpoint-registry.json ` +
        `with a crossMachineTestFile entry pointing to an E2E sync test.`
    );
  }
}

/**
 * Resolve a notecoveImage mediaRef to raw bytes and dimensions for DOCX export.
 * Supports the new ordinal format (notes_{itemId}_{ordinal} / tasks_{taskId}_{ordinal}).
 * Returns null for unrecognised formats or missing files (converter shows [Image] placeholder).
 */
export async function resolveMediaImage(
  sdPath: string,
  mediaRef: string,
  logger: HandlerContext['logger']
): Promise<{ data: Buffer; mimeType: string; width: number; height: number } | null> {
  try {
    const ordinalMatch = mediaRef.match(/^(notes|tasks)_([a-zA-Z0-9]+)_(\d+)$/);
    if (!ordinalMatch) return null;

    const itemTypeStr = ordinalMatch[1]!;
    const itemId = ordinalMatch[2]!;
    const ordinal = ordinalMatch[3]!;
    const shard1 = itemId.charAt(0);
    const shard2 = itemId.charAt(1);

    const attachmentsDir = path.join(sdPath, itemTypeStr, shard1, shard2, itemId, 'attachments');

    let extension = '';
    let mimeType = 'image/png';
    try {
      const metaRaw = new TextDecoder().decode(
        await getSdFileSystem().readFile(path.join(attachmentsDir, `${ordinal}.meta.json`))
      );
      const meta = JSON.parse(metaRaw) as { filename: string; mimeType?: string };
      extension = path.extname(meta.filename).slice(1);
      if (meta.mimeType) mimeType = meta.mimeType;
    } catch {
      return null;
    }

    let data: Buffer;
    try {
      data = Buffer.from(
        await getSdFileSystem().readFile(path.join(attachmentsDir, `${ordinal}.${extension}`))
      );
    } catch {
      return null;
    }

    try {
      const sharpModule = await import('sharp');
      const sharpFn = sharpModule.default;
      const metadata = await sharpFn(data).metadata();
      return { data, mimeType, width: metadata.width ?? 100, height: metadata.height ?? 100 };
    } catch {
      return { data, mimeType, width: 100, height: 100 };
    }
  } catch (err) {
    logger.error('[Export] Failed to resolve image', err instanceof Error ? err : undefined);
    return null;
  }
}

/**
 * Create and start the CLI server on a Unix socket or named pipe.
 */
type ParsedCommentInput = { ok: true; contentJson: string } | { ok: false; error: string };

/** Convert CLI comment input (markdown by default, or ProseMirror JSON) to a stored contentJson. */
async function parseCommentInput(
  content: string,
  format: string | undefined,
  db: SqliteDatabase
): Promise<ParsedCommentInput> {
  if (format !== undefined && format !== 'markdown' && format !== 'prosemirror') {
    return { ok: false, error: 'format must be "markdown" or "prosemirror"' };
  }
  try {
    const scannedContent =
      format === undefined || format === 'markdown'
        ? await scanAndLinkTicketSlugsForCli(content, db)
        : content;
    return {
      ok: true,
      contentJson: commentContentJsonFromInput(scannedContent, format),
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function createCLIServer(options: CLIServerOptions): Promise<FastifyInstance> {
  const { socketPath } = options;
  const maxMB = options.maxFileSizeMB ?? FILE_SIZE_DEFAULTS.maxMB;
  setActiveCliServerMaxMB(maxMB);
  const fastify = Fastify({
    logger: false,
    // Size the body limit from the configured max attachment size so the CLI can
    // upload large files (the default 1 MiB would reject anything bigger). See
    // computeBodyLimitBytes for the base64 overhead rationale.
    bodyLimit: computeBodyLimitBytes(maxMB),
  });

  // Auth middleware - validates shared secret for all routes except /cli/auth
  fastify.addHook('preHandler', async (request, reply) => {
    // Every request reaching this server arrived via the CLI/MCP HTTP interface, never
    // from the renderer's own IPC handlers — tag it unconditionally, before the skip-list
    // check below, so it's set even for /cli/health and similar unauthenticated routes.
    request.cliOriginated = true;

    // Skip auth for /cli/auth, health check, and inter-instance file routing
    // /instance/open-file is unauthenticated: the Unix socket is user-restricted so
    // only processes running as the same OS user can connect.
    if (
      request.url === '/cli/auth' ||
      request.url === '/cli/health' ||
      request.url === '/instance/open-file'
    ) {
      return;
    }

    const authHeader = request.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      reply.code(401).send({ error: 'Missing authorization' });
      return;
    }

    const secret = authHeader.substring(7);

    // Test mode: allow hardcoded test secrets
    if (process.env['NODE_ENV'] === 'test') {
      let testScope: CLIAccessScope | null = null;

      if (secret === 'test-secret') {
        // Fully permissive token except events
        testScope = {
          projects: { mode: 'all', allowedSlugs: [] },
          storage: { mode: 'all' },
          sdAdmin: true,
        };
      } else if (secret === 'events-test-secret') {
        // Fully permissive token including events:subscribe
        testScope = {
          projects: { mode: 'all', allowedSlugs: [] },
          storage: { mode: 'all' },
          sdAdmin: true,
          events: { subscribe: true },
        };
      }

      if (testScope) {
        request.cliAuth = {
          scope: testScope,
          sharedSecret: secret,
          cwd: process.cwd(),
          createdAt: Date.now(),
          lastUsedAt: null,
        };
        // Resolve scope for test mode too
        if (handlerContext?.database) {
          try {
            request.resolvedScope = await resolveAccessScope(
              testScope,
              handlerContext.database as SqliteDatabase
            );
          } catch {
            // In test mode, if resolution fails, create a permissive fallback
          }
        }
        return;
      }
    }

    if (!handlerContext?.database) {
      reply.code(503).send({ error: 'Database not ready' });
      return;
    }

    const db = (handlerContext.database as SqliteDatabase).getAdapter();
    const auth = await getCLIAuthorization(db, secret);

    if (!auth) {
      reply.code(401).send({ error: 'Invalid authorization' });
      return;
    }

    // Attach auth to request for use in handlers
    request.cliAuth = auth;

    // Update last-used timestamp (fire-and-forget)
    touchCLIAuthorizationLastUsed(db, secret).catch((err) =>
      console.error('[CLI Server] Failed to touch last_used_at:', err)
    );

    // Resolve scope to concrete IDs
    try {
      request.resolvedScope = await resolveAccessScope(
        auth.scope,
        handlerContext.database as SqliteDatabase
      );
    } catch (err) {
      console.error('[CLI Server] Failed to resolve access scope:', err);
      reply.code(500).send({ error: 'Failed to resolve access scope' });
      return;
    }
  });

  // CLI auth request (no auth required)
  fastify.post<{
    Body: {
      projectSlugPrefix: string;
      cwd: string;
      scope?: CLIAccessScope;
      /** Presented only by CLI clients talking to the headless daemon (ELECTRON_RUN_AS_NODE=1) — proves trust via ensureHeadlessAuthToken's pre-shared token instead of a dialog round-trip. */
      token?: string;
    };
  }>('/cli/auth', async (request, reply) => {
    const { projectSlugPrefix, cwd, scope, token } = request.body;

    if (!handlerContext?.database) {
      reply.code(503).send({ error: 'Database not ready' });
      return;
    }

    const authDb = (handlerContext.database as SqliteDatabase).getAdapter();

    // Headless daemon: no window to show a dialog in, so trust is established by
    // presenting the pre-shared token instead (see ensureHeadlessAuthToken).
    if (isHeadlessDaemon()) {
      if (!headlessAuthToken) {
        reply.code(503).send({ error: 'Headless auth token not ready' });
        return;
      }
      return handleHeadlessCLIAuthRequest(
        authDb,
        headlessAuthToken,
        token,
        projectSlugPrefix,
        cwd,
        scope
      );
    }

    // Validate and resolve scope if provided
    if (scope) {
      try {
        const { resolvedScope, resolvedDetails } = await validateAndResolveScope(
          scope,
          handlerContext.database as SqliteDatabase
        );
        return handleCLIAuthRequest(authDb, projectSlugPrefix, cwd, resolvedScope, resolvedDetails);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        reply.code(400).send({ error: message });
        return;
      }
    }

    return handleCLIAuthRequest(authDb, projectSlugPrefix, cwd, scope);
  });

  // Health check endpoint
  fastify.get('/cli/health', () => {
    return { status: 'ok' };
  });

  // Task operations (Phase 6)
  assertMutatingEndpointInRegistry('POST', '/cli/tasks');
  fastify.post<{
    Body: {
      title: string;
      projectSlugPrefix: string;
      stateId?: string;
      typeId?: string;
      typeIds?: string[];
      priority?: number;
      parentTaskId?: string;
      folderId?: string;
      content?: string;
      contentFormat?: 'text' | 'markdown' | 'json';
      assigneeId?: string;
    };
  }>('/cli/tasks', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const {
      title,
      projectSlugPrefix,
      stateId,
      typeId,
      typeIds,
      priority,
      parentTaskId,
      folderId,
      content,
      contentFormat = 'text',
      assigneeId,
    } = request.body;

    try {
      const { database, crdtManager, broadcastToAll } = handlerContext;
      const db = database as SqliteDatabase;
      const taskRepo = db.getTaskRepository();
      const projectRepo = db.getProjectRepository();

      // Find project by slug prefix
      const projects = await projectRepo.listProjects();
      const project = projects.find((p: ProjectCache) => p.slugPrefix === projectSlugPrefix);

      if (!project) {
        reply.code(404).send({ error: `Project not found: ${projectSlugPrefix}` });
        return;
      }

      // Verify project is authorized
      if (!isProjectAuthorized(request, project.id)) {
        reply.code(403).send({ error: `Not authorized for project: ${projectSlugPrefix}` });
        return;
      }

      // Create task input - only include priority if it's a valid TaskPriority
      const input: {
        title: string;
        projectId: string;
        stateId?: string;
        typeId?: string;
        typeIds?: string[];
        priority?: TaskPriority;
        parentTaskId?: string;
        folderId?: string;
        content?: string;
        assigneeId?: string;
      } = {
        title,
        projectId: project.id,
      };

      if (stateId !== undefined) {
        input.stateId = await resolveStateByNameOrIdOrThrow(project.id, stateId, projectRepo);
      }
      if (typeId !== undefined) {
        const resolvedTypeId = await resolveTypeByNameOrId(project.id, typeId, projectRepo);
        input.typeId = resolvedTypeId !== undefined ? resolvedTypeId : typeId;
      }
      if (typeIds !== undefined && typeIds.length > 0) {
        const resolvedTypeIds = await Promise.all(
          typeIds.map(async (tid) => {
            const resolved = await resolveTypeByNameOrId(project.id, tid, projectRepo);
            return resolved !== undefined ? resolved : tid;
          })
        );
        input.typeIds = resolvedTypeIds;
      }
      if (priority !== undefined && priority >= 1 && priority <= 5) {
        input.priority = priority as TaskPriority;
      }
      if (parentTaskId !== undefined) input.parentTaskId = parentTaskId;
      if (folderId !== undefined) input.folderId = folderId;
      if (content !== undefined) input.content = content;
      if (assigneeId !== undefined) input.assigneeId = assigneeId;

      // Phase 1: Validate input and resolve all defaults (no DB writes yet)
      const prepared = await taskRepo.prepareTaskCreation(input);

      // Phase 2: Initialize task directory structure (logs/, snapshots/, attachments/),
      // then initialize CRDT before SQL (CRDT is source of truth for sync).
      const taskSd = await database.getStorageDir(prepared.sdId);
      if (taskSd) {
        const fsAdapter = getSdFileSystem();
        const sdStructure = new SyncDirectoryStructure(fsAdapter, {
          id: taskSd.id,
          path: taskSd.path,
          label: taskSd.name,
        });
        await sdStructure.initializeTask(prepared.id);
      }

      // For rich content formats (markdown/json), we bypass initializeTaskCrdt's plain-text
      // path and write the content fragment directly after the metadata init.
      if (content && (contentFormat === 'markdown' || contentFormat === 'json')) {
        // Load CRDT, init metadata, write rich content, then unload
        await crdtManager.loadNote(prepared.id, prepared.sdId, true);
        try {
          const noteDoc = crdtManager.getNoteDoc(prepared.id);
          const doc = crdtManager.getDocument(prepared.id);
          if (noteDoc && doc) {
            noteDoc.initializeNote({
              id: prepared.id,
              created: prepared.created,
              modified: prepared.modified,
              sdId: prepared.sdId,
              folderId: prepared.folderId,
              deleted: false,
              pinned: false,
              isTask: true,
              title: prepared.title,
              projectId: prepared.projectId,
              stateId: prepared.stateId,
              priority: prepared.priority,
              typeId: prepared.typeId,
              typeIds: prepared.typeIds,
              parentTaskId: prepared.parentTaskId,
              boardPositions: null,
              listPosition: prepared.listPosition,
              folderListPosition: null,
              assigneeId: prepared.assigneeId,
            });

            const contentFragment = doc.getXmlFragment('content');
            if (contentFormat === 'markdown') {
              const scannedContent = await scanAndLinkTicketSlugsForCli(content, db);
              const prosemirrorDoc = markdownToProsemirror(scannedContent);
              const missingIds = await validateContentAttachments(prosemirrorDoc, db);
              if (missingIds.length > 0) {
                reply.code(400).send({
                  error:
                    'Missing attachments: content references attachment IDs not found in the database',
                  context: missingIds.join(', '),
                });
                return;
              }
              await resolveAttachmentImages(prosemirrorDoc, 'task', prepared.id, db);
              prosemirrorJsonToYXmlFragment(prosemirrorDoc, contentFragment);
            } else {
              // json
              let prosemirrorDoc: ProseMirrorNode;
              try {
                prosemirrorDoc = JSON.parse(content) as ProseMirrorNode;
              } catch {
                reply.code(400).send({ error: 'Invalid JSON content' });
                return;
              }
              const missingIds = await validateContentAttachments(prosemirrorDoc, db);
              if (missingIds.length > 0) {
                reply.code(400).send({
                  error:
                    'Missing attachments: content references attachment IDs not found in the database',
                  context: missingIds.join(', '),
                });
                return;
              }
              prosemirrorJsonToYXmlFragment(prosemirrorDoc, contentFragment);
            }

            // Update prepared contentText/contentPreview from CRDT for accurate SQL cache
            const fullText = extractTextFromFragment(contentFragment);
            prepared.contentText = fullText;
            prepared.contentPreview = fullText.substring(0, 200);
          } else {
            handlerContext.logger.error(
              `[CLI Server] Failed to get NoteDoc/Document for ${prepared.id} after loading`
            );
          }
        } finally {
          await crdtManager.unloadNote(prepared.id);
        }
      } else {
        // Plain text or no content: use shared helper
        await initializeTaskCrdt(handlerContext, prepared);
      }

      // Phase 3: Write SQL record — CRDT is already on disk at this point
      const task = await taskRepo.insertPreparedTask(prepared);

      // Sync tags, links, and task-links for content. Non-fatal.
      if (content) {
        try {
          await syncNoteIndexes(database, task.id, prepared.contentText);
        } catch (err) {
          console.error(`[CLI Server] Failed to sync note indexes for task ${task.id}:`, err);
        }
      }

      // Emit event
      emitLocalEvent(
        'task.created',
        { type: 'task', id: task.id },
        {
          title: task.title,
          projectId: task.projectId,
          folderId: task.folderId,
        }
      );
      broadcastToAll('task.created', { task, projectId: task.projectId, folderId: task.folderId });

      // Emit smart folder membership events (task was just created, prev = empty)
      const ctx1313 = handlerContext;
      if (ctx1313) {
        getSmartFolderMembership(database as SqliteDatabase, task.id, task.sdId)
          .then((nextMembership) => {
            emitSmartFolderMembershipDelta(
              ctx1313,
              task.id,
              'task',
              task.sdId,
              new Map(),
              nextMembership
            );
          })
          .catch(() => {
            /* best-effort */
          });
      }

      return formatOneSingleTask(task);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Get task by ID
  fastify.get<{
    Params: { taskId: string };
    Querystring: {
      format?: 'text' | 'markdown' | 'json' | 'markdown-with-comments';
      timestamp?: string;
      includeContent?: string;
    };
  }>('/cli/tasks/:taskId', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { taskId } = request.params;
    const format = request.query.format || 'markdown';
    const timestampParam = request.query.timestamp;
    const includeContent = request.query.includeContent === 'true';

    // Parse optional historical timestamp
    let historicalTs: number | null = null;
    if (timestampParam !== undefined) {
      historicalTs = parseTimestampParam(timestampParam);
      if (historicalTs === null) {
        reply.code(400).send({ error: `Invalid timestamp: ${timestampParam}` });
        return;
      }
    }

    try {
      const { database, crdtManager, storageManager } = handlerContext;
      const taskRepo = (database as SqliteDatabase).getTaskRepository();
      const task = await taskRepo.getTask(taskId);

      if (!task) {
        reply.code(404).send({ error: 'Task not found' });
        return;
      }

      if (!isTaskAuthorized(request, task)) {
        reply.code(403).send({ error: 'Not authorized for this task' });
        return;
      }

      // Load the CRDT to extract description
      // Note: Title is stored as metadata only, NOT in CRDT content
      let description: string | undefined;
      let contentJson: unknown;

      if (historicalTs !== null) {
        // Historical view: reconstruct doc at the given timestamp
        const sdPath = storageManager.getSDPath(task.sdId);
        const logsDir = getItemLogsDir(sdPath, task.id, true);
        const historicalDoc = await buildHistoricalDoc(
          logsDir,
          historicalTs,
          await getPendingHistoryUpdates(database, task.id, true)
        );
        const { content, contentJson: hContentJson } = extractContentFromDoc(
          historicalDoc,
          task.id,
          format
        );
        description = content || undefined;
        contentJson = hContentJson;
        return {
          ...formatOneSingleTask(task),
          description,
          ...(contentJson !== undefined ? { contentJson } : {}),
          historicalAt: historicalTs,
        };
      }

      if (includeContent) {
        try {
          await crdtManager.loadNote(task.id, task.sdId, true);
          try {
            const doc = crdtManager.getDocument(task.id);
            if (doc) {
              switch (format) {
                case 'json': {
                  // Serialize the entire Y.doc
                  contentJson = doc.toJSON();
                  break;
                }
                case 'markdown-with-comments': {
                  const contentFragment = doc.getXmlFragment('content');
                  const jsonContent = xmlFragmentToJson(contentFragment);
                  const markdown = prosemirrorToMarkdown(jsonContent);
                  const plainText = extractTextFromFragment(contentFragment);

                  const db = database as SqliteDatabase;
                  const rawThreads = await db.getCommentThreadsForNote(task.id);
                  const threadsWithReplies = await Promise.all(
                    rawThreads.map(async (thread: CommentThreadCache) => {
                      const replies: CommentReplyCache[] = await db.getRepliesForThread(thread.id);
                      return withMarkdownContent(thread, replies);
                    })
                  );

                  const resolved: ResolvedThread[] = threadsWithReplies.map(
                    (thread: CommentThreadCache & { replies: CommentReplyCache[] }) => {
                      const startOffset = resolveAnchorToCharOffset(
                        thread.anchorStart,
                        contentFragment,
                        doc
                      );
                      const endOffset = resolveAnchorToCharOffset(
                        thread.anchorEnd,
                        contentFragment,
                        doc
                      );

                      let line: number | null = null;
                      let col: number | null = null;
                      let endCol: number | null = null;

                      if (startOffset !== null) {
                        const startInfo = charOffsetToLineInfo(plainText, startOffset);
                        line = startInfo.line;
                        col = startInfo.col;
                        if (endOffset !== null) {
                          const endInfo = charOffsetToLineInfo(plainText, endOffset);
                          endCol = endInfo.col;
                        }
                      }

                      return {
                        id: thread.id,
                        authorName: thread.authorName,
                        content: thread.content,
                        originalText: thread.originalText,
                        resolved: thread.resolved,
                        line,
                        col,
                        endCol,
                        replies: thread.replies,
                      };
                    }
                  );

                  const commentBlock = buildCommentBlock(resolved);
                  description = commentBlock ? `${markdown}\n\n${commentBlock}` : markdown;
                  break;
                }
                case 'markdown': {
                  const contentFragment = doc.getXmlFragment('content');
                  const jsonContent = xmlFragmentToJson(contentFragment);
                  description = prosemirrorToMarkdown(jsonContent);
                  break;
                }
                case 'text':
                default: {
                  const contentFragment = doc.getXmlFragment('content');
                  const fullText = extractTextFromFragment(contentFragment);
                  const nonEmptyLines = fullText
                    .split('\n')
                    .filter((line) => line.trim().length > 0);
                  if (nonEmptyLines.length > 0) {
                    description = nonEmptyLines.join('\n');
                  }
                  break;
                }
              }
            }
          } finally {
            await crdtManager.unloadNote(task.id);
          }
        } catch (err) {
          // If we can't load CRDT, just continue without description
          console.error(`Failed to load CRDT for task ${task.id}:`, err);
        }
      }

      return {
        ...formatOneSingleTask(task),
        description,
        ...(contentJson !== undefined ? { contentJson } : {}),
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Update task
  assertMutatingEndpointInRegistry('PATCH', '/cli/tasks/:taskId');
  fastify.patch<{
    Params: { taskId: string };
    Body: UpdateTaskInput;
  }>('/cli/tasks/:taskId', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { taskId } = request.params;
    const updates = request.body;

    try {
      const { database, broadcastToAll } = handlerContext;
      const taskRepo = (database as SqliteDatabase).getTaskRepository();
      const projectRepo = (database as SqliteDatabase).getProjectRepository();

      // Check authorization before proceeding
      const taskForAuth = await taskRepo.getTask(taskId);
      if (!taskForAuth) {
        reply.code(404).send({ error: 'Task not found' });
        return;
      }
      if (!isTaskAuthorized(request, taskForAuth)) {
        reply.code(403).send({ error: 'Not authorized for this task' });
        return;
      }

      // Resolve state/type names if needed
      if (updates.stateId !== undefined || updates.typeId !== undefined) {
        const existingTask = await taskRepo.getTask(taskId);
        if (existingTask) {
          if (updates.stateId !== undefined) {
            updates.stateId = await resolveStateByNameOrIdOrThrow(
              existingTask.projectId,
              updates.stateId,
              projectRepo
            );
          }
          if (updates.typeId !== undefined && updates.typeId !== null) {
            const resolvedTypeId = await resolveTypeByNameOrId(
              existingTask.projectId,
              updates.typeId,
              projectRepo
            );
            if (resolvedTypeId !== undefined) {
              updates.typeId = resolvedTypeId;
            }
          }
        }
      }

      // Re-fetch task after name resolution to get authoritative state for CRDT init
      const existingTask = await taskRepo.getTask(taskId);
      if (!existingTask) {
        reply.code(404).send({ error: 'Task not found' });
        return;
      }

      // Capture SF membership before the mutation so we can compute delta after
      const prevSfMembership = await getSmartFolderMembership(
        database as SqliteDatabase,
        taskId,
        existingTask.sdId
      ).catch(() => new Map());

      // Map update fields to CRDT metadata (mirrors handleUpdateTask in task-handlers.ts)
      const crdtMeta: Parameters<NoteDoc['updateMetadata']>[0] = { modified: Date.now() };
      if (updates.stateId !== undefined) crdtMeta.stateId = updates.stateId;
      if (updates.priority !== undefined) crdtMeta.priority = updates.priority;
      if (updates.typeId !== undefined) crdtMeta.typeId = updates.typeId;
      if (updates.parentTaskId !== undefined) crdtMeta.parentTaskId = updates.parentTaskId;
      if (updates.title !== undefined) crdtMeta.title = updates.title;
      if (updates.listPosition !== undefined) crdtMeta.listPosition = updates.listPosition;
      if (updates.folderListPosition !== undefined)
        crdtMeta.folderListPosition = updates.folderListPosition;
      if (updates.folderId !== undefined) crdtMeta.folderId = updates.folderId;
      if (updates.assigneeId !== undefined) crdtMeta.assigneeId = updates.assigneeId;

      // Update CRDT before SQL — CRDT is source of truth; throws on save failure (no SQL fallback)
      await withTaskCrdt(
        handlerContext,
        existingTask,
        (noteDoc) => {
          noteDoc.updateMetadata(crdtMeta);
        },
        request.cliOriginated
      );

      // Update SQL only after CRDT save succeeds
      const task = await taskRepo.updateTask(taskId, updates);

      // Broadcast event
      emitLocalEvent(
        'task.modified',
        { type: 'task', id: task.id },
        {
          title: updates.title,
          projectId: task.projectId,
          folderId: updates.folderId,
        }
      );
      // Broadcast to renderer via Electron IPC
      broadcastToAll('task:updated', { task, projectId: task.projectId, updates });
      if (updates.stateId !== undefined) {
        broadcastToAll('task:stateChanged', {
          task,
          projectId: task.projectId,
          newStateId: updates.stateId,
        });
      }

      // Evaluate notification rules for this CLI-originated transition (best-effort)
      await dispatchTaskNotifications({
        ruleRepo: (database as SqliteDatabase).getNotificationRuleRepository(),
        logger: handlerContext.logger,
        emitEvent: emitLocalEvent,
        errorContext: '[CLI] Failed to evaluate notification rules',
        evaluate: { taskId: task.id, beforeTask: existingTask, afterTask: task, origin: 'cli' },
      });

      // Emit smart folder membership delta events (best-effort)
      const ctx1314 = handlerContext;
      if (ctx1314) {
        getSmartFolderMembership(database as SqliteDatabase, task.id, existingTask.sdId)
          .then((nextSfMembership) => {
            emitSmartFolderMembershipDelta(
              ctx1314,
              task.id,
              'task',
              existingTask.sdId,
              prevSfMembership,
              nextSfMembership
            );
          })
          .catch(() => {
            /* best-effort */
          });
      }

      return formatOneSingleTask(task);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // List attachments for a task
  fastify.get<{
    Params: { taskId: string };
  }>('/cli/tasks/:taskId/attachments', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { taskId } = request.params;
    const { database, crdtManager } = handlerContext;
    const taskRepo = (database as SqliteDatabase).getTaskRepository();

    const task = await taskRepo.getTask(taskId);
    if (!task) {
      reply.code(404).send({ error: 'Task not found' });
      return;
    }

    if (!isTaskAuthorized(request, task)) {
      reply.code(403).send({ error: 'Not authorized for this task' });
      return;
    }

    try {
      const { storageManager } = handlerContext;

      // Extract content-anchored attachments from CRDT
      await crdtManager.loadNote(taskId, task.sdId, true);
      let contentAttachments: ReturnType<typeof extractAttachmentsFromProsemirror> = [];
      try {
        const doc = crdtManager.getDocument(taskId);
        if (doc) {
          const contentFragment = doc.getXmlFragment('content');
          const jsonContent = xmlFragmentToJson(contentFragment);
          contentAttachments = extractAttachmentsFromProsemirror(jsonContent);
        }
      } finally {
        await crdtManager.unloadNote(taskId);
      }

      const contentIdSet = new Set(contentAttachments.map((a) => a.attachmentId));
      const db = database as SqliteDatabase;

      const enrichedContent: AttachmentListItem[] = await Promise.all(
        contentAttachments.map(async (att) => {
          const record = await db.getAttachment(att.attachmentId);
          const filename = record?.filename ?? att.attachmentId;
          const mimeType =
            record?.mimeType ?? ('alt' in att ? 'image/png' : 'application/octet-stream');
          return {
            ...att,
            anchored: true as const,
            markdownRef: buildAttachmentMarkdownRef(filename, mimeType, att.attachmentId),
          };
        })
      );

      const diskItems = storageManager
        ? await scanDiskAttachments(storageManager.getSDPath(task.sdId), 'task', taskId)
        : [];

      const unanchored: AttachmentListItem[] = diskItems
        .filter((d) => !contentIdSet.has(d.attachmentId))
        .map((d) => ({
          type: d.mimeType.startsWith('image/')
            ? 'image'
            : d.mimeType === 'application/pdf'
              ? 'pdf'
              : d.mimeType.startsWith('video/')
                ? 'video'
                : 'file',
          attachmentId: d.attachmentId,
          filename: d.filename,
          mimeType: d.mimeType,
          anchored: false as const,
          markdownRef: buildAttachmentMarkdownRef(d.filename, d.mimeType, d.attachmentId),
        }));

      return { attachments: [...enrichedContent, ...unanchored] };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Download attachment for a task
  fastify.get<{
    Params: { taskId: string; attachmentId: string };
  }>('/cli/tasks/:taskId/attachments/:attachmentId', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { taskId, attachmentId } = request.params;
    const { database, storageManager } = handlerContext;
    const taskRepo = (database as SqliteDatabase).getTaskRepository();

    const task = await taskRepo.getTask(taskId);
    if (!task) {
      reply.code(404).send({ error: 'Task not found' });
      return;
    }

    if (!isTaskAuthorized(request, task)) {
      reply.code(403).send({ error: 'Not authorized for this task' });
      return;
    }

    try {
      const sdPath = storageManager.getSDPath(task.sdId);
      const shardedRel = getShardedPath('tasks', taskId);
      const attachmentsDir = path.join(sdPath, shardedRel, 'attachments');

      let filePath: string | null = null;
      let mimeType = 'application/octet-stream';

      const db = database as SqliteDatabase;
      const attachmentRecord = await db.getAttachment(attachmentId);
      if (attachmentRecord) {
        const ext = attachmentRecord.mimeType
          ? (attachmentRecord.mimeType.split('/').pop() ?? '')
          : '';
        const candidate = path.join(attachmentsDir, `${attachmentId}.${ext}`);
        if (fs.existsSync(candidate)) {
          filePath = candidate;
          mimeType = attachmentRecord.mimeType ?? 'application/octet-stream';
        }
      }

      if (!filePath && fs.existsSync(attachmentsDir)) {
        const entries = fs.readdirSync(attachmentsDir);
        const match = entries.find(
          (f) => f.startsWith(attachmentId + '.') && !f.endsWith('.meta.json')
        );
        if (match) {
          filePath = path.join(attachmentsDir, match);
          const ext = path.extname(match).slice(1);
          mimeType = getMimeTypeFromExtension(ext) ?? 'application/octet-stream';
        }
      }

      if (!filePath) {
        reply.code(404).send({ error: 'Attachment not found' });
        return;
      }

      const data = Buffer.from(await getSdFileSystem().readFile(filePath));
      reply.header('Content-Type', mimeType);
      reply.header('Content-Length', data.length);
      reply.send(data);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Upload attachment for a task
  assertMutatingEndpointInRegistry('POST', '/cli/tasks/:taskId/attachments');
  fastify.post<{
    Params: { taskId: string };
    Body: { filename?: string; mimeType?: string; data?: string };
  }>('/cli/tasks/:taskId/attachments', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { taskId } = request.params;
    const { filename, mimeType, data: base64Data } = request.body ?? {};

    if (!filename) {
      reply.code(400).send({ error: 'filename is required' });
      return;
    }
    if (!base64Data) {
      reply.code(400).send({ error: 'data is required' });
      return;
    }

    const ext = path.extname(filename).toLowerCase();
    if (isBlockedExtension(ext)) {
      reply.code(400).send({ error: `Blocked file type: ${ext}` });
      return;
    }

    try {
      const { database } = handlerContext;
      const taskRepo = (database as SqliteDatabase).getTaskRepository();
      const task = await taskRepo.getTask(taskId);
      if (!task) {
        reply.code(404).send({ error: 'Task not found' });
        return;
      }

      const fileData = Buffer.from(base64Data, 'base64');
      if (await rejectIfOverMaxFileSize(fileData, reply)) return;
      const tmpDir = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'nc-attach-'));
      const tmpFile = path.join(tmpDir, filename);
      try {
        // eslint-disable-next-line no-restricted-syntax -- temp file outside any SD
        await fsPromises.writeFile(tmpFile, fileData);
        const storage = new FileAttachmentStorage(database);
        const result = await storage.storeFile({
          itemType: 'task',
          itemId: taskId,
          sdId: task.sdId,
          filePath: tmpFile,
          mimeType: mimeType ?? 'application/octet-stream',
        });
        return {
          attachmentId: result.attachmentId,
          filename: result.filename,
          mimeType: result.mimeType,
          size: result.size,
          sdId: task.sdId,
        };
      } finally {
        await fsPromises.rm(tmpDir, { recursive: true, force: true });
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Delete task
  assertMutatingEndpointInRegistry('DELETE', '/cli/tasks/:taskId');
  fastify.delete<{
    Params: { taskId: string };
  }>('/cli/tasks/:taskId', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { taskId } = request.params;

    try {
      const { database, broadcastToAll } = handlerContext;
      const taskRepo = (database as SqliteDatabase).getTaskRepository();

      // Get task before deleting (for broadcast)
      const task = await taskRepo.getTask(taskId);
      if (!task) {
        reply.code(404).send({ error: 'Task not found' });
        return;
      }

      if (!isTaskAuthorized(request, task)) {
        reply.code(403).send({ error: 'Not authorized for this task' });
        return;
      }

      // Capture SF membership BEFORE deletion (after deletion the task won't appear in queries)
      const prevSfMembership = await getSmartFolderMembership(
        database as SqliteDatabase,
        taskId,
        task.sdId
      ).catch(() => new Map());

      // Mark deleted in CRDT before SQL — CRDT is source of truth
      await withTaskCrdt(
        handlerContext,
        task,
        (noteDoc) => {
          noteDoc.markDeleted();
        },
        request.cliOriginated
      );

      // Delete task (soft delete)
      await taskRepo.deleteTask(taskId);

      emitLocalEvent(
        'task.deleted',
        { type: 'task', id: taskId },
        {
          projectId: task.projectId,
          folderId: task.folderId,
        }
      );
      broadcastToAll('task.deleted', { taskId, projectId: task.projectId });

      // Emit SF unmatched events (task is now deleted, next membership = empty)
      emitSmartFolderMembershipDelta(
        handlerContext,
        taskId,
        'task',
        task.sdId,
        prevSfMembership,
        new Map()
      );

      return { success: true };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Move task to a different project
  assertMutatingEndpointInRegistry('POST', '/cli/tasks/:taskId/move-to-project');
  fastify.post<{
    Params: { taskId: string };
    Body: {
      targetProjectSlugPrefix: string;
      moveToDefaultFolder?: boolean;
      stateId?: string;
      typeId?: string | null;
      /** Confirms moving encrypted content into an unencrypted storage directory */
      confirmPlaintext?: boolean;
    };
  }>('/cli/tasks/:taskId/move-to-project', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { taskId } = request.params;
    const {
      targetProjectSlugPrefix,
      moveToDefaultFolder = false,
      stateId,
      typeId,
      confirmPlaintext = false,
    } = request.body;

    if (!targetProjectSlugPrefix) {
      reply.code(400).send({ error: 'targetProjectSlugPrefix is required' });
      return;
    }

    try {
      const { database, broadcastToAll } = handlerContext;
      const taskRepo = (database as SqliteDatabase).getTaskRepository();
      const projectRepo = (database as SqliteDatabase).getProjectRepository();

      // Check source task exists and is authorized
      const existingTask = await taskRepo.getTask(taskId);
      if (!existingTask) {
        reply.code(404).send({ error: 'Task not found' });
        return;
      }
      if (!isTaskAuthorized(request, existingTask)) {
        reply.code(403).send({ error: 'Not authorized for this task' });
        return;
      }

      // Resolve target project by slug prefix
      const projects = await projectRepo.listProjects();
      const targetProject = projects.find(
        (p: ProjectCache) => p.slugPrefix === targetProjectSlugPrefix
      );
      if (!targetProject) {
        reply.code(404).send({ error: `Project not found: ${targetProjectSlugPrefix}` });
        return;
      }

      // Check target project is authorized
      if (!isProjectAuthorized(request, targetProject.id)) {
        reply.code(403).send({ error: `Not authorized for project: ${targetProjectSlugPrefix}` });
        return;
      }

      const oldProjectId = existingTask.projectId;
      const isCrossSD = existingTask.sdId !== targetProject.sdId;

      // Resolve --state and --type overrides against the target project.
      // This lets callers explicitly specify state/type when they know the name match
      // won't work (e.g., source has "In Progress", target has "Doing").
      const overrides: { stateId?: string; typeId?: string | null } = {};
      if (stateId !== undefined) {
        overrides.stateId = await resolveStateByNameOrIdOrThrow(
          targetProject.id,
          stateId,
          projectRepo
        );
      }
      if (typeId !== undefined) {
        if (typeId === null) {
          overrides.typeId = null;
        } else {
          const resolvedTypeId = await resolveTypeByNameOrId(targetProject.id, typeId, projectRepo);
          overrides.typeId = resolvedTypeId !== undefined ? resolvedTypeId : typeId;
        }
      }

      if (isCrossSD) {
        // Cross-SD move: CRDT files must be migrated to the target SD
        const fsp = await import('fs/promises');
        const { getDeletionLogger, crdtManager } = handlerContext;

        const migrationService = new CrdtMigrationService(
          copySdDir,
          writeSdTextFile,
          (filePath) =>
            fsp.access(filePath).then(
              () => true,
              () => false
            ),
          async (sdId) => {
            const sd = await database.getStorageDir(sdId);
            return sd?.path ?? null;
          },
          crdtManager,
          (sdId) => (getDeletionLogger ? getDeletionLogger(sdId) : undefined)
        );

        const newTaskId = generateBase32Id();

        await migrationService.migrate({
          confirmPlaintext,
          itemType: 'task',
          itemId: existingTask.id,
          newItemId: newTaskId,
          sourceSdId: existingTask.sdId,
          targetSdId: targetProject.sdId,
          targetFolderId: null,
          projectId: targetProject.id, // Update Y's CRDT so other instances can import it correctly
        });

        const newTask = await taskRepo.moveTaskToProjectCrossSD(
          existingTask.id,
          newTaskId,
          targetProject.id,
          overrides
        );

        // Update X's title to "[Moved] <title>" on the local instance.
        const movedTitle = `[Moved] ${existingTask.title}`;
        const existingNote = await database.getNote(existingTask.id);
        if (existingNote) {
          await database.upsertNote({
            ...existingNote,
            title: movedTitle,
            deleted: true,
            modified: Date.now(),
          });
        }

        // Collect CRDT link items BEFORE SQL rewrite: rewriteTaskReferencesForMove
        // updates note_task_links to point to newTaskId, so querying by oldTaskId
        // afterwards would return nothing.
        const crdtLinkItems = await collectCrdtLinkItems(
          existingTask.id,
          database as SqliteDatabase
        );

        // Rewrite all SQL-layer references from X to Y.
        await rewriteTaskReferencesForMove(existingTask.id, newTaskId, database);

        // Rewrite CRDT content for notes and task bodies that link to the old task ID.
        await rewriteTaskLinksInCrdts(
          crdtLinkItems,
          existingTask.id,
          newTaskId,
          crdtManager,
          handlerContext.logger
        );

        emitLocalEvent(
          'task.deleted',
          { type: 'task', id: existingTask.id },
          { projectId: oldProjectId }
        );
        broadcastToAll('task.deleted', { taskId: existingTask.id });
        emitLocalEvent(
          'task.modified',
          { type: 'task', id: newTask.id },
          { projectId: targetProject.id }
        );
        // Broadcast to renderer via Electron IPC
        broadcastToAll('task:movedToProject', {
          task: newTask,
          oldProjectId,
          newProjectId: targetProject.id,
        });
        broadcastToAll('task:updated', {
          task: newTask,
          projectId: newTask.projectId,
          updates: {},
        });

        return formatOneSingleTask(newTask);
      }

      // Perform the SQL move with CLI-appropriate options:
      // - preserve parent (cross-project parent refs allowed)
      // - preserve folder by default (move to default folder only if explicitly requested)
      const { task: movedTask, affectedChildIds } = await taskRepo.moveTaskToProject(
        taskId,
        targetProject.id,
        overrides,
        { preserveParent: true, preserveFolder: !moveToDefaultFolder }
      );

      // Update CRDT — CRDT is source of truth, must happen before broadcast.
      // We update project/state/type/folder but do NOT set parentTaskId (preserve it).
      await withTaskCrdt(
        handlerContext,
        existingTask,
        (noteDoc) => {
          noteDoc.updateMetadata({
            projectId: targetProject.id,
            stateId: movedTask.stateId,
            typeId: movedTask.typeId,
            folderId: movedTask.folderId,
            boardPositions: null,
            listPosition: null,
            folderListPosition: null,

            assigneeId: null,
            modified: Date.now(),
          });
        },
        request.cliOriginated
      );

      // Broadcast events
      emitLocalEvent(
        'task.modified',
        { type: 'task', id: movedTask.id },
        { projectId: targetProject.id }
      );
      // Broadcast to renderer via Electron IPC
      broadcastToAll('task:movedToProject', {
        task: movedTask,
        oldProjectId,
        newProjectId: targetProject.id,
      });
      broadcastToAll('task:updated', {
        task: movedTask,
        projectId: movedTask.projectId,
        updates: {},
      });

      // Broadcast to any affected children (none expected with preserveParent=true)
      if (affectedChildIds.length > 0) {
        const childTasks = await taskRepo.getTasks(affectedChildIds);
        for (const childTask of childTasks) {
          emitLocalEvent(
            'task.modified',
            { type: 'task', id: childTask.id },
            { projectId: childTask.projectId }
          );
          broadcastToAll('task:updated', { task: childTask, projectId: childTask.projectId });
        }
      }

      return formatOneSingleTask(movedTask);
    } catch (error: unknown) {
      if (replyPlaintextRefusal(error, reply)) return;
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Update task content
  assertMutatingEndpointInRegistry('PUT', '/cli/tasks/:taskId/content');
  fastify.put<{
    Params: { taskId: string };
    Body: { content: string; format?: 'text' | 'markdown' | 'json'; replace?: boolean };
  }>('/cli/tasks/:taskId/content', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { taskId } = request.params;
    const { content, format = 'text', replace = false } = request.body;

    if (content === undefined || typeof content !== 'string') {
      reply.code(400).send({ error: 'Content is required' });
      return;
    }

    try {
      const { database, crdtManager, broadcastToAll } = handlerContext;
      const db = database as SqliteDatabase;
      const taskRepo = db.getTaskRepository();

      // Verify task exists
      const task = await taskRepo.getTask(taskId);
      if (!task) {
        reply.code(404).send({ error: 'Task not found' });
        return;
      }

      if (!isTaskAuthorized(request, task)) {
        reply.code(403).send({ error: 'Not authorized for this task' });
        return;
      }

      // Load the task CRDT
      await crdtManager.loadNote(taskId, task.sdId, true);
      let fullText: string;
      let preview: string;
      try {
        let doc = crdtManager.getDocument(taskId);

        if (!doc) {
          reply.code(500).send({ error: 'Failed to load task document' });
          return;
        }

        const resolved = await resolveLiveDocForEdit(taskId, task.sdId, 'task', doc);
        if (!resolved.ok) {
          reply.code(resolved.status).send(resolved.body);
          return;
        }
        doc = resolved.doc;

        // Parse new content to ProseMirror nodes (outside transaction)
        const contentFragment = doc.getXmlFragment('content');
        let taskNewNodes: ProseMirrorNode[];

        if (format === 'markdown') {
          const scannedContent = await scanAndLinkTicketSlugsForCli(content, db);
          const parsedTaskDoc = markdownToProsemirror(scannedContent);
          const missingIds = await validateContentAttachments(parsedTaskDoc, db);
          if (missingIds.length > 0) {
            reply.code(400).send({
              error:
                'Missing attachments: content references attachment IDs not found in the database',
              context: missingIds.join(', '),
            });
            return;
          }
          await resolveAttachmentImages(parsedTaskDoc, 'task', taskId, db);
          taskNewNodes = parsedTaskDoc.content ?? [];
        } else if (format === 'json') {
          let prosemirrorDoc: ProseMirrorNode;
          try {
            prosemirrorDoc = JSON.parse(content) as ProseMirrorNode;
          } catch {
            reply.code(400).send({ error: 'Invalid JSON content' });
            return;
          }
          const missingIds = await validateContentAttachments(prosemirrorDoc, db);
          if (missingIds.length > 0) {
            reply.code(400).send({
              error:
                'Missing attachments: content references attachment IDs not found in the database',
              context: missingIds.join(', '),
            });
            return;
          }
          taskNewNodes = prosemirrorDoc.content ?? [];
        } else {
          // text: one paragraph per non-empty line (preserves existing task text behaviour)
          if (content.trim().length > 0) {
            taskNewNodes = content.split('\n').map((line) => ({
              type: 'paragraph',
              content: line.length > 0 ? [{ type: 'text', text: line }] : [],
            }));
          } else {
            taskNewNodes = [{ type: 'paragraph' }];
          }
        }

        if (replace) {
          // Full replacement: clear and re-insert
          prosemirrorJsonToYXmlFragment({ type: 'doc', content: taskNewNodes }, contentFragment);
        } else {
          // Surgical update: preserve unchanged block identities and comment anchors
          applySurgicalContentUpdate(contentFragment, taskNewNodes);
        }

        fullText = extractTextFromFragment(contentFragment);
        preview = fullText.substring(0, 200);
      } finally {
        await crdtManager.unloadNote(taskId);
      }

      // Update the SQL cache: content_text, content_preview, and modified
      const now = Date.now();
      await db
        .getAdapter()
        .exec('UPDATE notes SET content_text = ?, content_preview = ?, modified = ? WHERE id = ?', [
          fullText,
          preview,
          now,
          taskId,
        ]);

      // Sync tags, links, and task-links. Non-fatal: a sync failure must not
      // break the content update that the client is waiting on.
      try {
        await syncNoteIndexes(database, taskId, fullText);
      } catch (err) {
        console.error(`[CLI Server] Failed to sync note indexes for task ${taskId}:`, err);
      }

      // Broadcast event (re-fetch updated task; skip broadcast if task not found)
      const updatedTask = await taskRepo.getTask(taskId);
      if (updatedTask) {
        emitLocalEvent(
          'task.modified',
          { type: 'task', id: updatedTask.id },
          { projectId: updatedTask.projectId }
        );
        // Broadcast to renderer via Electron IPC
        broadcastToAll('task:updated', {
          task: updatedTask,
          projectId: updatedTask.projectId,
          updates: { content },
        });
      }

      return { success: true };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // List tasks
  fastify.get<{
    Querystring: {
      projectId?: string;
      projectSlugPrefix?: string;
      state?: string;
      priority?: string;
      type?: string;
      folder?: string;
      parentTaskId?: string;
      limit?: string;
      offset?: string;
      assignee?: string | string[];
      unassigned?: string;
    };
  }>('/cli/tasks', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const {
      projectSlugPrefix,
      state,
      priority,
      type,
      folder,
      parentTaskId,
      limit,
      offset,
      assignee,
      unassigned,
    } = request.query;

    try {
      const { database } = handlerContext;
      const taskRepo = (database as SqliteDatabase).getTaskRepository();
      const projectRepo = (database as SqliteDatabase).getProjectRepository();

      let projectId: string | undefined;
      if (projectSlugPrefix) {
        const projects = await projectRepo.listProjects();
        const project = projects.find(
          (p) => p.slugPrefix.toLowerCase() === projectSlugPrefix.toLowerCase()
        );
        if (project) {
          projectId = project.id;
        } else {
          reply.code(404).send({ error: `Project not found: ${projectSlugPrefix}` });
          return;
        }
      }

      // Build filter object conditionally to satisfy exactOptionalPropertyTypes
      const filter: TaskFilter = {};

      if (projectId !== undefined) {
        filter.projectId = projectId;
      }

      if (state !== undefined) {
        if (projectId === undefined) {
          reply.code(400).send({ error: '--state requires --project to be specified' });
          return;
        }
        filter.stateId = await resolveStateByNameOrIdOrThrow(projectId, state, projectRepo);
      }

      if (priority) {
        const num = parseInt(priority);
        if (num >= 1 && num <= 5) {
          filter.priority = num as TaskPriority;
        }
      }

      if (type !== undefined && projectId !== undefined) {
        const resolvedTypeId = await resolveTypeByNameOrId(projectId, type, projectRepo);
        if (resolvedTypeId !== undefined) {
          filter.typeId = resolvedTypeId;
        } else {
          filter.typeId = type;
        }
      } else if (type !== undefined) {
        filter.typeId = type;
      }

      if (folder !== undefined) {
        filter.folderId = folder;
      }

      if (parentTaskId !== undefined) {
        filter.parentTaskId = parentTaskId;
      }

      if (unassigned === 'true' || unassigned === '1') {
        filter.unassigned = true;
      } else if (assignee !== undefined) {
        const ids = Array.isArray(assignee) ? assignee : [assignee];
        if (ids.length > 0) {
          filter.assigneeIds = ids;
        }
      }

      const tasks = await taskRepo.listTasks(filter);
      const authorizedTasks = tasks.filter((t) => isTaskAuthorized(request, t));
      const limitNum = limit ? parseInt(limit) : undefined;
      const offsetNum = offset ? parseInt(offset) : 0;
      const pagedTasks = limitNum
        ? authorizedTasks.slice(offsetNum, offsetNum + limitNum)
        : authorizedTasks.slice(offsetNum);

      return formatTasksForCLI(pagedTasks);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Search tasks
  fastify.get<{
    Querystring: {
      q: string;
      projectSlugPrefix?: string;
      state?: string;
      priority?: string;
      limit?: string;
    };
  }>('/cli/tasks/search', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { q: query, projectSlugPrefix, state, priority, limit } = request.query;

    if (!query) {
      reply.code(400).send({ error: 'Query parameter "q" is required' });
      return;
    }

    try {
      const { database } = handlerContext;
      const taskRepo = (database as SqliteDatabase).getTaskRepository();
      const projectRepo = (database as SqliteDatabase).getProjectRepository();

      // Build filter
      const filter: TaskFilter = {};

      let projectId: string | undefined;
      if (projectSlugPrefix) {
        const projects = await projectRepo.listProjects();
        const project = projects.find(
          (p) => p.slugPrefix.toLowerCase() === projectSlugPrefix.toLowerCase()
        );
        if (project) {
          projectId = project.id;
          filter.projectId = project.id;
        } else {
          reply.code(404).send({ error: `Project not found: ${projectSlugPrefix}` });
          return;
        }
      }

      if (state !== undefined) {
        if (projectId === undefined) {
          reply.code(400).send({ error: '--state requires --project to be specified' });
          return;
        }
        filter.stateId = await resolveStateByNameOrIdOrThrow(projectId, state, projectRepo);
      }

      if (priority) {
        const num = parseInt(priority);
        if (num >= 1 && num <= 5) {
          filter.priority = num as TaskPriority;
        }
      }

      const tasks = await taskRepo.searchTasks(query, filter);
      const authorizedTasks = tasks.filter((t) => isTaskAuthorized(request, t));
      const limitNum = limit ? parseInt(limit) : undefined;
      const limitedTasks = limitNum ? authorizedTasks.slice(0, limitNum) : authorizedTasks;

      return formatTasksForCLI(limitedTasks);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Get ready tasks (tasks ready to work on)
  fastify.get<{
    Querystring: {
      projectSlugPrefix?: string;
      priority?: string;
      limit?: string;
    };
  }>('/cli/tasks/ready', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { projectSlugPrefix, priority, limit } = request.query;

    try {
      const { database } = handlerContext;
      const taskRepo = (database as SqliteDatabase).getTaskRepository();
      const projectRepo = (database as SqliteDatabase).getProjectRepository();

      // Build filter
      const filter: TaskFilter = {};

      if (projectSlugPrefix) {
        const projects = await projectRepo.listProjects();
        const project = projects.find(
          (p) => p.slugPrefix.toLowerCase() === projectSlugPrefix.toLowerCase()
        );
        if (project) {
          filter.projectId = project.id;
        } else {
          reply.code(404).send({ error: `Project not found: ${projectSlugPrefix}` });
          return;
        }
      }

      if (priority) {
        const num = parseInt(priority);
        if (num >= 1 && num <= 5) {
          filter.priority = num as TaskPriority;
        }
      }

      const tasks = await taskRepo.getReadyTasks(filter);
      const authorizedTasks = tasks.filter((t) => isTaskAuthorized(request, t));
      const limitNum = limit ? parseInt(limit) : undefined;
      const limitedTasks = limitNum ? authorizedTasks.slice(0, limitNum) : authorizedTasks;

      return formatTasksForCLI(limitedTasks);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Get comments for a task
  fastify.get<{
    Params: { taskId: string };
    Querystring: { fields?: string };
  }>('/cli/tasks/:taskId/comments', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { taskId } = request.params;
    const fieldSelection = resolveCommentFields(request.query.fields);
    if (!fieldSelection.ok) {
      reply.code(400).send({ error: fieldSelection.error });
      return;
    }

    try {
      const { database } = handlerContext;
      const db = database as SqliteDatabase;
      const taskRepo = db.getTaskRepository();

      // Verify task exists
      const task = await taskRepo.getTask(taskId);
      if (!task) {
        reply.code(404).send({ error: 'Task not found' });
        return;
      }

      if (!isTaskAuthorized(request, task)) {
        reply.code(403).send({ error: 'Not authorized for this task' });
        return;
      }

      // Get comment threads for the task (tasks use their note ID)
      const threads = await db.getCommentThreadsForNote(taskId);

      // Get replies for each thread
      const threadsWithReplies = await Promise.all(
        threads.map(async (thread: CommentThreadCache) => {
          const replies: CommentReplyCache[] = await db.getRepliesForThread(thread.id);
          return projectCommentThread(thread, replies, fieldSelection.includeContentJson);
        })
      );

      return threadsWithReplies;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Create a comment on a task
  assertMutatingEndpointInRegistry('POST', '/cli/tasks/:taskId/comments');
  fastify.post<{
    Params: { taskId: string };
    Body: { content: string; format?: string; authorName?: string };
  }>('/cli/tasks/:taskId/comments', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { taskId } = request.params;
    const { content, format, authorName: bodyAuthorName } = request.body;

    if (!content || typeof content !== 'string' || content.trim().length === 0) {
      reply.code(400).send({ error: 'Comment content is required' });
      return;
    }
    const parsedContent = await parseCommentInput(
      content,
      format,
      handlerContext.database as SqliteDatabase
    );
    if (!parsedContent.ok) {
      reply.code(400).send({ error: parsedContent.error });
      return;
    }

    try {
      const { database, crdtManager, broadcastToAll, profileId } = handlerContext;
      const db = database as SqliteDatabase;
      const taskRepo = db.getTaskRepository();

      // Verify task exists
      const task = await taskRepo.getTask(taskId);
      if (!task) {
        reply.code(404).send({ error: 'Task not found' });
        return;
      }

      if (!isTaskAuthorized(request, task)) {
        reply.code(403).send({ error: 'Not authorized for this task' });
        return;
      }

      // Get current user info for comment authorship; body authorName takes precedence
      const username = bodyAuthorName ?? (await db.getState('username')) ?? 'CLI User';
      const handle = bodyAuthorName
        ? deriveHandle(bodyAuthorName)
        : ((await db.getState('user_handle')) ?? 'cli');

      // Load the task CRDT
      await crdtManager.loadNote(taskId, task.sdId, true);
      try {
        const noteDoc = crdtManager.getNoteDoc(taskId);

        if (!noteDoc) {
          reply.code(500).send({ error: 'Failed to load task document' });
          return;
        }

        // Create the comment thread
        const now = Date.now();
        const threadData = {
          noteId: taskId,
          anchorStart: new Uint8Array(0), // Tasks don't have text anchors
          anchorEnd: new Uint8Array(0),
          originalText: '', // No anchored text for task comments
          authorId: profileId,
          authorName: username,
          authorHandle: handle,
          content: '',
          contentJson: parsedContent.contentJson,
          created: now,
          modified: now,
          resolved: false,
        };

        const threadId = noteDoc.addCommentThread(threadData);

        // Update database cache
        const createdThread = noteDoc.getCommentThread(threadId);
        if (createdThread) {
          await db.upsertCommentThread(threadToCache(createdThread));
        }

        // Broadcast the update
        emitLocalEvent(
          'comment.thread_added',
          { type: 'task', id: taskId },
          { itemId: taskId, threadId }
        );
        broadcastToAll('comment.thread_added', taskId, threadId);
        await notifyTaskCommentCountChanged(taskRepo, taskId, broadcastToAll);

        return {
          success: true,
          threadId,
          thread: createdThread,
        };
      } finally {
        await crdtManager.unloadNote(taskId);
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Reply to a comment on a task
  assertMutatingEndpointInRegistry('POST', '/cli/tasks/:taskId/comments/:threadId/replies');
  fastify.post<{
    Params: { taskId: string; threadId: string };
    Body: { content: string; format?: string; authorName?: string };
  }>('/cli/tasks/:taskId/comments/:threadId/replies', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { taskId, threadId } = request.params;
    const { content, format, authorName: bodyAuthorName } = request.body;

    if (!content || typeof content !== 'string' || content.trim().length === 0) {
      reply.code(400).send({ error: 'Reply content is required' });
      return;
    }
    const parsedContent = await parseCommentInput(
      content,
      format,
      handlerContext.database as SqliteDatabase
    );
    if (!parsedContent.ok) {
      reply.code(400).send({ error: parsedContent.error });
      return;
    }

    try {
      const { database, crdtManager, broadcastToAll, profileId } = handlerContext;
      const db = database as SqliteDatabase;
      const taskRepo = db.getTaskRepository();

      // Verify task exists
      const task = await taskRepo.getTask(taskId);
      if (!task) {
        reply.code(404).send({ error: 'Task not found' });
        return;
      }

      if (!isTaskAuthorized(request, task)) {
        reply.code(403).send({ error: 'Not authorized for this task' });
        return;
      }

      // Get current user info for reply authorship; body authorName takes precedence
      const username = bodyAuthorName ?? (await db.getState('username')) ?? 'CLI User';
      const handle = bodyAuthorName
        ? deriveHandle(bodyAuthorName)
        : ((await db.getState('user_handle')) ?? 'cli');

      // Load the task CRDT
      await crdtManager.loadNote(taskId, task.sdId, true);
      try {
        const noteDoc = crdtManager.getNoteDoc(taskId);

        if (!noteDoc) {
          reply.code(500).send({ error: 'Failed to load task document' });
          return;
        }

        // Verify thread exists
        const thread = noteDoc.getCommentThread(threadId);
        if (!thread) {
          reply.code(404).send({ error: 'Comment thread not found' });
          return;
        }

        // Create the reply
        const now = Date.now();
        const replyData = {
          threadId,
          authorId: profileId,
          authorName: username,
          authorHandle: handle,
          content: '',
          contentJson: parsedContent.contentJson,
          created: now,
          modified: now,
        };

        const replyId = noteDoc.addReply(threadId, replyData);

        // Update database cache
        const createdReply = noteDoc.getReplies(threadId).find((r) => r.id === replyId);
        if (createdReply) {
          await db.upsertCommentReply(replyToCache(createdReply));
        }

        // Broadcast the update
        emitLocalEvent(
          'comment.reply_added',
          { type: 'task', id: taskId },
          { itemId: taskId, threadId, replyId }
        );
        broadcastToAll('comment.reply_added', taskId, threadId, replyId);

        return {
          success: true,
          replyId,
          reply: createdReply,
        };
      } finally {
        await crdtManager.unloadNote(taskId);
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Get child tasks
  fastify.get<{
    Params: { taskId: string };
  }>('/cli/tasks/:taskId/children', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { taskId } = request.params;

    try {
      const { database } = handlerContext;
      const taskRepo = (database as SqliteDatabase).getTaskRepository();

      const task = await taskRepo.getTask(taskId);
      if (!task) {
        reply.code(404).send({ error: 'Task not found' });
        return;
      }
      if (!isTaskAuthorized(request, task)) {
        reply.code(403).send({ error: 'Not authorized for this task' });
        return;
      }

      const children = await taskRepo.getChildTasks(taskId);

      return formatTasksForCLI(children);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Get blocking tasks
  fastify.get<{
    Params: { taskId: string };
  }>('/cli/tasks/:taskId/blockers', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { taskId } = request.params;

    try {
      const { database } = handlerContext;
      const taskRepo = (database as SqliteDatabase).getTaskRepository();

      const task = await taskRepo.getTask(taskId);
      if (!task) {
        reply.code(404).send({ error: 'Task not found' });
        return;
      }
      if (!isTaskAuthorized(request, task)) {
        reply.code(403).send({ error: 'Not authorized for this task' });
        return;
      }

      const blockers = await taskRepo.getBlockingTasks(taskId);

      return formatTasksForCLI(blockers);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Add blocking relationship
  assertMutatingEndpointInRegistry('POST', '/cli/tasks/:taskId/blockers');
  fastify.post<{
    Params: { taskId: string };
    Body: { blockingTaskId: string };
  }>('/cli/tasks/:taskId/blockers', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { taskId } = request.params;
    const { blockingTaskId } = request.body;

    try {
      const { database, broadcastToAll } = handlerContext;
      const taskRepo = (database as SqliteDatabase).getTaskRepository();

      const task = await taskRepo.getTask(taskId);
      if (!task) {
        reply.code(404).send({ error: 'Task not found' });
        return;
      }
      if (!isTaskAuthorized(request, task)) {
        reply.code(403).send({ error: 'Not authorized for this task' });
        return;
      }

      // Record blocker in CRDT before SQL — CRDT is source of truth
      await withTaskCrdt(
        handlerContext,
        task,
        (noteDoc) => {
          noteDoc.addBlocker(blockingTaskId);
        },
        request.cliOriginated
      );

      const warning = await taskRepo.addBlockingTask(taskId, blockingTaskId);

      emitLocalEvent('task.modified', { type: 'task', id: taskId }, { projectId: task.projectId });
      // Broadcast to renderer via Electron IPC
      const updatedTaskAfterBlocker = await taskRepo.getTask(taskId);
      if (updatedTaskAfterBlocker) {
        broadcastToAll('task:blockerAdded', {
          taskId,
          blockerTaskId: blockingTaskId,
          task: updatedTaskAfterBlocker,
        });
        broadcastToAll('task:updated', {
          task: updatedTaskAfterBlocker,
          projectId: updatedTaskAfterBlocker.projectId,
          updates: {},
        });
      }

      return { success: true, warning };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Remove blocking relationship
  assertMutatingEndpointInRegistry('DELETE', '/cli/tasks/:taskId/blockers/:blockerId');
  fastify.delete<{
    Params: { taskId: string; blockerId: string };
  }>('/cli/tasks/:taskId/blockers/:blockerId', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { taskId, blockerId } = request.params;

    try {
      const { database, broadcastToAll } = handlerContext;
      const taskRepo = (database as SqliteDatabase).getTaskRepository();

      const task = await taskRepo.getTask(taskId);
      if (!task) {
        reply.code(404).send({ error: 'Task not found' });
        return;
      }
      if (!isTaskAuthorized(request, task)) {
        reply.code(403).send({ error: 'Not authorized for this task' });
        return;
      }

      // Remove blocker from CRDT before SQL — CRDT is source of truth
      await withTaskCrdt(
        handlerContext,
        task,
        (noteDoc) => {
          noteDoc.removeBlocker(blockerId);
        },
        request.cliOriginated
      );

      await taskRepo.removeBlockingTask(taskId, blockerId);

      emitLocalEvent('task.modified', { type: 'task', id: taskId }, { projectId: task.projectId });
      // Broadcast to renderer via Electron IPC
      const updatedTaskAfterBlockerRemove = await taskRepo.getTask(taskId);
      if (updatedTaskAfterBlockerRemove) {
        broadcastToAll('task:blockerRemoved', {
          taskId,
          blockerTaskId: blockerId,
          task: updatedTaskAfterBlockerRemove,
        });
        broadcastToAll('task:updated', {
          task: updatedTaskAfterBlockerRemove,
          projectId: updatedTaskAfterBlockerRemove.projectId,
          updates: {},
        });
      }

      return { success: true };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Get discovered-from tasks
  fastify.get<{
    Params: { taskId: string };
  }>('/cli/tasks/:taskId/discovered-from', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { taskId } = request.params;

    try {
      const { database } = handlerContext;
      const taskRepo = (database as SqliteDatabase).getTaskRepository();

      const task = await taskRepo.getTask(taskId);
      if (!task) {
        reply.code(404).send({ error: 'Task not found' });
        return;
      }
      if (!isTaskAuthorized(request, task)) {
        reply.code(403).send({ error: 'Not authorized for this task' });
        return;
      }

      const discoveredFromTasks = await taskRepo.getDiscoveredFromTasks(taskId);

      return formatTasksForCLI(discoveredFromTasks);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Add discovered-from relationship
  assertMutatingEndpointInRegistry('POST', '/cli/tasks/:taskId/discovered-from');
  fastify.post<{
    Params: { taskId: string };
    Body: { sourceTaskId: string };
  }>('/cli/tasks/:taskId/discovered-from', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { taskId } = request.params;
    const { sourceTaskId } = request.body;

    try {
      const { database, broadcastToAll } = handlerContext;
      const taskRepo = (database as SqliteDatabase).getTaskRepository();

      const task = await taskRepo.getTask(taskId);
      if (!task) {
        reply.code(404).send({ error: 'Task not found' });
        return;
      }
      if (!isTaskAuthorized(request, task)) {
        reply.code(403).send({ error: 'Not authorized for this task' });
        return;
      }

      // Record discovered-from in CRDT before SQL — CRDT is source of truth
      await withTaskCrdt(
        handlerContext,
        task,
        (noteDoc) => {
          noteDoc.addDiscoveredFrom(sourceTaskId);
        },
        request.cliOriginated
      );

      await taskRepo.addDiscoveredFrom(taskId, sourceTaskId);

      emitLocalEvent('task.modified', { type: 'task', id: taskId }, { projectId: task.projectId });
      // Broadcast to renderer via Electron IPC
      broadcastToAll('task:discoveredFromAdded', { taskId, sourceTaskId });

      return { success: true };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // ---------------------------------------------------------------------------
  // Task inbound links route
  // ---------------------------------------------------------------------------

  // Get all notes/tasks that contain an inbound link (backlink) to the specified task.
  // Optional ?type=all|notes|tasks to filter by source type (default: all).
  fastify.get<{
    Params: { taskId: string };
    Querystring: { type?: string };
  }>('/cli/tasks/:taskId/inbound-links', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { taskId } = request.params;
    const typeFilter = request.query.type ?? 'all';

    const db = handlerContext.database as SqliteDatabase;
    const taskRepo = db.getTaskRepository();
    const task = await taskRepo.getTask(taskId);

    if (!task) {
      reply.code(404).send({ error: 'Task not found' });
      return;
    }

    if (!isTaskAuthorized(request, task)) {
      reply.code(403).send({ error: 'Not authorized for this task' });
      return;
    }

    const all = await db.getBacklinksEnriched(taskId);
    const authorized = all.filter((b) => isNoteAuthorized(request, b));

    let backlinks = authorized;
    if (typeFilter === 'notes') {
      backlinks = authorized.filter((b) => !b.task);
    } else if (typeFilter === 'tasks') {
      backlinks = authorized.filter((b) => !!b.task);
    }

    return { backlinks };
  });

  // ---------------------------------------------------------------------------
  // Task history routes
  // ---------------------------------------------------------------------------

  // List history sessions for a task
  fastify.get<{
    Params: { taskId: string };
  }>('/cli/tasks/:taskId/history/sessions', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    const { taskId } = request.params;
    try {
      const db = handlerContext.database as SqliteDatabase;
      const task = await db.getTaskRepository().getTask(taskId);
      if (!task) {
        reply.code(404).send({ error: 'Task not found' });
        return;
      }
      if (!isTaskAuthorized(request, task)) {
        reply.code(403).send({ error: 'Not authorized for this task' });
        return;
      }
      const item = await resolveHistoryItem(handlerContext.database, taskId);
      if (!item) {
        reply.code(404).send({ error: 'Task not found' });
        return;
      }
      const sdPath = handlerContext.storageManager.getSDPath(item.sdId);
      const logsDir = getItemLogsDir(sdPath, taskId, item.isTask);
      const fsAdapter = getSdFileSystem();
      const timelineBuilder = new TimelineBuilder(fsAdapter);
      const sessions: ActivitySession[] = await timelineBuilder.buildTimeline(
        logsDir,
        await getPendingHistoryUpdates(handlerContext.database, taskId, item.isTask)
      );
      return sessions.map(toHistorySession);
    } catch (error: unknown) {
      reply.code(500).send({ error: error instanceof Error ? error.message : String(error) });
      return;
    }
  });

  // List revision tags for a task
  fastify.get<{
    Params: { taskId: string };
  }>('/cli/tasks/:taskId/history/tags', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    const { taskId } = request.params;
    try {
      const db = handlerContext.database as SqliteDatabase;
      const task = await db.getTaskRepository().getTask(taskId);
      if (!task) {
        reply.code(404).send({ error: 'Task not found' });
        return;
      }
      if (!isTaskAuthorized(request, task)) {
        reply.code(403).send({ error: 'Not authorized for this task' });
        return;
      }
      const item = await resolveHistoryItem(handlerContext.database, taskId);
      if (!item) {
        reply.code(404).send({ error: 'Task not found' });
        return;
      }
      const { crdtManager } = handlerContext;
      await crdtManager.loadNote(taskId, item.sdId, item.isTask);
      try {
        const noteDoc = crdtManager.getNoteDoc(taskId);
        if (!noteDoc) {
          reply.code(500).send({ error: 'Failed to load CRDT doc' });
          return;
        }
        const tagsDoc = new RevisionTagsDoc(noteDoc);
        const tags: RevisionTag[] = tagsDoc.getTags();
        return tags.map(toHistoryTag);
      } finally {
        await crdtManager.unloadNote(taskId);
      }
    } catch (error: unknown) {
      reply.code(500).send({ error: error instanceof Error ? error.message : String(error) });
      return;
    }
  });

  // Add a revision tag to a task
  assertMutatingEndpointInRegistry('POST', '/cli/tasks/:taskId/history/tags');
  fastify.post<{
    Params: { taskId: string };
    Body: { name: string; at?: number };
  }>('/cli/tasks/:taskId/history/tags', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    const { taskId } = request.params;
    const { name, at: atTs } = request.body;
    if (!name) {
      reply.code(400).send({ error: 'name is required' });
      return;
    }
    try {
      const db = handlerContext.database as SqliteDatabase;
      const task = await db.getTaskRepository().getTask(taskId);
      if (!task) {
        reply.code(404).send({ error: 'Task not found' });
        return;
      }
      if (!isTaskAuthorized(request, task)) {
        reply.code(403).send({ error: 'Not authorized for this task' });
        return;
      }
      const item = await resolveHistoryItem(handlerContext.database, taskId);
      if (!item) {
        reply.code(404).send({ error: 'Task not found' });
        return;
      }
      const { crdtManager, storageManager } = handlerContext;
      await crdtManager.loadNote(taskId, item.sdId, item.isTask);
      let tagId: string;
      let tags: RevisionTag[];
      try {
        const noteDoc = crdtManager.getNoteDoc(taskId);
        if (!noteDoc) {
          reply.code(500).send({ error: 'Failed to load CRDT doc' });
          return;
        }

        let stateVector: Uint8Array;
        if (atTs !== undefined) {
          const sdPath = storageManager.getSDPath(item.sdId);
          const logsDir = getItemLogsDir(sdPath, taskId, item.isTask);
          const historicalDoc = await buildHistoricalDoc(
            logsDir,
            atTs,
            await getPendingHistoryUpdates(handlerContext.database, taskId, item.isTask)
          );
          stateVector = Y.encodeStateVector(historicalDoc);
        } else {
          stateVector = Y.encodeStateVector(noteDoc.doc);
        }

        const tagsDoc = new RevisionTagsDoc(noteDoc);
        tagId = tagsDoc.createTag(name, stateVector, atTs);
        tags = tagsDoc.getTags();
      } finally {
        await crdtManager.unloadNote(taskId);
      }
      const created = tags.find((t) => t.id === tagId);
      reply.code(201).send(created ?? { id: tagId, name, createdAt: Date.now() });
    } catch (error: unknown) {
      reply.code(500).send({ error: error instanceof Error ? error.message : String(error) });
      return;
    }
  });

  // Remove a revision tag from a task by ID
  assertMutatingEndpointInRegistry('DELETE', '/cli/tasks/:taskId/history/tags/:tagId');
  fastify.delete<{
    Params: { taskId: string; tagId: string };
  }>('/cli/tasks/:taskId/history/tags/:tagId', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    const { taskId, tagId } = request.params;
    try {
      const db = handlerContext.database as SqliteDatabase;
      const task = await db.getTaskRepository().getTask(taskId);
      if (!task) {
        reply.code(404).send({ error: 'Task not found' });
        return;
      }
      if (!isTaskAuthorized(request, task)) {
        reply.code(403).send({ error: 'Not authorized for this task' });
        return;
      }
      const item = await resolveHistoryItem(handlerContext.database, taskId);
      if (!item) {
        reply.code(404).send({ error: 'Task not found' });
        return;
      }
      const { crdtManager } = handlerContext;
      await crdtManager.loadNote(taskId, item.sdId, item.isTask);
      try {
        const noteDoc = crdtManager.getNoteDoc(taskId);
        if (!noteDoc) {
          reply.code(500).send({ error: 'Failed to load CRDT doc' });
          return;
        }
        const tagsDoc = new RevisionTagsDoc(noteDoc);
        try {
          tagsDoc.deleteTag(tagId);
        } catch {
          reply.code(404).send({ error: `Tag not found: ${tagId}` });
          return;
        }
      } finally {
        await crdtManager.unloadNote(taskId);
      }
      return { success: true };
    } catch (error: unknown) {
      reply.code(500).send({ error: error instanceof Error ? error.message : String(error) });
      return;
    }
  });

  // Storage directory operations — list
  fastify.get('/cli/storage-dirs', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    try {
      const { database } = handlerContext;
      const db = database as SqliteDatabase;
      const allSds = await db.getAllStorageDirs();

      // Filter to only SDs the token has access to
      const authorizedSds = allSds.filter((sd) => isSdAuthorized(request, sd.id));

      return authorizedSds.map((sd) => ({
        id: sd.id,
        name: sd.name,
        path: sd.path,
        encrypted: !!sd.encrypted,
        locked: !!sd.encrypted && !!handlerContext?.sdLifecycle?.isLocked(sd.id),
      }));
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Storage directory — create
  fastify.post<{
    Body: {
      name: string;
      path: string;
      /** Optional SD ID override (used in tests / when caller already knows the SD_ID) */
      sdId?: string;
    };
  }>('/cli/storage-dirs', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    if (denyUnlessSdAdmin(request, reply)) return;

    const { name, path: sdPath, sdId: providedSdId } = request.body;

    if (!name || !name.trim()) {
      reply.code(400).send({ error: 'name is required' });
      return;
    }
    if (!sdPath) {
      reply.code(400).send({ error: 'path is required' });
      return;
    }

    try {
      const { database, broadcastToAll, onStorageDirCreated } = handlerContext;
      const db = database as SqliteDatabase;

      // Encrypted directories need a secret: POST /cli/storage-dirs/attach-encrypted
      const [{ assertNotEncryptedSd }, { getSdFileSystem }] = await Promise.all([
        import('../storage/sd-inspect.js'),
        import('../storage/sd-file-system.js'),
      ]);
      try {
        await assertNotEncryptedSd(getSdFileSystem(), sdPath);
      } catch (err) {
        reply.code(409).send({ error: err instanceof Error ? err.message : String(err) });
        return;
      }

      let id: string;
      if (providedSdId) {
        id = providedSdId;
      } else {
        const { migrateAndGetSdId } = await import('../sd-id-migration.js');
        const result = await migrateAndGetSdId(sdPath);
        id = result.id;
      }

      await db.createStorageDir(id, name.trim(), sdPath);

      if (onStorageDirCreated) {
        await onStorageDirCreated(id, sdPath);
      }

      emitLocalEvent('storage_dir.updated', null, { sdId: id, operation: 'create' });
      broadcastToAll('storage_dir.updated', { operation: 'create', sdId: id });

      reply.code(201).send({ id, name: name.trim(), path: sdPath });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
    }
  });

  // Storage directory — create encrypted (returns the recovery key; shown once)
  fastify.post<{
    Body: {
      name: string;
      path: string;
      passphrase: string;
      mode?: 'passwordless' | 'password';
      localPassword?: string;
    };
  }>('/cli/storage-dirs/encrypted', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    if (denyUnlessSdAdmin(request, reply)) return;

    const { name, path: sdPath, passphrase, mode, localPassword } = request.body;
    if (!name?.trim()) {
      reply.code(400).send({ error: 'name is required' });
      return;
    }
    if (!sdPath) {
      reply.code(400).send({ error: 'path is required' });
      return;
    }
    if (!passphrase) {
      reply.code(400).send({ error: 'passphrase is required' });
      return;
    }
    if (passphrase.length < 8) {
      reply.code(400).send({ error: 'passphrase must be at least 8 characters' });
      return;
    }
    if (mode !== undefined && mode !== 'passwordless' && mode !== 'password') {
      reply.code(400).send({ error: "mode must be 'passwordless' or 'password'" });
      return;
    }
    if (mode === 'password' && !localPassword) {
      reply.code(400).send({ error: 'localPassword is required when mode is password' });
      return;
    }

    try {
      const { createSdOperations } = await import('../ipc/handlers/sd-operations-factory.js');
      const result = await createSdOperations(handlerContext).createEncrypted({
        name,
        path: sdPath,
        passphrase,
        ...(mode ? { mode } : {}),
        ...(localPassword ? { localPassword } : {}),
      });
      emitLocalEvent('storage_dir.updated', null, { sdId: result.sdId, operation: 'create' });
      handlerContext.broadcastToAll('storage_dir.updated', {
        operation: 'create',
        sdId: result.sdId,
      });
      reply.code(201).send({
        id: result.sdId,
        name: name.trim(),
        path: result.path,
        recoveryKey: result.recoveryKey,
        mode: result.mode,
      });
    } catch (error: unknown) {
      reply.code(500).send({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  // Storage directory — what is at a path (plain / encrypted / not an SD)
  fastify.post<{ Body: { path: string } }>('/cli/storage-dirs/inspect', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    if (denyUnlessSdAdmin(request, reply)) return;
    if (!request.body.path) {
      reply.code(400).send({ error: 'path is required' });
      return;
    }
    const { createSdOperations } = await import('../ipc/handlers/sd-operations-factory.js');
    reply.send(await createSdOperations(handlerContext).inspectPath(request.body.path));
  });

  // Storage directory — attach an existing encrypted one (passphrase or recovery key)
  fastify.post<{
    Body: {
      name: string;
      path: string;
      passphrase?: string;
      recoveryKey?: string;
      mode?: 'passwordless' | 'password';
      localPassword?: string;
    };
  }>('/cli/storage-dirs/attach-encrypted', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    if (denyUnlessSdAdmin(request, reply)) return;

    const { name, path: sdPath, passphrase, recoveryKey, mode, localPassword } = request.body;
    if (!name?.trim()) {
      reply.code(400).send({ error: 'name is required' });
      return;
    }
    if (!sdPath) {
      reply.code(400).send({ error: 'path is required' });
      return;
    }
    if (!passphrase && !recoveryKey) {
      reply.code(400).send({ error: 'passphrase or recoveryKey is required' });
      return;
    }
    if (mode !== undefined && mode !== 'passwordless' && mode !== 'password') {
      reply.code(400).send({ error: "mode must be 'passwordless' or 'password'" });
      return;
    }

    try {
      const { createSdOperations } = await import('../ipc/handlers/sd-operations-factory.js');
      const result = await createSdOperations(handlerContext).attachEncrypted({
        name,
        path: sdPath,
        secret: passphrase ? { passphrase } : { recoveryKey: recoveryKey as string },
        ...(mode ? { mode } : {}),
        ...(localPassword ? { localPassword } : {}),
      });
      if (result.status !== 'attached') {
        // wrong-secret / not-synced / local-password-required: caller re-prompts or retries
        reply.code(422).send({ status: result.status });
        return;
      }
      emitLocalEvent('storage_dir.updated', null, { sdId: result.sdId, operation: 'create' });
      handlerContext.broadcastToAll('storage_dir.updated', {
        operation: 'create',
        sdId: result.sdId,
      });
      reply.code(201).send({ id: result.sdId, name: name.trim(), path: sdPath, mode: result.mode });
    } catch (error: unknown) {
      const { AttachEncryptedError } = await import('../storage/sd-operations.js');
      const code =
        error instanceof AttachEncryptedError ? (error.kind === 'conflict' ? 409 : 400) : 500;
      reply.code(code).send({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  // Storage directories that were converted elsewhere and are now frozen (MIGRATED_TO)
  fastify.get('/cli/storage-dirs/migrated', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    if (denyUnlessSdAdmin(request, reply)) return;
    const { getSdMigrationMonitor } = await import('../sd-migration-monitor.js');
    return getSdMigrationMonitor()?.current() ?? [];
  });

  // Encrypt a plaintext storage directory: copies it into targetPath under a new identity
  fastify.post<{
    Params: { sdId: string };
    Body: {
      targetPath?: string;
      name?: string;
      passphrase?: string;
      mode?: string;
      localPassword?: string;
    };
  }>('/cli/storage-dirs/:sdId/encrypt', async (request, reply) => {
    const { targetPath, name, passphrase, mode, localPassword } = request.body ?? {};
    if (!targetPath) return reply.code(400).send({ error: 'targetPath is required' });
    if (!name?.trim()) return reply.code(400).send({ error: 'name is required' });
    if (!passphrase || passphrase.length < 8) {
      return reply.code(400).send({ error: 'passphrase is required (at least 8 characters)' });
    }
    if (mode !== undefined && mode !== 'passwordless' && mode !== 'password') {
      return reply.code(400).send({ error: "mode must be 'passwordless' or 'password'" });
    }
    await runSdConversion(request, reply, async (ops, ctx) => {
      const result = await trackConversion(request.params.sdId, 'encrypt', ctx, (onProgress) =>
        ops.encrypt({
          sdId: request.params.sdId,
          targetPath,
          name,
          passphrase,
          ...(mode ? { mode } : {}),
          ...(localPassword ? { localPassword } : {}),
          onProgress,
        })
      );
      return { newSdId: result.newSdId, recoveryKey: result.recoveryKey };
    });
  });

  // Decrypt an encrypted storage directory into a new plaintext one at targetPath
  fastify.post<{
    Params: { sdId: string };
    Body: { targetPath?: string; name?: string };
  }>('/cli/storage-dirs/:sdId/decrypt', async (request, reply) => {
    const { targetPath, name } = request.body ?? {};
    if (!targetPath) return reply.code(400).send({ error: 'targetPath is required' });
    if (!name?.trim()) return reply.code(400).send({ error: 'name is required' });
    await runSdConversion(request, reply, async (ops, ctx) => {
      const result = await trackConversion(request.params.sdId, 'decrypt', ctx, (onProgress) =>
        ops.decrypt({ sdId: request.params.sdId, targetPath, name, onProgress })
      );
      return { newSdId: result.newSdId };
    });
  });

  // How far along an encrypt/decrypt of this storage directory is (for CLI progress display)
  fastify.get<{ Params: { sdId: string } }>(
    '/cli/storage-dirs/:sdId/conversion-progress',
    async (request, reply) => {
      if (denyUnlessSdAdmin(request, reply)) return;
      const state = runningConversions.get(request.params.sdId);
      return state ? { active: true, ...state } : { active: false };
    }
  );

  // Lift the freeze from a storage directory whose conversion never finished
  fastify.post<{ Params: { sdId: string } }>(
    '/cli/storage-dirs/:sdId/unfreeze',
    async (request, reply) => {
      await runSdConversion(request, reply, async (ops) => {
        await ops.unfreeze(request.params.sdId);
        return { success: true };
      });
    }
  );

  // Encrypted storage directories — lock state of each
  fastify.get('/cli/storage-dirs/lock-states', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    if (denyUnlessSdAdmin(request, reply)) return;
    try {
      const { createSdLockOperations } = await import('../ipc/handlers/sd-operations-factory.js');
      reply.send({ storageDirs: await createSdLockOperations(handlerContext).list() });
    } catch (error: unknown) {
      reply.code(500).send({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  // Encrypted storage directory — unlock with passphrase, recovery key or local password
  fastify.post<{
    Params: { sdId: string };
    Body: {
      passphrase?: string;
      recoveryKey?: string;
      localPassword?: string;
      mode?: 'passwordless' | 'password';
      newLocalPassword?: string;
    };
  }>('/cli/storage-dirs/:sdId/unlock', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    if (denyUnlessSdAdmin(request, reply)) return;
    const { passphrase, recoveryKey, localPassword, mode, newLocalPassword } = request.body ?? {};
    const input = passphrase
      ? { passphrase }
      : recoveryKey
        ? { recoveryKey }
        : localPassword
          ? { localPassword }
          : null;
    if (!input) {
      reply.code(400).send({ error: 'passphrase, recoveryKey or localPassword is required' });
      return;
    }
    if (mode !== undefined && mode !== 'passwordless' && mode !== 'password') {
      reply.code(400).send({ error: "mode must be 'passwordless' or 'password'" });
      return;
    }
    try {
      const { createSdLockOperations } = await import('../ipc/handlers/sd-operations-factory.js');
      const outcome = await createSdLockOperations(handlerContext).unlock(
        request.params.sdId,
        input,
        {
          ...(mode ? { mode } : {}),
          ...(newLocalPassword ? { localPassword: newLocalPassword } : {}),
        }
      );
      if (outcome.status !== 'unlocked') {
        // wrong-secret / not-synced / local-password-required / no-cached-key: re-prompt or retry
        reply.code(422).send({ status: outcome.status });
        return;
      }
      reply.send(outcome);
    } catch (error: unknown) {
      await sendSdLockError(reply, error);
    }
  });

  // Encrypted storage directory — lock (password-mode only)
  fastify.post<{ Params: { sdId: string } }>(
    '/cli/storage-dirs/:sdId/lock',
    async (request, reply) => {
      if (!handlerContext) {
        reply.code(503).send({ error: 'Server not ready' });
        return;
      }
      if (denyUnlessSdAdmin(request, reply)) return;
      try {
        const { createSdLockOperations } = await import('../ipc/handlers/sd-operations-factory.js');
        const result = await createSdLockOperations(handlerContext).lock(request.params.sdId);
        reply.code(result.status === 'locked' ? 200 : 409).send(result);
      } catch (error: unknown) {
        await sendSdLockError(reply, error);
      }
    }
  );

  // Encrypted storage directory — settings: details (mode, key slots)
  fastify.get<{ Params: { sdId: string } }>(
    '/cli/storage-dirs/:sdId/encryption',
    async (request, reply) => {
      await runSdEncryptionOp(request, reply, (ops) => ops.details(request.params.sdId));
    }
  );

  // Encrypted storage directory — settings: switch this device's unlock mode
  fastify.post<{
    Params: { sdId: string };
    Body: { mode?: string; localPassword?: string };
  }>('/cli/storage-dirs/:sdId/unlock-mode', async (request, reply) => {
    const { mode, localPassword } = request.body ?? {};
    if (mode !== 'passwordless' && mode !== 'password') {
      reply.code(400).send({ error: "mode must be 'passwordless' or 'password'" });
      return;
    }
    await runSdEncryptionOp(
      request,
      reply,
      (ops) => ops.setUnlockMode(request.params.sdId, mode, localPassword),
      { okStatuses: ['changed'] }
    );
  });

  // Encrypted storage directory — settings: change the local password (password mode)
  fastify.post<{
    Params: { sdId: string };
    Body: { oldPassword?: string; newPassword?: string };
  }>('/cli/storage-dirs/:sdId/local-password', async (request, reply) => {
    const { oldPassword, newPassword } = request.body ?? {};
    if (!oldPassword || !newPassword) {
      reply.code(400).send({ error: 'oldPassword and newPassword are required' });
      return;
    }
    await runSdEncryptionOp(
      request,
      reply,
      (ops) => ops.changeLocalPassword(request.params.sdId, oldPassword, newPassword),
      { okStatuses: ['changed'] }
    );
  });

  // Encrypted storage directory — settings: change the SD passphrase (does not revoke key holders)
  fastify.post<{
    Params: { sdId: string };
    Body: { oldPassphrase?: string; newPassphrase?: string };
  }>('/cli/storage-dirs/:sdId/passphrase', async (request, reply) => {
    const { oldPassphrase, newPassphrase } = request.body ?? {};
    if (!oldPassphrase || !newPassphrase) {
      reply.code(400).send({ error: 'oldPassphrase and newPassphrase are required' });
      return;
    }
    await runSdEncryptionOp(
      request,
      reply,
      (ops) => ops.changePassphrase(request.params.sdId, oldPassphrase, newPassphrase),
      { okStatuses: ['changed'] }
    );
  });

  // Encrypted storage directory — settings: remove a key slot (not the last passphrase / recovery)
  fastify.delete<{ Params: { sdId: string; slotId: string } }>(
    '/cli/storage-dirs/:sdId/slots/:slotId',
    async (request, reply) => {
      await runSdEncryptionOp(
        request,
        reply,
        (ops) => ops.removeSlot(request.params.sdId, request.params.slotId),
        { okStatuses: ['removed'], failCode: 409 }
      );
    }
  );

  // App setting: lock password-protected encrypted storage spaces after this many idle minutes (0 = off)
  fastify.get('/cli/settings/auto-lock', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    if (denyUnlessSdAdmin(request, reply)) return;
    const { AUTO_LOCK_STATE_KEY, parseAutoLockMinutes } = await import('../sd-auto-lock.js');
    return {
      minutes: parseAutoLockMinutes(await handlerContext.database.getState(AUTO_LOCK_STATE_KEY)),
    };
  });

  fastify.post<{ Body: { minutes?: unknown } }>(
    '/cli/settings/auto-lock',
    async (request, reply) => {
      if (!handlerContext) {
        reply.code(503).send({ error: 'Server not ready' });
        return;
      }
      if (denyUnlessSdAdmin(request, reply)) return;
      const minutes = request.body?.minutes;
      if (
        typeof minutes !== 'number' ||
        !Number.isInteger(minutes) ||
        minutes < 0 ||
        minutes > 10080
      ) {
        reply.code(400).send({ error: 'minutes must be an integer from 0 (off) to 10080' });
        return;
      }
      const { AUTO_LOCK_STATE_KEY } = await import('../sd-auto-lock.js');
      await handlerContext.database.setState(AUTO_LOCK_STATE_KEY, String(minutes));
      return { minutes };
    }
  );

  // App setting: opt-in to indexing encrypted-SD content in Spotlight while unlocked
  // (de-indexed again on lock). Forced off and non-interactive in paranoid mode.
  const SPOTLIGHT_INDEX_ENCRYPTED_STATE_KEY = 'spotlightIndexEncryptedSDs';

  fastify.get('/cli/settings/spotlight-index-encrypted', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    if (denyUnlessSdAdmin(request, reply)) return;
    const { getSelectedProfileMode } = await import('../profile-state.js');
    const forcedOff = getSelectedProfileMode() === 'paranoid';
    const stored = await handlerContext.database.getState(SPOTLIGHT_INDEX_ENCRYPTED_STATE_KEY);
    return { enabled: !forcedOff && stored === 'true', forcedOff };
  });

  fastify.post<{ Body: { enabled?: unknown } }>(
    '/cli/settings/spotlight-index-encrypted',
    async (request, reply) => {
      if (!handlerContext) {
        reply.code(503).send({ error: 'Server not ready' });
        return;
      }
      if (denyUnlessSdAdmin(request, reply)) return;
      const { getSelectedProfileMode } = await import('../profile-state.js');
      if (getSelectedProfileMode() === 'paranoid') {
        reply.code(403).send({ error: 'This setting cannot be changed in paranoid mode' });
        return;
      }
      const enabled = request.body?.enabled;
      if (typeof enabled !== 'boolean') {
        reply.code(400).send({ error: 'enabled must be a boolean' });
        return;
      }
      await handlerContext.database.setState(SPOTLIGHT_INDEX_ENCRYPTED_STATE_KEY, String(enabled));
      return { enabled, forcedOff: false };
    }
  );

  // Storage directory — rename
  fastify.patch<{
    Params: { sdId: string };
    Body: { name: string };
  }>('/cli/storage-dirs/:sdId', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    if (denyUnlessSdAdmin(request, reply)) return;

    const { sdId } = request.params;
    const { name } = request.body;

    if (!name || !name.trim()) {
      reply.code(400).send({ error: 'name is required' });
      return;
    }

    try {
      const { database, broadcastToAll } = handlerContext;
      const db = database as SqliteDatabase;

      const allSds = await db.getAllStorageDirs();
      const sd = allSds.find((s) => s.id === sdId);
      if (!sd) {
        reply.code(404).send({ error: `Storage directory not found: ${sdId}` });
        return;
      }

      await db.updateStorageDirName(sdId, name.trim());
      emitLocalEvent('storage_dir.updated', null, { sdId, operation: 'rename' });
      broadcastToAll('storage_dir.updated', { operation: 'rename', sdId });

      reply.send({ id: sdId, name: name.trim(), path: sd.path });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
    }
  });

  // Storage directory — delete
  fastify.delete<{
    Params: { sdId: string };
    Body: { force?: boolean };
  }>('/cli/storage-dirs/:sdId', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    if (denyUnlessSdAdmin(request, reply)) return;

    const { sdId } = request.params;
    const { force } = request.body ?? {};

    if (!force) {
      reply.code(400).send({
        error: 'Removing a storage directory is irreversible. Pass --force to confirm.',
      });
      return;
    }

    try {
      const { database, broadcastToAll, onStorageDirDeleted } = handlerContext;
      const db = database as SqliteDatabase;

      const allSds = await db.getAllStorageDirs();
      const sd = allSds.find((s) => s.id === sdId);
      if (!sd) {
        reply.code(404).send({ error: `Storage directory not found: ${sdId}` });
        return;
      }

      const projects = await db.getProjectRepository().listProjects(sdId);
      const smartFolders = await db.getSmartFolderRepository().getSmartFoldersBySd(sdId);

      if (onStorageDirDeleted) {
        await onStorageDirDeleted(sdId, projects);
      }

      await db.deleteStorageDir(sdId);

      for (const project of projects) {
        emitLocalEvent(
          'project.deleted',
          { type: 'project', id: project.id },
          { sdId, projectId: project.id }
        );
        broadcastToAll('project.deleted', { projectId: project.id, sdId });
      }
      for (const sf of smartFolders) {
        emitLocalEvent(
          'smart_folder.updated',
          { type: 'smart_folder', id: sf.id },
          { sdId, operation: 'delete', smartFolderId: sf.id }
        );
        broadcastToAll('smart_folder.updated', { sdId, operation: 'delete', smartFolderId: sf.id });
      }
      emitLocalEvent('storage_dir.updated', null, { sdId, operation: 'delete' });
      broadcastToAll('storage_dir.updated', { operation: 'delete', sdId });

      reply.send({ success: true });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
    }
  });

  // Project operations (Phase 6.6)
  fastify.get('/cli/projects', async (_request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    try {
      const { database } = handlerContext;
      const projectRepo = (database as SqliteDatabase).getProjectRepository();
      const projects = await projectRepo.listProjects();

      // Filter to authorized projects only
      const authorizedProjects = projects.filter((p: ProjectCache) =>
        isProjectAuthorized(_request, p.id)
      );

      return authorizedProjects.map(toProjectResponse);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Get project by slug prefix
  fastify.get<{
    Params: { slugPrefix: string };
  }>('/cli/projects/:slugPrefix', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { slugPrefix } = request.params;

    try {
      const { database } = handlerContext;
      const projectRepo = (database as SqliteDatabase).getProjectRepository();
      const projects = await projectRepo.listProjects();
      const project = projects.find((p: ProjectCache) => p.slugPrefix === slugPrefix);

      if (!project) {
        reply.code(404).send({ error: `Project not found: ${slugPrefix}` });
        return;
      }

      // Verify project is authorized
      if (!isProjectAuthorized(request, project.id)) {
        reply.code(403).send({ error: `Not authorized for project: ${slugPrefix}` });
        return;
      }

      // Fetch states and types for the project
      const states = await projectRepo.getStates(project.id);
      const types = await projectRepo.getTypes(project.id);
      const boards = (await handlerContext.crdtManager.loadProjectsDoc(project.sdId)).extractBoards(
        project.id
      );

      return {
        ...toProjectResponse(project),
        states,
        types,
        boards,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Change project states/types via CRDT
  assertMutatingEndpointInRegistry('PATCH', '/cli/projects/:slugPrefix');
  fastify.patch<{
    Params: { slugPrefix: string };
    Body: {
      operation: string;
      // addState / updateState / removeState
      state?: { id: string; name: string; color: string; isTerminal: boolean; order?: number };
      stateId?: string;
      // addType / updateType / removeType
      type?: { id: string; name: string; icon?: string; order?: number };
      typeId?: string;
      // updateState / updateType patch fields
      updates?: Record<string, unknown>;
      // addBoard / updateBoard / removeBoard / duplicateBoard / addColumn / updateColumn / removeColumn
      // (board and column ids are always generated by the server)
      boardId?: string;
      columnId?: string;
      board?: unknown;
      column?: unknown;
      // duplicateBoard: name for the copy (default: "Copy of {source name}")
      name?: string;
      // setFieldVisibility
      field?: unknown;
      visible?: unknown;
    };
  }>('/cli/projects/:slugPrefix', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { slugPrefix } = request.params;
    const { operation } = request.body;

    try {
      const { database, crdtManager, broadcastToAll } = handlerContext;
      const projectRepo = (database as SqliteDatabase).getProjectRepository();
      const projects = await projectRepo.listProjects();
      const project = projects.find((p: ProjectCache) => p.slugPrefix === slugPrefix);

      if (!project) {
        reply.code(404).send({ error: `Project not found: ${slugPrefix}` });
        return;
      }

      if (!isProjectAuthorized(request, project.id)) {
        reply.code(403).send({ error: `Not authorized for project: ${slugPrefix}` });
        return;
      }

      const projectsDoc = await crdtManager.loadProjectsDoc(project.sdId);
      let boardResult: BoardOperationResult | undefined;
      let settingsResult: SettingsOperationResult | undefined;

      switch (operation) {
        case 'addState': {
          const { state } = request.body;
          if (!state) {
            reply.code(400).send({ error: 'state is required for addState' });
            return;
          }
          const existingStates = projectsDoc.extractStates(project.id);
          const nextStateOrder =
            existingStates.length > 0 ? Math.max(...existingStates.map((s) => s.order)) + 1 : 0;
          projectsDoc.addState(project.id, { ...state, order: state.order ?? nextStateOrder });
          break;
        }
        case 'updateState': {
          const { stateId, updates } = request.body;
          if (!stateId || !updates) {
            reply.code(400).send({ error: 'stateId and updates are required for updateState' });
            return;
          }
          projectsDoc.updateState(project.id, stateId, updates);
          break;
        }
        case 'removeState': {
          const { stateId } = request.body;
          if (!stateId) {
            reply.code(400).send({ error: 'stateId is required for removeState' });
            return;
          }
          projectsDoc.removeState(project.id, stateId);
          break;
        }
        case 'addType': {
          const { type } = request.body;
          if (!type) {
            reply.code(400).send({ error: 'type is required for addType' });
            return;
          }
          const existingTypes = projectsDoc.extractTypes(project.id);
          const nextTypeOrder =
            existingTypes.length > 0 ? Math.max(...existingTypes.map((t) => t.order)) + 1 : 0;
          projectsDoc.addType(project.id, { ...type, order: type.order ?? nextTypeOrder });
          break;
        }
        case 'updateType': {
          const { typeId, updates } = request.body;
          if (!typeId || !updates) {
            reply.code(400).send({ error: 'typeId and updates are required for updateType' });
            return;
          }
          projectsDoc.updateType(project.id, typeId, updates);
          break;
        }
        case 'removeType': {
          const { typeId } = request.body;
          if (!typeId) {
            reply.code(400).send({ error: 'typeId is required for removeType' });
            return;
          }
          projectsDoc.removeType(project.id, typeId);
          break;
        }
        default:
          if (isBoardOperation(operation)) {
            boardResult = applyBoardOperation(operation, projectsDoc, project.id, request.body);
            break;
          }
          if (isSettingsOperation(operation)) {
            settingsResult = await applySettingsOperation(
              operation,
              projectsDoc,
              project,
              request.body,
              async (folderId) =>
                (await (database as SqliteDatabase).getFolder(folderId))?.sdId ?? null
            );
            break;
          }
          reply.code(400).send({ error: `Unknown operation: ${operation}` });
          return;
      }

      await crdtManager.syncProjectsToCache(project.sdId);
      if (boardResult) {
        emitBoardEvents(project, boardResult, broadcastToAll);
      }
      emitLocalEvent(
        'project.modified',
        { type: 'project', id: project.id },
        { sdId: project.sdId, projectId: project.id }
      );
      // The renderer's project hooks (states, types, field visibility) need the project object
      const updatedProject = (await projectRepo.getProject(project.id)) ?? project;
      broadcastToAll('project.modified', {
        project: updatedProject,
        sdId: project.sdId,
      });
      if (settingsResult?.renamedTo !== undefined) {
        const wm = handlerContext.projectWindowManager;
        if (wm?.hasProjectWindow(project.id)) {
          wm.updateProjectWindowTitle(project.id, settingsResult.renamedTo);
        }
      }
      if (settingsResult?.fieldVisibilityChanged) {
        broadcastToAll('project:fieldVisibilityChanged', {
          projectId: project.id,
          fieldVisibility: updatedProject.fieldVisibility,
        });
        reply.send({ success: true, fieldVisibility: updatedProject.fieldVisibility });
        return;
      }
      if (settingsResult) {
        reply.send({ success: true, project: toProjectResponse(updatedProject) });
        return;
      }

      if (boardResult) {
        reply.send({
          success: true,
          ...(boardResult.board && { board: boardResult.board }),
          ...(boardResult.column && { column: boardResult.column }),
          ...(boardResult.warnings.length > 0 && { warnings: boardResult.warnings }),
        });
        return;
      }
      reply.send({ success: true });
    } catch (error: unknown) {
      if (error instanceof BoardValidationError) {
        reply.code(400).send({ error: error.message });
        return;
      }
      if (error instanceof BoardNotFoundError) {
        reply.code(404).send({ error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Create project
  assertMutatingEndpointInRegistry('POST', '/cli/projects');
  fastify.post<{
    Body: {
      name: string;
      slugPrefix: string;
      sdId?: string;
      description?: string;
    };
  }>('/cli/projects', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { name, slugPrefix, sdId, description } = request.body;

    // Require all-projects access to create projects
    const scope = request.resolvedScope;
    if (!scope || scope.projectIds.size > 0) {
      // Only allow creation when scope includes all projects (empty projectIds = all)
      // Check if scope mode is 'all'
      const authScope = request.cliAuth?.scope;
      if (!authScope || authScope.projects.mode !== 'all') {
        reply.code(403).send({ error: 'Project creation requires --all-projects access' });
        return;
      }
    }

    // Validate required fields
    if (!name || !slugPrefix) {
      reply.code(400).send({ error: 'name and slugPrefix are required' });
      return;
    }

    // Validate slug prefix format
    const slugError = validateSlugPrefix(slugPrefix);
    if (slugError) {
      reply.code(400).send({ error: slugError });
      return;
    }

    try {
      const { database, crdtManager, broadcastToAll } = handlerContext;
      const db = database as SqliteDatabase;
      // Resolve SD: use provided sdId or first available
      let targetSdId = sdId;
      if (!targetSdId) {
        const sds = await db.getAllStorageDirs();
        if (sds.length === 0) {
          reply.code(400).send({ error: 'No storage directories available' });
          return;
        }
        targetSdId = sds[0]!.id;
      } else {
        // Verify SD exists
        const sd = await db.getStorageDir(targetSdId);
        if (!sd) {
          reply.code(404).send({ error: `Storage directory not found: ${targetSdId}` });
          return;
        }
      }

      // Check slug prefix uniqueness
      const projectRepo = db.getProjectRepository();
      const existingProjects = await projectRepo.listProjects();
      if (existingProjects.some((p) => p.slugPrefix.toLowerCase() === slugPrefix.toLowerCase())) {
        reply.code(409).send({ error: `Slug prefix already in use: ${slugPrefix}` });
        return;
      }

      // Create project via CRDT
      const projectsDoc = await crdtManager.loadProjectsDoc(targetSdId);
      const project = projectsDoc.createProject({
        name,
        slugPrefix,
        sdId: targetSdId,
        ...(description !== undefined ? { description } : {}),
      });

      // Sync to SQLite cache
      await crdtManager.syncProjectsToCache(targetSdId);

      // Auto-create default Kanban board
      const states = projectsDoc.extractStates(project.id);
      if (states.length > 0) {
        const defaultBoard = {
          id: generateBase32Id(),
          name: 'Main Board',
          boardType: 'state-based' as const,
          columns: states.map((state, index) => ({
            id: generateBase32Id(),
            name: state.name,
            stateId: state.id,
            color: state.color,
            order: index,
          })),
        };
        projectsDoc.addBoard(project.id, defaultBoard);
        await crdtManager.syncProjectsToCache(targetSdId);
        emitLocalEvent(
          'project.modified',
          { type: 'project', id: project.id },
          { sdId: targetSdId, projectId: project.id }
        );
        broadcastToAll('project.modified', { projectId: project.id, board: defaultBoard });
      }

      emitLocalEvent(
        'project.created',
        { type: 'project', id: project.id },
        { sdId: targetSdId, project: {} }
      );
      broadcastToAll('project.created', { project, sdId: targetSdId });

      // Return cached project
      const cached = await projectRepo.getProject(project.id);
      const types = projectsDoc.extractTypes(project.id);
      return toProjectResponse(
        cached ?? {
          ...project,
          stateCount: states.length,
          typeCount: types.length,
          taskCount: 0,
          activeTaskCount: 0,
          fieldVisibility: DEFAULT_TASK_FIELD_VISIBILITY,
        }
      );
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Archive project (soft delete)
  assertMutatingEndpointInRegistry('DELETE', '/cli/projects/:slugPrefix');
  fastify.delete<{
    Params: { slugPrefix: string };
  }>('/cli/projects/:slugPrefix', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { slugPrefix } = request.params;

    try {
      const { database, crdtManager, broadcastToAll } = handlerContext;
      const projectRepo = (database as SqliteDatabase).getProjectRepository();
      const projects = await projectRepo.listProjects();
      const project = projects.find((p: ProjectCache) => p.slugPrefix === slugPrefix);

      if (!project) {
        reply.code(404).send({ error: `Project not found: ${slugPrefix}` });
        return;
      }

      if (!isProjectAuthorized(request, project.id)) {
        reply.code(403).send({ error: `Not authorized for project: ${slugPrefix}` });
        return;
      }

      const projectsDoc = await crdtManager.loadProjectsDoc(project.sdId);
      projectsDoc.deleteProject(project.id);
      await crdtManager.syncProjectsToCache(project.sdId);
      emitLocalEvent(
        'project.deleted',
        { type: 'project', id: project.id },
        { sdId: project.sdId, projectId: project.id }
      );
      broadcastToAll('project.deleted', { projectId: project.id, sdId: project.sdId });

      const updated = await projectRepo.getProject(project.id);
      return toProjectResponse(updated ?? { ...project, deleted: true });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Restore an archived project
  assertMutatingEndpointInRegistry('POST', '/cli/projects/:slugPrefix/restore');
  fastify.post<{
    Params: { slugPrefix: string };
  }>('/cli/projects/:slugPrefix/restore', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { slugPrefix } = request.params;

    try {
      const { database, crdtManager, broadcastToAll } = handlerContext;
      const projectRepo = (database as SqliteDatabase).getProjectRepository();
      // Include deleted projects so we can restore archived ones
      const projects = await projectRepo.listProjects(undefined, true);
      const project = projects.find((p: ProjectCache) => p.slugPrefix === slugPrefix);

      if (!project) {
        reply.code(404).send({ error: `Project not found: ${slugPrefix}` });
        return;
      }

      // Archived projects are not in the resolved scope, so we check for all-projects access instead.
      const restoreAuthScope = request.cliAuth?.scope;
      if (!restoreAuthScope || restoreAuthScope.projects.mode !== 'all') {
        reply.code(403).send({ error: `Restoring a project requires --all-projects access` });
        return;
      }

      const projectsDoc = await crdtManager.loadProjectsDoc(project.sdId);
      try {
        projectsDoc.restoreProject(project.id);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('purged')) {
          reply.code(422).send({ error: msg });
          return;
        }
        throw err;
      }

      await crdtManager.syncProjectsToCache(project.sdId);
      emitLocalEvent(
        'project.modified',
        { type: 'project', id: project.id },
        { sdId: project.sdId, projectId: project.id }
      );
      broadcastToAll('project.modified', { projectId: project.id, sdId: project.sdId });

      const updated = await projectRepo.getProject(project.id);
      return toProjectResponse(updated ?? { ...project, deleted: false });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Note operations (Phase 9.1)
  // List notes (excludes tasks: isTask=false only)
  fastify.get<{
    Querystring: {
      folderId?: string;
      title?: string;
      limit?: string;
      offset?: string;
      fields?: string;
    };
  }>('/cli/notes', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { folderId, title, limit = '50', offset = '0', fields } = request.query;

    // Require notes access
    if (denyUnlessNotesAccess(request, reply)) return;

    const resolvedFields = resolveNoteListFields(fields);
    if (resolvedFields.error) {
      reply.code(400).send({ error: resolvedFields.error });
      return;
    }
    const selectedFields = resolvedFields.fields!;
    const includeContentText = selectedFields.includes('contentText');

    try {
      const { database } = handlerContext;
      const noteRepo = (database as SqliteDatabase).getNoteRepository();

      const limitNum = parseInt(limit, 10);
      const offsetNum = parseInt(offset, 10);

      // Get notes using repository method (automatically excludes tasks)
      let allNotes;
      if (folderId) {
        allNotes = await noteRepo.getNotesByFolder(folderId, undefined, undefined, {
          includeContentText,
        });
      } else {
        allNotes = await noteRepo.getActiveNotes({ includeContentText });
      }

      // Filter by scope (SD and folder authorization)
      const authorizedNotes = allNotes.filter((n) => isNoteAuthorized(request, n));

      // Apply optional title filter (case-insensitive substring match)
      const titleFilteredNotes = title
        ? authorizedNotes.filter((n) => n.title.toLowerCase().includes(title.toLowerCase()))
        : authorizedNotes;

      // Apply pagination
      const paginatedNotes = titleFilteredNotes.slice(offsetNum, offsetNum + limitNum);

      return { notes: paginatedNotes.map((n) => projectNoteFields(n, selectedFields)) };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Temporal notes endpoint — recently modified (hot) or long-idle (cold) notes
  fastify.get<{
    Querystring: {
      days?: string;
      limit?: string;
      cold?: string;
      cold_days?: string;
    };
  }>('/cli/notes/recent', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    if (denyUnlessNotesAccess(request, reply)) return;

    const { days = '7', limit = '20', cold, cold_days = '30' } = request.query;
    const daysNum = parseInt(days, 10);
    const limitNum = parseInt(limit, 10);
    const coldDaysNum = parseInt(cold_days, 10);
    const isCold = cold === 'true';

    try {
      const { database } = handlerContext;
      const noteRepo = (database as SqliteDatabase).getNoteRepository();

      let notes;
      if (isCold) {
        notes = await noteRepo.getColdNotes({ coldDays: coldDaysNum, limit: limitNum });
      } else {
        notes = await noteRepo.getRecentNotes({ days: daysNum, limit: limitNum });
      }

      const authorizedNotes = notes.filter((n) => isNoteAuthorized(request, n));
      const defaultFields = resolveNoteListFields(undefined).fields!;
      return { notes: authorizedNotes.map((n) => projectNoteFields(n, defaultFields)) };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Temporal tasks endpoint — recently modified (hot) or long-idle (cold) tasks
  fastify.get<{
    Querystring: {
      days?: string;
      limit?: string;
      cold?: string;
      cold_days?: string;
    };
  }>('/cli/tasks/recent', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { days = '7', limit = '20', cold, cold_days = '30' } = request.query;
    const daysNum = parseInt(days, 10);
    const limitNum = parseInt(limit, 10);
    const coldDaysNum = parseInt(cold_days, 10);
    const isCold = cold === 'true';

    try {
      const { database } = handlerContext;
      const taskRepo = (database as SqliteDatabase).getTaskRepository();

      let tasks;
      if (isCold) {
        tasks = await taskRepo.getColdTasks({ coldDays: coldDaysNum, limit: limitNum });
      } else {
        tasks = await taskRepo.getRecentTasks({ days: daysNum, limit: limitNum });
      }

      const authorizedTasks = tasks.filter((t) => isTaskAuthorized(request, t));
      return { tasks: formatTasksForCLI(authorizedTasks) };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Unified temporal endpoint — combines recent/cold notes and tasks
  fastify.get<{
    Querystring: {
      days?: string;
      limit?: string;
      cold?: string;
      cold_days?: string;
    };
  }>('/cli/recent', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { days = '7', limit = '20', cold, cold_days = '30' } = request.query;
    const daysNum = parseInt(days, 10);
    const limitNum = parseInt(limit, 10);
    const coldDaysNum = parseInt(cold_days, 10);
    const isCold = cold === 'true';

    try {
      const { database } = handlerContext;
      const noteRepo = (database as SqliteDatabase).getNoteRepository();
      const taskRepo = (database as SqliteDatabase).getTaskRepository();

      let notes, tasks;
      if (isCold) {
        [notes, tasks] = await Promise.all([
          noteRepo.getColdNotes({ coldDays: coldDaysNum, limit: limitNum }),
          taskRepo.getColdTasks({ coldDays: coldDaysNum, limit: limitNum }),
        ]);
      } else {
        [notes, tasks] = await Promise.all([
          noteRepo.getRecentNotes({ days: daysNum, limit: limitNum }),
          taskRepo.getRecentTasks({ days: daysNum, limit: limitNum }),
        ]);
      }

      const authorizedNotes = notes.filter((n) => isNoteAuthorized(request, n));
      const authorizedTasks = tasks.filter((t) => isTaskAuthorized(request, t));
      const defaultFields = resolveNoteListFields(undefined).fields!;
      return {
        notes: authorizedNotes.map((n) => projectNoteFields(n, defaultFields)),
        tasks: formatTasksForCLI(authorizedTasks),
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Context snapshot — hot/cold items with momentum scores and discovered topology (wings)
  fastify.get<{
    Querystring: {
      hot_days?: string;
      cold_days?: string;
      limit?: string;
    };
  }>('/cli/context/snapshot', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { hot_days = '7', cold_days = '30', limit = '20' } = request.query;
    const hotDays = parseInt(hot_days, 10);
    const coldDays = parseInt(cold_days, 10);
    const limitNum = parseInt(limit, 10);
    const now = Date.now();
    const hotCutoffMs = hotDays * 24 * 60 * 60 * 1000;

    try {
      const { database } = handlerContext;
      const noteRepo = (database as SqliteDatabase).getNoteRepository();
      const taskRepo = (database as SqliteDatabase).getTaskRepository();
      const eventRepo = new EventLogRepository((database as SqliteDatabase).getAdapter());

      // Query event log for all activity within the hot window
      const events = await eventRepo.query({ since: now - hotCutoffMs });

      // Compute momentum scores
      const scores = MomentumTimelineBuilder.computeScores(events, now);

      // Separate note and task item IDs
      const noteIds = scores.filter((s) => s.itemType === 'note').map((s) => s.itemId);
      const taskIds = scores.filter((s) => s.itemType === 'task').map((s) => s.itemId);

      // Fetch full metadata and apply auth filtering in parallel with cold items
      const [notesRaw, tasksRaw, coldNotes, coldTasks] = await Promise.all([
        noteIds.length > 0 ? noteRepo.getNotes(noteIds) : Promise.resolve([]),
        taskIds.length > 0 ? taskRepo.getTasks(taskIds) : Promise.resolve([]),
        noteRepo.getColdNotes({ coldDays, limit: limitNum }),
        taskRepo.getColdTasks({ coldDays, limit: limitNum }),
      ]);

      const authorizedNotes = notesRaw.filter((n) => isNoteAuthorized(request, n));
      const authorizedTasks = tasksRaw.filter((t) => isTaskAuthorized(request, t));
      const authorizedColdNotes = coldNotes.filter((n) => isNoteAuthorized(request, n));
      const authorizedColdTasks = coldTasks.filter((t) => isTaskAuthorized(request, t));

      // Build lookup maps for enrichment
      const noteMap = new Map(authorizedNotes.map((n) => [n.id, n]));
      const taskMap = new Map(authorizedTasks.map((t) => [t.id, t]));

      // Build hot items enriched with momentum scores, sorted by score desc, limited
      const hot: unknown[] = [];
      for (const score of scores) {
        if (hot.length >= limitNum) break;
        if (score.itemType === 'note') {
          const note = noteMap.get(score.itemId);
          if (!note) continue;
          hot.push({
            id: note.id,
            title: note.title,
            type: 'note',
            modified: new Date(note.modified).toISOString(),
            momentumScore: score.score,
            editCount: score.editCount,
            openCount: score.openCount,
            preview: note.contentPreview,
          });
        } else {
          const task = taskMap.get(score.itemId);
          if (!task) continue;
          hot.push({
            id: task.id,
            title: task.title,
            type: 'task',
            modified: new Date(task.modified).toISOString(),
            momentumScore: score.score,
            editCount: score.editCount,
            openCount: score.openCount,
            preview: task.contentPreview,
            slug: task.slug.short,
            stateName: task.stateName,
            stateColor: task.stateColor,
          });
        }
      }

      // Build cold items
      const cold: unknown[] = [
        ...authorizedColdNotes.map((n) => ({
          id: n.id,
          title: n.title,
          type: 'note',
          modified: new Date(n.modified).toISOString(),
          daysSinceActivity: Math.floor((now - n.modified) / (24 * 60 * 60 * 1000)),
          preview: n.contentPreview,
        })),
        ...authorizedColdTasks.map((t) => ({
          id: t.id,
          title: t.title,
          type: 'task',
          modified: new Date(t.modified).toISOString(),
          daysSinceActivity: Math.floor((now - t.modified) / (24 * 60 * 60 * 1000)),
          preview: t.contentPreview,
          slug: t.slug.short,
          stateName: t.stateName,
          stateColor: t.stateColor,
        })),
      ];

      // Detect wings from event log activity
      const wingInput = events
        .filter((e) => e.item.type === 'note' || e.item.type === 'task')
        .map((e) => ({
          itemId: e.item.id,
          itemType: e.item.type as 'note' | 'task',
          timestampMs: Date.parse(e.timestamp),
        }));
      const detectedWings = WingDetector.detect(wingInput);

      // Enrich wings with titles (use first known title as label)
      const wings = detectedWings.map((wing) => {
        const items = wing.items.map((wi) => {
          const note = noteMap.get(wi.itemId);
          const task = taskMap.get(wi.itemId);
          const entity = note ?? task;
          return { id: wi.itemId, title: entity?.title ?? wi.itemId, type: wi.itemType };
        });
        const label = items[0]?.title ?? 'Unknown';
        return { label, items };
      });

      return {
        generatedAt: new Date(now).toISOString(),
        window: { hotDays, coldDays },
        hot,
        cold,
        wings,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Get note by ID (includes content by default)
  // Supports ?timestamp=<ms|ISO> for historical content retrieval.
  fastify.get<{
    Params: { noteId: string };
    Querystring: {
      format?: 'text' | 'markdown' | 'json' | 'markdown-with-comments';
      timestamp?: string;
    };
  }>('/cli/notes/:noteId', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { noteId } = request.params;
    const format = request.query.format || 'markdown';
    const timestampParam = request.query.timestamp;

    // Validate timestamp if provided
    let historicalTs: number | null = null;
    if (timestampParam !== undefined) {
      historicalTs = parseTimestampParam(timestampParam);
      if (historicalTs === null) {
        reply.code(400).send({ error: `Invalid timestamp: ${timestampParam}` });
        return;
      }
    }

    // Require notes access
    if (denyUnlessNotesAccess(request, reply)) return;

    try {
      const { database, crdtManager } = handlerContext;
      const noteRepo = (database as SqliteDatabase).getNoteRepository();
      const taskRepo = (database as SqliteDatabase).getTaskRepository();

      // Get note metadata from repository
      const note = await noteRepo.getNote(noteId);

      if (!note) {
        reply.code(404).send({ error: 'Note not found' });
        return;
      }

      // Check if it's actually a task (we don't return tasks from note endpoints)
      const task = await taskRepo.getTask(noteId);
      if (task) {
        reply.code(404).send({ error: 'Note not found (this is a task, use /cli/tasks)' });
        return;
      }

      // Verify note is in scope (SD and folder)
      if (!isNoteAuthorized(request, note)) {
        reply.code(403).send({ error: 'Not authorized for this note' });
        return;
      }

      // Load CRDT to extract content
      let content: string | undefined;
      let contentJson: unknown;

      try {
        if (historicalTs !== null) {
          // Historical view: reconstruct doc at timestamp from log files
          const sdPath = handlerContext.storageManager.getSDPath(note.sdId);
          const logsDir = getItemLogsDir(sdPath, noteId, false);
          const historicalDoc = await buildHistoricalDoc(
            logsDir,
            historicalTs,
            await getPendingHistoryUpdates(handlerContext.database, noteId, false)
          );
          ({ content, contentJson } = extractContentFromDoc(historicalDoc, noteId, format));
        } else {
          await crdtManager.loadNote(noteId, note.sdId, false); // false = note, not task
          try {
            const doc = crdtManager.getDocument(noteId);
            if (doc) {
              switch (format) {
                case 'json': {
                  // Serialize the entire Y.doc
                  contentJson = doc.toJSON();
                  break;
                }
                case 'markdown-with-comments': {
                  const contentFragment = doc.getXmlFragment('content');
                  const jsonContent = xmlFragmentToJson(contentFragment);
                  const markdown = prosemirrorToMarkdown(jsonContent);
                  const plainText = extractTextFromFragment(contentFragment);

                  // Fetch comment threads with replies
                  const db = database as SqliteDatabase;
                  const rawThreads = await db.getCommentThreadsForNote(noteId);
                  const threadsWithReplies = await Promise.all(
                    rawThreads.map(async (thread: CommentThreadCache) => {
                      const replies: CommentReplyCache[] = await db.getRepliesForThread(thread.id);
                      return withMarkdownContent(thread, replies);
                    })
                  );

                  // Resolve each thread's anchor to line/col
                  const resolved: ResolvedThread[] = threadsWithReplies.map(
                    (thread: CommentThreadCache & { replies: CommentReplyCache[] }) => {
                      const startOffset = resolveAnchorToCharOffset(
                        thread.anchorStart,
                        contentFragment,
                        doc
                      );
                      const endOffset = resolveAnchorToCharOffset(
                        thread.anchorEnd,
                        contentFragment,
                        doc
                      );

                      let line: number | null = null;
                      let col: number | null = null;
                      let endCol: number | null = null;

                      if (startOffset !== null) {
                        const startInfo = charOffsetToLineInfo(plainText, startOffset);
                        line = startInfo.line;
                        col = startInfo.col;
                        if (endOffset !== null) {
                          const endInfo = charOffsetToLineInfo(plainText, endOffset);
                          endCol = endInfo.col;
                        }
                      }

                      return {
                        id: thread.id,
                        authorName: thread.authorName,
                        content: thread.content,
                        originalText: thread.originalText,
                        resolved: thread.resolved,
                        line,
                        col,
                        endCol,
                        replies: thread.replies,
                      };
                    }
                  );

                  const commentBlock = buildCommentBlock(resolved);
                  content = commentBlock ? `${markdown}\n\n${commentBlock}` : markdown;
                  break;
                }
                case 'markdown': {
                  const contentFragment = doc.getXmlFragment('content');
                  const jsonContent = xmlFragmentToJson(contentFragment);
                  content = prosemirrorToMarkdown(jsonContent);
                  break;
                }
                case 'text':
                default: {
                  const contentFragment = doc.getXmlFragment('content');
                  content = extractTextFromFragment(contentFragment);
                  break;
                }
              }
            }
          } finally {
            await crdtManager.unloadNote(noteId);
          }
        }
      } catch (err) {
        console.error(`Failed to load CRDT for note ${noteId}:`, err);
      }

      // headingsJson is an internal DB cache field (doubly-JSON-encoded); callers
      // who want headings should use GET /cli/notes/:noteId/headings instead.
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { headingsJson: _headingsJson, ...noteWithoutHeadingsJson } = note;

      return {
        ...noteWithoutHeadingsJson,
        content,
        ...(contentJson !== undefined ? { contentJson } : {}),
        ...(historicalTs !== null ? { historicalAt: historicalTs } : {}),
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Get headings for a note
  // Returns the heading list stored in the database (populated when the editor opens a note).
  fastify.get<{
    Params: { noteId: string };
  }>('/cli/notes/:noteId/headings', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    if (denyUnlessNotesAccess(request, reply)) return;

    const { noteId } = request.params;
    const { database } = handlerContext;
    const noteRepo = (database as SqliteDatabase).getNoteRepository();

    const note = await noteRepo.getNote(noteId);
    if (!note) {
      reply.code(404).send({ error: 'Note not found' });
      return;
    }

    const headings = await noteRepo.getHeadingsForNote(noteId);
    return { headings };
  });

  // Export a note to DOCX (read-only — not a mutating endpoint, not in cli-endpoint-registry)
  fastify.get<{
    Params: { noteId: string };
  }>('/cli/notes/:noteId/export/docx', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    if (denyUnlessNotesAccess(request, reply)) return;

    const { noteId } = request.params;
    const { database, crdtManager, storageManager } = handlerContext;
    const noteRepo = (database as SqliteDatabase).getNoteRepository();
    const taskRepo = (database as SqliteDatabase).getTaskRepository();

    const note = await noteRepo.getNote(noteId);
    if (!note) {
      reply.code(404).send({ error: 'Note not found' });
      return;
    }

    const task = await taskRepo.getTask(noteId);
    if (task) {
      reply.code(404).send({ error: 'Note not found' });
      return;
    }

    if (!isNoteAuthorized(request, note)) {
      reply.code(403).send({ error: 'Not authorized for this note' });
      return;
    }

    try {
      await crdtManager.loadNote(noteId, note.sdId, false);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let jsonContent: any;
      try {
        const doc = crdtManager.getDocument(noteId);

        if (!doc) {
          reply.code(500).send({ error: 'Could not load note content' });
          return;
        }

        const contentFragment = doc.getXmlFragment('content');
        jsonContent = xmlFragmentToJson(contentFragment);
      } finally {
        await crdtManager.unloadNote(noteId);
      }

      const resolveImage = async (imgSdId: string, mediaRef: string) => {
        const imgSdPath = storageManager.getSDPath(imgSdId);
        return resolveMediaImage(imgSdPath, mediaRef, handlerContext!.logger);
      };

      const docxDoc = await convertToDocx(jsonContent, {
        title: note.title || 'Untitled',
        resolveImage,
      });

      const buffer = Buffer.from(await Packer.toBuffer(docxDoc));

      reply.header(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      reply.header('Content-Length', buffer.length);
      reply.send(buffer);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      handlerContext.logger.error(
        `[Export] Failed to export note ${noteId} to DOCX`,
        error instanceof Error ? error : undefined
      );
      reply.code(500).send({ error: message });
      return;
    }
  });

  // List attachments for a note
  fastify.get<{
    Params: { noteId: string };
  }>('/cli/notes/:noteId/attachments', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    if (denyUnlessNotesAccess(request, reply)) return;

    const { noteId } = request.params;
    const { database, crdtManager } = handlerContext;
    const noteRepo = (database as SqliteDatabase).getNoteRepository();
    const taskRepo = (database as SqliteDatabase).getTaskRepository();

    const note = await noteRepo.getNote(noteId);
    if (!note) {
      reply.code(404).send({ error: 'Note not found' });
      return;
    }

    const task = await taskRepo.getTask(noteId);
    if (task) {
      reply.code(404).send({ error: 'Note not found (this is a task, use /cli/tasks)' });
      return;
    }

    if (!isNoteAuthorized(request, note)) {
      reply.code(403).send({ error: 'Not authorized for this note' });
      return;
    }

    try {
      const { storageManager } = handlerContext;

      // Extract content-anchored attachments from CRDT
      await crdtManager.loadNote(noteId, note.sdId, false);
      let contentAttachments: ReturnType<typeof extractAttachmentsFromProsemirror> = [];
      try {
        const doc = crdtManager.getDocument(noteId);
        if (doc) {
          const contentFragment = doc.getXmlFragment('content');
          const jsonContent = xmlFragmentToJson(contentFragment);
          contentAttachments = extractAttachmentsFromProsemirror(jsonContent);
        }
      } finally {
        await crdtManager.unloadNote(noteId);
      }

      const contentIdSet = new Set(contentAttachments.map((a) => a.attachmentId));
      const db = database as SqliteDatabase;

      // Build enhanced list with anchored + markdownRef for content-anchored
      const enrichedContent: AttachmentListItem[] = await Promise.all(
        contentAttachments.map(async (att) => {
          // Look up DB for filename/mimeType to build markdownRef
          const record = await db.getAttachment(att.attachmentId);
          const filename = record?.filename ?? att.attachmentId;
          const mimeType =
            record?.mimeType ?? ('alt' in att ? 'image/png' : 'application/octet-stream');
          return {
            ...att,
            anchored: true as const,
            markdownRef: buildAttachmentMarkdownRef(filename, mimeType, att.attachmentId),
          };
        })
      );

      // Scan disk for unanchored attachments
      const diskItems = storageManager
        ? await scanDiskAttachments(storageManager.getSDPath(note.sdId), 'note', noteId)
        : [];

      const unanchored: AttachmentListItem[] = diskItems
        .filter((d) => !contentIdSet.has(d.attachmentId))
        .map((d) => ({
          type: d.mimeType.startsWith('image/')
            ? 'image'
            : d.mimeType === 'application/pdf'
              ? 'pdf'
              : d.mimeType.startsWith('video/')
                ? 'video'
                : 'file',
          attachmentId: d.attachmentId,
          filename: d.filename,
          mimeType: d.mimeType,
          anchored: false as const,
          markdownRef: buildAttachmentMarkdownRef(d.filename, d.mimeType, d.attachmentId),
        }));

      return { attachments: [...enrichedContent, ...unanchored] };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Download attachment for a note
  fastify.get<{
    Params: { noteId: string; attachmentId: string };
  }>('/cli/notes/:noteId/attachments/:attachmentId', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    if (denyUnlessNotesAccess(request, reply)) return;

    const { noteId, attachmentId } = request.params;
    const { database, storageManager } = handlerContext;
    const noteRepo = (database as SqliteDatabase).getNoteRepository();
    const taskRepo = (database as SqliteDatabase).getTaskRepository();

    const note = await noteRepo.getNote(noteId);
    if (!note) {
      reply.code(404).send({ error: 'Note not found' });
      return;
    }

    const task = await taskRepo.getTask(noteId);
    if (task) {
      reply.code(404).send({ error: 'Note not found (this is a task, use /cli/tasks)' });
      return;
    }

    if (!isNoteAuthorized(request, note)) {
      reply.code(403).send({ error: 'Not authorized for this note' });
      return;
    }

    try {
      const sdPath = storageManager.getSDPath(note.sdId);
      const shardedRel = getShardedPath('notes', noteId);
      const attachmentsDir = path.join(sdPath, shardedRel, 'attachments');

      // Try to find the file: first look up in DB for the extension, then scan the directory
      let filePath: string | null = null;
      let mimeType = 'application/octet-stream';

      const db = database as SqliteDatabase;
      const attachmentRecord = await db.getAttachment(attachmentId);
      if (attachmentRecord) {
        // We know the MIME type from the DB — derive extension
        const ext = attachmentRecord.mimeType
          ? (attachmentRecord.mimeType.split('/').pop() ?? '')
          : '';
        // Try known extension variants
        const candidate = path.join(attachmentsDir, `${attachmentId}.${ext}`);
        if (fs.existsSync(candidate)) {
          filePath = candidate;
          mimeType = attachmentRecord.mimeType ?? 'application/octet-stream';
        }
      }

      if (!filePath) {
        // Fallback: scan the directory for any file starting with the attachmentId
        if (fs.existsSync(attachmentsDir)) {
          const entries = fs.readdirSync(attachmentsDir);
          const match = entries.find(
            (f) => f.startsWith(attachmentId + '.') && !f.endsWith('.meta.json')
          );
          if (match) {
            filePath = path.join(attachmentsDir, match);
            const ext = path.extname(match).slice(1);
            mimeType = getMimeTypeFromExtension(ext) ?? 'application/octet-stream';
          }
        }
      }

      if (!filePath) {
        reply.code(404).send({ error: 'Attachment not found' });
        return;
      }

      const data = Buffer.from(await getSdFileSystem().readFile(filePath));
      reply.header('Content-Type', mimeType);
      reply.header('Content-Length', data.length);
      reply.send(data);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Upload attachment for a note
  assertMutatingEndpointInRegistry('POST', '/cli/notes/:noteId/attachments');
  fastify.post<{
    Params: { noteId: string };
    Body: { filename?: string; mimeType?: string; data?: string };
  }>('/cli/notes/:noteId/attachments', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { noteId } = request.params;
    const { filename, mimeType, data: base64Data } = request.body ?? {};

    if (!filename) {
      reply.code(400).send({ error: 'filename is required' });
      return;
    }
    if (!base64Data) {
      reply.code(400).send({ error: 'data is required' });
      return;
    }

    const ext = path.extname(filename).toLowerCase();
    if (isBlockedExtension(ext)) {
      reply.code(400).send({ error: `Blocked file type: ${ext}` });
      return;
    }

    try {
      const { database } = handlerContext;
      const noteRepo = (database as SqliteDatabase).getNoteRepository();
      const note = await noteRepo.getNote(noteId);
      if (!note) {
        reply.code(404).send({ error: 'Note not found' });
        return;
      }

      const fileData = Buffer.from(base64Data, 'base64');
      if (await rejectIfOverMaxFileSize(fileData, reply)) return;
      const tmpDir = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'nc-attach-'));
      const tmpFile = path.join(tmpDir, filename);
      try {
        // eslint-disable-next-line no-restricted-syntax -- temp file outside any SD
        await fsPromises.writeFile(tmpFile, fileData);
        const storage = new FileAttachmentStorage(database);
        const result = await storage.storeFile({
          itemType: 'note',
          itemId: noteId,
          sdId: note.sdId,
          filePath: tmpFile,
          mimeType: mimeType ?? 'application/octet-stream',
        });
        return {
          attachmentId: result.attachmentId,
          filename: result.filename,
          mimeType: result.mimeType,
          size: result.size,
          sdId: note.sdId,
        };
      } finally {
        await fsPromises.rm(tmpDir, { recursive: true, force: true });
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Create note
  assertMutatingEndpointInRegistry('POST', '/cli/notes');
  fastify.post<{
    Body: {
      title?: string;
      folderId?: string | null;
      sdId?: string;
      content?: string;
      contentFormat?: 'text' | 'markdown' | 'json';
    };
  }>('/cli/notes', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const {
      title,
      folderId = null,
      sdId: requestedSdId,
      content,
      contentFormat = 'markdown',
    } = request.body;

    // Require notes access
    if (denyUnlessNotesAccess(request, reply)) return;

    try {
      const { database, crdtManager, broadcastToAll } = handlerContext;
      const db = database as SqliteDatabase;
      const noteRepo = db.getNoteRepository();

      // Infer which SD to use — never rely on the "active SD" setting.
      let inferredSdId: string;

      if (folderId) {
        // Folder provided: look it up and use its SD.
        const folder = await db.getFolder(folderId);
        if (!folder) {
          reply.code(404).send({ error: `Folder not found: ${folderId}` });
          return;
        }
        inferredSdId = folder.sdId;
      } else if (requestedSdId) {
        // Explicit sdId provided (e.g. from --sd flag): use it directly.
        inferredSdId = requestedSdId;
      } else {
        // No folder, no explicit SD: pick from authorized SDs.
        // In test mode (test-secret) and for mode:'all' scopes, all SDs are authorized.
        const allSds = await db.getAllStorageDirs();
        const authorizedSds = allSds.filter((sd) => isSdAuthorized(request, sd.id));

        if (authorizedSds.length === 0) {
          reply.code(500).send({ error: 'No storage directory available' });
          return;
        }
        if (authorizedSds.length > 1) {
          reply.code(400).send({
            error:
              'Multiple storage directories available. Use --sd <id> to specify which one, or use --folder to target a specific folder.',
          });
          return;
        }
        inferredSdId = authorizedSds[0]!.id;
      }

      // Verify the inferred SD (and folder) is authorized by the token scope.
      if (!isNoteAuthorized(request, { sdId: inferredSdId, folderId })) {
        reply.code(403).send({ error: 'Not authorized for this storage directory or folder' });
        return;
      }

      // Generate note ID
      const noteId = generateBase32Id();
      const now = Date.now();

      // Create note in database cache with "Untitled" (will be updated after content is added)
      const note = {
        id: noteId,
        title: 'Untitled',
        sdId: inferredSdId,
        folderId,
        created: now,
        modified: now,
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
        headingsJson: null as string | null,
      };
      await noteRepo.upsertNote(note);

      // Initialize note directory structure (logs/, snapshots/, attachments/)
      const noteSd = await db.getStorageDir(inferredSdId);
      if (noteSd) {
        const fsAdapter = getSdFileSystem();
        const sdStructure = new SyncDirectoryStructure(fsAdapter, {
          id: noteSd.id,
          path: noteSd.path,
          label: noteSd.name,
        });
        await sdStructure.initializeNote(noteId);
      }

      // Initialize CRDT
      await crdtManager.loadNote(noteId, inferredSdId, false); // false = note, not task
      try {
        const noteDoc = crdtManager.getNoteDoc(noteId);
        const doc = crdtManager.getDocument(noteId);

        if (noteDoc && doc) {
          // Initialize note metadata
          noteDoc.initializeNote({
            id: noteId,
            created: now,
            modified: now,
            sdId: inferredSdId,
            folderId,
            deleted: false,
            pinned: false,
            isTask: false, // This is a note, not a task
            title: null, // Notes don't store title in metadata (extracted from content)
            projectId: null,
            stateId: null,
            priority: null,
            typeId: null,
            typeIds: [],
            parentTaskId: null,
            boardPositions: null,
            listPosition: null,
            folderListPosition: null,
            assigneeId: null,
          });

          // Add content if provided
          if (content) {
            const contentFragment = doc.getXmlFragment('content');

            switch (contentFormat) {
              case 'markdown': {
                const scannedContent = await scanAndLinkTicketSlugsForCli(content, db);
                const prosemirrorDoc = markdownToProsemirror(scannedContent);
                const missingIds = await validateContentAttachments(prosemirrorDoc, db);
                if (missingIds.length > 0) {
                  reply.code(400).send({
                    error:
                      'Missing attachments: content references attachment IDs not found in the database',
                    context: missingIds.join(', '),
                  });
                  return;
                }
                await resolveAttachmentImages(prosemirrorDoc, 'note', noteId, db);
                prosemirrorJsonToYXmlFragment(prosemirrorDoc, contentFragment);
                break;
              }

              case 'json': {
                let prosemirrorDoc: ProseMirrorNode;
                try {
                  prosemirrorDoc = JSON.parse(content) as ProseMirrorNode;
                } catch {
                  reply.code(400).send({ error: 'Invalid JSON content' });
                  return;
                }
                const missingIds = await validateContentAttachments(prosemirrorDoc, db);
                if (missingIds.length > 0) {
                  reply.code(400).send({
                    error:
                      'Missing attachments: content references attachment IDs not found in the database',
                    context: missingIds.join(', '),
                  });
                  return;
                }
                prosemirrorJsonToYXmlFragment(prosemirrorDoc, contentFragment);
                break;
              }

              case 'text':
              default: {
                doc.transact(() => {
                  if (contentFragment.length > 0) {
                    const firstElement = contentFragment.get(0);
                    if (firstElement instanceof Y.XmlElement) {
                      const textNode = new Y.XmlText();
                      textNode.insert(0, content);
                      firstElement.insert(0, [textNode]);
                    }
                  }
                }, 'user');
                break;
              }
            }

            console.log(`[CLI Server] Finished modifying Y.Doc for note ${noteId}`);

            // Update content_text, content_preview, and title in database
            const fullText = extractTextFromFragment(contentFragment);
            const preview = fullText.substring(0, 200);
            const extractedTitle = extractTitleFromFragment(contentFragment);

            console.log(
              `[CLI Server] Extracted title: "${extractedTitle}", preview length: ${preview.length}`
            );

            // Extract headings from CRDT for DB cache (data-flow ADR compliance),
            // matching the editor path in note-handlers.ts's handleApplyUpdate.
            const headings = extractHeadingsFromFragment(contentFragment);
            const headingsJson = headings.length > 0 ? JSON.stringify(headings) : null;

            note.contentText = fullText;
            note.contentPreview = preview;
            note.title = extractedTitle || 'Untitled';
            note.headingsJson = headingsJson;
            await noteRepo.upsertNote(note);
            await syncNoteIndexes(database, noteId, fullText);
          }

          // An explicit --title always wins over the title derived from content.
          if (title !== undefined) {
            note.title = title;
            await noteRepo.upsertNote(note);
          }

          // CRITICAL: Ensure CRDT changes are persisted before unloading
          // Wait for all pending updates to complete before unloading the note
          // The update handler processes changes asynchronously and writes to the append log
          if (doc) {
            await crdtManager.waitForPendingUpdates(noteId);
          }
        }
      } finally {
        await crdtManager.unloadNote(noteId);
      }

      // Broadcast event
      emitLocalEvent(
        'note.created',
        { type: 'note', id: noteId },
        { title: note.title, folderId, sdId: inferredSdId }
      );
      broadcastToAll('note:created', {
        noteId,
        sdId: inferredSdId,
        folderId,
      });

      // Return the created note
      const createdNote = await noteRepo.getNote(noteId);
      return createdNote;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Update note (supports replace, append, and diff)
  assertMutatingEndpointInRegistry('PATCH', '/cli/notes/:noteId');
  fastify.patch<{
    Params: { noteId: string };
    Body: {
      title?: string;
      folderId?: string | null;
      pinned?: boolean;
      content?: string;
      appendContent?: string;
      diffContent?: string;
      contentFormat?: 'text' | 'markdown' | 'json';
      replace?: boolean;
      /** Confirms moving encrypted content into an unencrypted storage directory */
      confirmPlaintext?: boolean;
    };
  }>('/cli/notes/:noteId', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { noteId } = request.params;
    const {
      title,
      folderId,
      pinned,
      content,
      appendContent,
      diffContent,
      contentFormat = 'markdown',
      replace = false,
      confirmPlaintext = false,
    } = request.body;

    // Validate mutually exclusive content fields
    const contentFieldCount = [content, appendContent, diffContent].filter(
      (v) => v !== undefined
    ).length;
    if (contentFieldCount > 1) {
      reply
        .code(400)
        .send({ error: 'content, appendContent, and diffContent are mutually exclusive' });
      return;
    }

    // Require notes access
    if (denyUnlessNotesAccess(request, reply)) return;

    try {
      const { database, crdtManager, broadcastToAll } = handlerContext;
      const db = database as SqliteDatabase;
      const noteRepo = db.getNoteRepository();
      const taskRepo = db.getTaskRepository();

      // Check note exists and is not a task
      const note = await noteRepo.getNote(noteId);
      if (!note) {
        reply.code(404).send({ error: 'Note not found' });
        return;
      }

      const task = await taskRepo.getTask(noteId);
      if (task) {
        reply.code(404).send({ error: 'Cannot update task through note endpoint' });
        return;
      }

      // Verify note is in scope
      if (!isNoteAuthorized(request, note)) {
        reply.code(403).send({ error: 'Not authorized for this note' });
        return;
      }

      // Cross-SD folder move: if folderId targets a different SD, run migration protocol.
      // Returns immediately with the new note (new ID); caller detects cross-SD by comparing IDs.
      if (folderId !== undefined && folderId !== null) {
        const targetFolder = await db.getFolder(folderId);
        if (!targetFolder) {
          reply.code(404).send({ error: `Folder not found: ${folderId}` });
          return;
        }

        if (targetFolder.sdId !== note.sdId) {
          const fsp = await import('fs/promises');
          const { getDeletionLogger } = handlerContext;

          const migrationService = new CrdtMigrationService(
            copySdDir,
            writeSdTextFile,
            (filePath) =>
              fsp.access(filePath).then(
                () => true,
                () => false
              ),
            async (sdId) => {
              const sd = await database.getStorageDir(sdId);
              return sd?.path ?? null;
            },
            crdtManager,
            (sdId) => (getDeletionLogger ? getDeletionLogger(sdId) : undefined)
          );

          const newNoteId = generateBase32Id();

          try {
            await migrationService.migrate({
              confirmPlaintext,
              itemType: 'note',
              itemId: note.id,
              newItemId: newNoteId,
              sourceSdId: note.sdId,
              targetSdId: targetFolder.sdId,
              targetFolderId: folderId,
              title: note.title,
            });
          } catch (error: unknown) {
            if (replyPlaintextRefusal(error, reply)) return;
            throw error;
          }

          const newNote = await noteRepo.moveNoteToFolderCrossSD(
            note.id,
            newNoteId,
            folderId,
            targetFolder.sdId
          );

          const movedTitle = `[Moved] ${note.title}`;
          const movedModified = Date.now();
          await database.upsertNote({
            ...note,
            deleted: true,
            title: movedTitle,
            modified: movedModified,
          });

          await rewriteWikilinksForMove(note.id, newNoteId, db, crdtManager, broadcastToAll);

          broadcastToAll('note:title-updated', {
            noteId: note.id,
            title: movedTitle,
            modified: movedModified,
          });
          // Tabs showing X follow to Y; must precede note:deleted (see handleMoveNoteCrossSD)
          broadcastToAll('note:migrated', {
            oldNoteId: note.id,
            newNoteId,
            sdId: targetFolder.sdId,
            folderId,
          });
          broadcastToAll('note:deleted', note.id);
          broadcastToAll('note:created', {
            sdId: targetFolder.sdId,
            noteId: newNoteId,
            folderId,
          });
          emitLocalEvent(
            'note.deleted',
            { type: 'note', id: note.id },
            { sdId: note.sdId, folderId: note.folderId }
          );
          emitLocalEvent(
            'note.created',
            { type: 'note', id: newNoteId },
            { sdId: targetFolder.sdId, folderId }
          );

          return newNote;
        }
      }

      const now = Date.now();
      const originalFolderId = note.folderId;

      // Update title, folder, or pinned if provided
      if (title !== undefined || folderId !== undefined || pinned !== undefined) {
        if (title !== undefined) {
          note.title = title;
        }
        if (folderId !== undefined) {
          note.folderId = folderId;
        }
        if (pinned !== undefined) {
          note.pinned = pinned;
        }
        note.modified = now;
        await noteRepo.upsertNote(note);

        // Update CRDT metadata
        await crdtManager.loadNote(noteId, note.sdId, false); // false = note, not task
        try {
          const noteDoc = crdtManager.getNoteDoc(noteId);
          if (noteDoc) {
            noteDoc.updateMetadata({
              ...(folderId !== undefined ? { folderId } : {}),
              ...(pinned !== undefined ? { pinned } : {}),
              modified: now,
            });
          }
        } finally {
          await crdtManager.unloadNote(noteId);
        }
      }

      // Update content if provided
      // Track extracted title/preview for broadcast after content update
      let updatedContentTitle: string | undefined;
      let updatedContentPreview: string | undefined;
      if (content !== undefined || appendContent !== undefined || diffContent !== undefined) {
        await crdtManager.loadNote(noteId, note.sdId, false); // false = note, not task
        try {
          let doc = crdtManager.getDocument(noteId);

          if (doc) {
            const resolved = await resolveLiveDocForEdit(noteId, note.sdId, 'note', doc);
            if (!resolved.ok) {
              reply.code(resolved.status).send(resolved.body);
              return;
            }
            doc = resolved.doc;
          }

          if (doc) {
            const contentFragment = doc.getXmlFragment('content');

            if (content !== undefined) {
              // Parse new content to ProseMirror nodes (outside transaction)
              let newNodes: ProseMirrorNode[];
              if (contentFormat === 'json') {
                let prosemirrorDoc: ProseMirrorNode;
                try {
                  prosemirrorDoc = JSON.parse(content) as ProseMirrorNode;
                } catch {
                  reply.code(400).send({ error: 'Invalid JSON content' });
                  return;
                }
                const missingIds = await validateContentAttachments(prosemirrorDoc, db);
                if (missingIds.length > 0) {
                  reply.code(400).send({
                    error:
                      'Missing attachments: content references attachment IDs not found in the database',
                    context: missingIds.join(', '),
                  });
                  return;
                }
                newNodes = prosemirrorDoc.content ?? [];
              } else if (contentFormat === 'markdown') {
                const scannedContent = await scanAndLinkTicketSlugsForCli(content, db);
                const parsedDoc = markdownToProsemirror(scannedContent);
                const missingIds = await validateContentAttachments(parsedDoc, db);
                if (missingIds.length > 0) {
                  reply.code(400).send({
                    error:
                      'Missing attachments: content references attachment IDs not found in the database',
                    context: missingIds.join(', '),
                  });
                  return;
                }
                await resolveAttachmentImages(parsedDoc, 'note', noteId, db);
                newNodes = parsedDoc.content ?? [];
              } else {
                // text: single paragraph containing the full content string
                const textContent: ProseMirrorNode[] =
                  content.length > 0 ? [{ type: 'text', text: content }] : [];
                newNodes = [{ type: 'paragraph', content: textContent }];
              }

              if (replace) {
                // Full replacement: clear existing content and insert new nodes
                prosemirrorJsonToYXmlFragment({ type: 'doc', content: newNodes }, contentFragment);
              } else {
                // Surgical update: only mutate changed blocks, preserving CRDT
                // identities on unchanged blocks so comment anchors survive
                applySurgicalContentUpdate(contentFragment, newNodes);
              }
            } else if (appendContent !== undefined) {
              // Append content
              switch (contentFormat) {
                case 'markdown': {
                  const scannedAppendContent = await scanAndLinkTicketSlugsForCli(
                    appendContent,
                    db
                  );
                  const prosemirrorDoc = markdownToProsemirror(scannedAppendContent);
                  const missingIds = await validateContentAttachments(prosemirrorDoc, db);
                  if (missingIds.length > 0) {
                    reply.code(400).send({
                      error:
                        'Missing attachments: content references attachment IDs not found in the database',
                      context: missingIds.join(', '),
                    });
                    return;
                  }
                  await resolveAttachmentImages(prosemirrorDoc, 'note', noteId, db);
                  appendProsemirrorJsonToYXmlFragment(prosemirrorDoc, contentFragment);
                  break;
                }

                case 'json': {
                  let prosemirrorDoc: ProseMirrorNode;
                  try {
                    prosemirrorDoc = JSON.parse(appendContent) as ProseMirrorNode;
                  } catch {
                    reply.code(400).send({ error: 'Invalid JSON content' });
                    return;
                  }
                  const missingIds = await validateContentAttachments(prosemirrorDoc, db);
                  if (missingIds.length > 0) {
                    reply.code(400).send({
                      error:
                        'Missing attachments: content references attachment IDs not found in the database',
                      context: missingIds.join(', '),
                    });
                    return;
                  }
                  appendProsemirrorJsonToYXmlFragment(prosemirrorDoc, contentFragment);
                  break;
                }

                case 'text':
                default: {
                  doc.transact(() => {
                    // Append as new paragraph
                    const paragraph = new Y.XmlElement('paragraph');
                    const textNode = new Y.XmlText();
                    textNode.insert(0, appendContent);
                    paragraph.insert(0, [textNode]);
                    contentFragment.push([paragraph]);
                  }, 'user');
                  break;
                }
              }
            } else if (diffContent !== undefined) {
              // Apply unified diff surgically — only mutate changed nodes so
              // Y.RelativePosition comment anchors on unchanged content survive
              try {
                applySurgicalDiff(contentFragment, diffContent);
              } catch (err) {
                if (err instanceof DiffApplyError) {
                  const body: { error: string; context?: string } = {
                    error: `Failed to apply diff: ${err.message}`,
                  };
                  if (err.context) body.context = err.context;
                  reply.code(400).send(body);
                } else {
                  reply.code(400).send({ error: `Failed to apply diff: ${String(err)}` });
                }
                return;
              }
            }

            // Update content_text, content_preview, and title from new content
            const fullText = extractTextFromFragment(contentFragment);
            const preview = fullText.substring(0, 200);
            const extractedContentTitle = extractTitleFromFragment(contentFragment) || 'Untitled';

            // Extract headings from CRDT for DB cache (data-flow ADR compliance),
            // matching the editor path in note-handlers.ts's handleApplyUpdate. This
            // covers all three edit modes (replace, append, diff) since they all
            // converge on the same contentFragment before this point.
            const headings = extractHeadingsFromFragment(contentFragment);
            const headingsJson = headings.length > 0 ? JSON.stringify(headings) : null;

            note.contentText = fullText;
            note.contentPreview = preview;
            note.title = extractedContentTitle;
            note.headingsJson = headingsJson;
            note.modified = now;
            updatedContentTitle = extractedContentTitle;
            updatedContentPreview = preview;
            await noteRepo.upsertNote(note);

            // Sync tags, links, and task-links. Non-fatal: a sync failure must not
            // break the content update that the client is waiting on.
            try {
              await syncNoteIndexes(database, noteId, fullText);
            } catch (err) {
              console.error(`[CLI Server] Failed to sync note indexes for note ${noteId}:`, err);
            }
          }
        } finally {
          await crdtManager.unloadNote(noteId);
        }
      }

      // Broadcast specific events so the renderer UI updates in real-time
      if (pinned !== undefined) {
        emitLocalEvent('note.modified', { type: 'note', id: noteId }, { pinned });
        broadcastToAll('note:pinned', { noteId, pinned });
      }
      if (folderId !== undefined) {
        emitLocalEvent('note.modified', { type: 'note', id: noteId }, { folderId });
        broadcastToAll('note:moved', {
          noteId,
          oldFolderId: originalFolderId,
          newFolderId: folderId,
        });
      }
      if (title !== undefined) {
        emitLocalEvent('note.modified', { type: 'note', id: noteId }, { title });
        broadcastToAll('note:title-updated', { noteId, title, modified: now });
      }
      if (content !== undefined || appendContent !== undefined || diffContent !== undefined) {
        emitLocalEvent('note.modified', { type: 'note', id: noteId }, {});
        console.log(
          `[CLI PATCH] Broadcasting content update: noteId=${noteId}, updatedContentTitle=${updatedContentTitle}, now=${now}`
        );
        // Include title/preview so the renderer note list updates immediately.
        // The file watcher skips own-instance activity logs, so without this broadcast
        // the note list title would never reflect the content-derived title update.
        if (updatedContentTitle !== undefined) {
          broadcastToAll('note:title-updated', {
            noteId,
            title: updatedContentTitle,
            modified: now,
            contentPreview: updatedContentPreview,
          });
        }
        console.log(`[CLI PATCH] Broadcast sent with title=${updatedContentTitle}`);
      }

      // Return updated note
      const updatedNote = await noteRepo.getNote(noteId);
      return updatedNote;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Delete note
  assertMutatingEndpointInRegistry('DELETE', '/cli/notes/:noteId');
  fastify.delete<{
    Params: { noteId: string };
  }>('/cli/notes/:noteId', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { noteId } = request.params;

    // Require notes access
    if (denyUnlessNotesAccess(request, reply)) return;

    try {
      const { database, crdtManager, broadcastToAll } = handlerContext;
      const db = database as SqliteDatabase;
      const noteRepo = db.getNoteRepository();
      const taskRepo = db.getTaskRepository();

      // Check note exists
      const note = await noteRepo.getNote(noteId);
      if (!note) {
        reply.code(404).send({ error: 'Note not found' });
        return;
      }

      const task = await taskRepo.getTask(noteId);
      if (task) {
        reply.code(404).send({ error: 'Cannot delete task through note endpoint' });
        return;
      }

      // Verify note is in scope
      if (!isNoteAuthorized(request, note)) {
        reply.code(403).send({ error: 'Not authorized for this note' });
        return;
      }

      // Mark deleted in CRDT before SQL — CRDT is source of truth
      const now = Date.now();
      await crdtManager.loadNote(noteId, note.sdId, false); // false = note, not task
      try {
        const noteDoc = crdtManager.getNoteDoc(noteId);
        if (noteDoc) {
          noteDoc.updateMetadata({ deleted: true, modified: now });
        }
      } finally {
        await crdtManager.unloadNote(noteId);
      }

      // Update SQL cache after CRDT
      note.deleted = true;
      note.modified = now;
      await noteRepo.upsertNote(note);

      // Broadcast event
      emitLocalEvent(
        'note.deleted',
        { type: 'note', id: noteId },
        { sdId: note.sdId, folderId: note.folderId }
      );
      broadcastToAll('note:deleted', noteId);

      return { success: true };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // ---------------------------------------------------------------------------
  // Note history routes
  // ---------------------------------------------------------------------------

  // List history sessions for a note
  fastify.get<{
    Params: { noteId: string };
  }>('/cli/notes/:noteId/history/sessions', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    if (denyUnlessNotesAccess(request, reply)) return;
    const { noteId } = request.params;
    try {
      const item = await resolveHistoryItem(handlerContext.database, noteId);
      if (!item) {
        reply.code(404).send({ error: 'Note not found' });
        return;
      }
      const sdPath = handlerContext.storageManager.getSDPath(item.sdId);
      const logsDir = getItemLogsDir(sdPath, noteId, item.isTask);
      const fsAdapter = getSdFileSystem();
      const timelineBuilder = new TimelineBuilder(fsAdapter);
      const sessions: ActivitySession[] = await timelineBuilder.buildTimeline(
        logsDir,
        await getPendingHistoryUpdates(handlerContext.database, noteId, item.isTask)
      );
      return sessions.map(toHistorySession);
    } catch (error: unknown) {
      reply.code(500).send({ error: error instanceof Error ? error.message : String(error) });
      return;
    }
  });

  // Compute diff between two history points
  fastify.get<{
    Params: { noteId: string };
    Querystring: { from?: string; to?: string };
  }>('/cli/notes/:noteId/history/diff', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    if (denyUnlessNotesAccess(request, reply)) return;
    const { noteId } = request.params;
    const { from: fromStr, to: toStr } = request.query;
    if (!fromStr || !toStr) {
      reply.code(400).send({ error: 'Missing required query params: from, to' });
      return;
    }
    const fromTs = parseTimestampParam(fromStr);
    const toTs = parseTimestampParam(toStr);
    if (fromTs === null || toTs === null) {
      reply.code(400).send({ error: 'Invalid timestamp in from or to' });
      return;
    }
    try {
      const item = await resolveHistoryItem(handlerContext.database, noteId);
      if (!item) {
        reply.code(404).send({ error: 'Note not found' });
        return;
      }
      const sdPath = handlerContext.storageManager.getSDPath(item.sdId);
      const logsDir = getItemLogsDir(sdPath, noteId, item.isTask);
      const pendingUpdates = await getPendingHistoryUpdates(
        handlerContext.database,
        noteId,
        item.isTask
      );
      const docA = await buildHistoricalDoc(logsDir, fromTs, pendingUpdates);
      const docB = await buildHistoricalDoc(logsDir, toTs, pendingUpdates);
      const diff: DiffResult = computeTextDiff(docA, docB);
      return diff;
    } catch (error: unknown) {
      reply.code(500).send({ error: error instanceof Error ? error.message : String(error) });
      return;
    }
  });

  // List revision tags for a note
  fastify.get<{
    Params: { noteId: string };
  }>('/cli/notes/:noteId/history/tags', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    if (denyUnlessNotesAccess(request, reply)) return;
    const { noteId } = request.params;
    try {
      const item = await resolveHistoryItem(handlerContext.database, noteId);
      if (!item) {
        reply.code(404).send({ error: 'Note not found' });
        return;
      }
      const { crdtManager } = handlerContext;
      await crdtManager.loadNote(noteId, item.sdId, item.isTask);
      try {
        const noteDoc = crdtManager.getNoteDoc(noteId);
        if (!noteDoc) {
          reply.code(500).send({ error: 'Failed to load CRDT doc' });
          return;
        }
        const tagsDoc = new RevisionTagsDoc(noteDoc);
        const tags: RevisionTag[] = tagsDoc.getTags();
        return tags.map(toHistoryTag);
      } finally {
        await crdtManager.unloadNote(noteId);
      }
    } catch (error: unknown) {
      reply.code(500).send({ error: error instanceof Error ? error.message : String(error) });
      return;
    }
  });

  // Add a revision tag to a note
  assertMutatingEndpointInRegistry('POST', '/cli/notes/:noteId/history/tags');
  fastify.post<{
    Params: { noteId: string };
    Body: { name: string; at?: number };
  }>('/cli/notes/:noteId/history/tags', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    if (denyUnlessNotesAccess(request, reply)) return;
    const { noteId } = request.params;
    const { name, at: atTs } = request.body;
    if (!name) {
      reply.code(400).send({ error: 'name is required' });
      return;
    }
    try {
      const item = await resolveHistoryItem(handlerContext.database, noteId);
      if (!item) {
        reply.code(404).send({ error: 'Note not found' });
        return;
      }
      const { crdtManager, storageManager } = handlerContext;
      await crdtManager.loadNote(noteId, item.sdId, item.isTask);
      let tagId: string;
      let tags: RevisionTag[];
      try {
        const noteDoc = crdtManager.getNoteDoc(noteId);
        if (!noteDoc) {
          reply.code(500).send({ error: 'Failed to load CRDT doc' });
          return;
        }

        let stateVector: Uint8Array;
        if (atTs !== undefined) {
          // Tag a historical point: reconstruct doc at timestamp, extract state vector
          const sdPath = storageManager.getSDPath(item.sdId);
          const logsDir = getItemLogsDir(sdPath, noteId, item.isTask);
          const historicalDoc = await buildHistoricalDoc(
            logsDir,
            atTs,
            await getPendingHistoryUpdates(handlerContext.database, noteId, item.isTask)
          );
          stateVector = Y.encodeStateVector(historicalDoc);
        } else {
          // Tag current state
          stateVector = Y.encodeStateVector(noteDoc.doc);
        }

        const tagsDoc = new RevisionTagsDoc(noteDoc);
        tagId = tagsDoc.createTag(name, stateVector, atTs);
        tags = tagsDoc.getTags();
      } finally {
        await crdtManager.unloadNote(noteId);
      }
      const created = tags.find((t) => t.id === tagId);
      reply.code(201).send(created ?? { id: tagId, name, createdAt: Date.now() });
    } catch (error: unknown) {
      reply.code(500).send({ error: error instanceof Error ? error.message : String(error) });
      return;
    }
  });

  // Remove a revision tag from a note by ID
  assertMutatingEndpointInRegistry('DELETE', '/cli/notes/:noteId/history/tags/:tagId');
  fastify.delete<{
    Params: { noteId: string; tagId: string };
  }>('/cli/notes/:noteId/history/tags/:tagId', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    if (denyUnlessNotesAccess(request, reply)) return;
    const { noteId, tagId } = request.params;
    try {
      const item = await resolveHistoryItem(handlerContext.database, noteId);
      if (!item) {
        reply.code(404).send({ error: 'Note not found' });
        return;
      }
      const { crdtManager } = handlerContext;
      await crdtManager.loadNote(noteId, item.sdId, item.isTask);
      try {
        const noteDoc = crdtManager.getNoteDoc(noteId);
        if (!noteDoc) {
          reply.code(500).send({ error: 'Failed to load CRDT doc' });
          return;
        }
        const tagsDoc = new RevisionTagsDoc(noteDoc);
        try {
          tagsDoc.deleteTag(tagId);
        } catch {
          reply.code(404).send({ error: `Tag not found: ${tagId}` });
          return;
        }
      } finally {
        await crdtManager.unloadNote(noteId);
      }
      return { success: true };
    } catch (error: unknown) {
      reply.code(500).send({ error: error instanceof Error ? error.message : String(error) });
      return;
    }
  });

  // Restore a note to a historical state
  assertMutatingEndpointInRegistry('POST', '/cli/notes/:noteId/history/restore');
  fastify.post<{
    Params: { noteId: string };
    Body: { at?: number };
  }>('/cli/notes/:noteId/history/restore', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    if (denyUnlessNotesAccess(request, reply)) return;
    const { noteId } = request.params;
    const { at: atTs } = request.body;
    if (atTs === undefined) {
      reply.code(400).send({ error: 'at (timestamp) is required' });
      return;
    }
    try {
      const item = await resolveHistoryItem(handlerContext.database, noteId);
      if (!item) {
        reply.code(404).send({ error: 'Note not found' });
        return;
      }
      const { crdtManager, storageManager } = handlerContext;
      const sdPath = storageManager.getSDPath(item.sdId);
      const logsDir = getItemLogsDir(sdPath, noteId, item.isTask);
      const historicalDoc = await buildHistoricalDoc(
        logsDir,
        atTs,
        await getPendingHistoryUpdates(handlerContext.database, noteId, item.isTask)
      );
      await crdtManager.loadNote(noteId, item.sdId, item.isTask);
      try {
        let currentDoc = crdtManager.getDocument(noteId);
        if (!currentDoc) {
          reply.code(500).send({ error: 'Failed to load live doc' });
          return;
        }
        const resolved = await resolveLiveDocForEdit(
          noteId,
          item.sdId,
          item.isTask ? 'task' : 'note',
          currentDoc
        );
        if (!resolved.ok) {
          reply.code(resolved.status).send(resolved.body);
          return;
        }
        currentDoc = resolved.doc;
        const historicalContent = historicalDoc.getXmlFragment('content');
        const clonedChildren = collectClonedChildren(historicalContent);
        currentDoc.transact(() => {
          const liveContent = currentDoc.getXmlFragment('content');
          if (liveContent.length > 0) liveContent.delete(0, liveContent.length);
          if (clonedChildren.length > 0) liveContent.insert(0, clonedChildren);
        });
      } finally {
        await crdtManager.unloadNote(noteId);
      }
      return { success: true };
    } catch (error: unknown) {
      reply.code(500).send({ error: error instanceof Error ? error.message : String(error) });
      return;
    }
  });

  // Duplicate a note at a historical state
  assertMutatingEndpointInRegistry('POST', '/cli/notes/:noteId/history/duplicate');
  fastify.post<{
    Params: { noteId: string };
    Body: { at?: number; suffix?: string };
  }>('/cli/notes/:noteId/history/duplicate', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    if (denyUnlessNotesAccess(request, reply)) return;
    const { noteId } = request.params;
    const { at: atTs, suffix = ' (copy)' } = request.body;
    if (atTs === undefined) {
      reply.code(400).send({ error: 'at (timestamp) is required' });
      return;
    }
    try {
      const db = handlerContext.database as SqliteDatabase;
      const note = await db.getNoteRepository().getNote(noteId);
      if (!note) {
        reply.code(404).send({ error: 'Note not found (duplicate only supported for notes)' });
        return;
      }
      const { crdtManager, storageManager, broadcastToAll, profileId } = handlerContext;
      const sdPath = storageManager.getSDPath(note.sdId);
      const logsDir = getItemLogsDir(sdPath, noteId, false);
      const fsAdapter = getSdFileSystem();
      const timelineBuilder = new TimelineBuilder(fsAdapter);
      const pendingUpdates = await getPendingHistoryUpdates(handlerContext.database, noteId, false);
      const sessions: ActivitySession[] = await timelineBuilder.buildTimeline(
        logsDir,
        pendingUpdates
      );
      const reconstructedDoc = await buildHistoricalDoc(logsDir, atTs, pendingUpdates);
      const newNoteId = generateBase32Id();
      await crdtManager.loadNote(newNoteId, note.sdId);
      try {
        const newDoc = crdtManager.getDocument(newNoteId);
        if (newDoc) {
          Y.applyUpdate(newDoc, Y.encodeStateAsUpdate(reconstructedDoc));
          const contentFragment = newDoc.getXmlFragment('content');
          if (contentFragment.length > 0) {
            const firstElement = contentFragment.get(0);
            if (firstElement instanceof Y.XmlElement) {
              const firstText = firstElement.get(0);
              if (firstText instanceof Y.XmlText) {
                const prefix = suffix.trim();
                if (prefix && !String(firstText.toString()).startsWith(prefix)) {
                  firstText.insert(0, prefix + ' ');
                }
              }
            }
          }
        }
        const now = Date.now();
        const prefix = suffix.trim();
        const newTitle = prefix ? `${prefix} ${note.title}` : note.title;
        await db.getNoteRepository().upsertNote({
          id: newNoteId,
          title: newTitle,
          sdId: note.sdId,
          folderId: note.folderId,
          created: now,
          modified: now,
          deleted: false,
          pinned: false,
          contentPreview: note.contentPreview ?? '',
          contentText: note.contentText ?? '',
          headingsJson: note.headingsJson ?? null,
        });
        // Seed history log for the duplicate
        const newLogsDir = getItemLogsDir(sdPath, newNoteId, false);
        const seedWriter = new LogWriter(
          newLogsDir,
          profileId,
          storageManager.getInstanceId(),
          fsAdapter
        );
        let seedSeq = 1;
        for (const session of sessions) {
          for (const update of session.updates) {
            if (update.timestamp <= atTs) {
              await seedWriter.appendRecord(update.timestamp, seedSeq++, update.data);
            }
          }
        }
        await seedWriter.finalize();
        emitLocalEvent(
          'note.created',
          { type: 'note', id: newNoteId },
          { title: note.title, folderId: note.folderId, sdId: note.sdId }
        );
        broadcastToAll('note:created', {
          sdId: note.sdId,
          noteId: newNoteId,
          folderId: note.folderId,
        });
        return { id: newNoteId };
      } finally {
        await crdtManager.unloadNote(newNoteId);
      }
    } catch (error: unknown) {
      reply.code(500).send({ error: error instanceof Error ? error.message : String(error) });
      return;
    }
  });

  // Get comments for a note
  fastify.get<{
    Params: { noteId: string };
    Querystring: { fields?: string };
  }>('/cli/notes/:noteId/comments', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { noteId } = request.params;
    const fieldSelection = resolveCommentFields(request.query.fields);
    if (!fieldSelection.ok) {
      reply.code(400).send({ error: fieldSelection.error });
      return;
    }

    if (denyUnlessNotesAccess(request, reply)) return;

    try {
      const { database } = handlerContext;
      const db = database as SqliteDatabase;
      const noteRepo = db.getNoteRepository();
      const taskRepo = db.getTaskRepository();

      const note = await noteRepo.getNote(noteId);
      if (!note) {
        reply.code(404).send({ error: 'Note not found' });
        return;
      }

      const task = await taskRepo.getTask(noteId);
      if (task) {
        reply.code(404).send({ error: 'Note not found (this is a task, use /cli/tasks)' });
        return;
      }

      if (!isNoteAuthorized(request, note)) {
        reply.code(403).send({ error: 'Not authorized for this note' });
        return;
      }

      const threads = await db.getCommentThreadsForNote(noteId);

      const threadsWithReplies = await Promise.all(
        threads.map(async (thread: CommentThreadCache) => {
          const replies: CommentReplyCache[] = await db.getRepliesForThread(thread.id);
          return projectCommentThread(thread, replies, fieldSelection.includeContentJson);
        })
      );

      return threadsWithReplies;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Create a comment on a note
  assertMutatingEndpointInRegistry('POST', '/cli/notes/:noteId/comments');
  fastify.post<{
    Params: { noteId: string };
    Body: {
      content: string;
      markLine?: number;
      markColStart?: number;
      markColEnd?: number;
      markText?: string;
      format?: string;
      authorName?: string;
    };
  }>('/cli/notes/:noteId/comments', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { noteId } = request.params;
    const {
      content,
      format,
      markLine,
      markColStart,
      markColEnd,
      markText,
      authorName: bodyAuthorName,
    } = request.body;

    if (!content || typeof content !== 'string' || content.trim().length === 0) {
      reply.code(400).send({ error: 'Comment content is required' });
      return;
    }
    const parsedContent = await parseCommentInput(
      content,
      format,
      handlerContext.database as SqliteDatabase
    );
    if (!parsedContent.ok) {
      reply.code(400).send({ error: parsedContent.error });
      return;
    }

    // If any mark param is provided, all three must be present
    const markParamCount = [markLine, markColStart, markColEnd].filter(
      (v) => v !== undefined && v !== null
    ).length;
    if (markParamCount > 0 && markParamCount < 3) {
      reply
        .code(400)
        .send({ error: 'markLine, markColStart, and markColEnd must all be provided together' });
      return;
    }

    if (denyUnlessNotesAccess(request, reply)) return;

    try {
      const { database, crdtManager, broadcastToAll, profileId } = handlerContext;
      const db = database as SqliteDatabase;
      const noteRepo = db.getNoteRepository();
      const taskRepo = db.getTaskRepository();

      const note = await noteRepo.getNote(noteId);
      if (!note) {
        reply.code(404).send({ error: 'Note not found' });
        return;
      }

      const task = await taskRepo.getTask(noteId);
      if (task) {
        reply.code(404).send({ error: 'Note not found (this is a task, use /cli/tasks)' });
        return;
      }

      if (!isNoteAuthorized(request, note)) {
        reply.code(403).send({ error: 'Not authorized for this note' });
        return;
      }

      // body authorName takes precedence over DB state
      const username = bodyAuthorName ?? (await db.getState('username')) ?? 'CLI User';
      const handle = bodyAuthorName
        ? deriveHandle(bodyAuthorName)
        : ((await db.getState('user_handle')) ?? 'cli');

      await crdtManager.loadNote(noteId, note.sdId, false);
      try {
        const noteDoc = crdtManager.getNoteDoc(noteId);

        if (!noteDoc) {
          reply.code(500).send({ error: 'Failed to load note document' });
          return;
        }

        // Build content mark anchors if mark params were provided
        let anchorStart: Uint8Array = new Uint8Array(0);
        let anchorEnd: Uint8Array = new Uint8Array(0);
        let originalText = '';

        const hasMarkParams =
          markLine !== undefined && markColStart !== undefined && markColEnd !== undefined;

        if (hasMarkParams) {
          const fragment = noteDoc.content;
          const ydoc = noteDoc.doc;
          const plainText = extractTextFromFragment(fragment);

          const startOffset = lineColToCharOffset(plainText, markLine, markColStart);
          const endOffset = lineColToCharOffset(plainText, markLine, markColEnd);

          anchorStart = charOffsetToRelativeAnchor(startOffset, fragment, ydoc);
          anchorEnd = charOffsetToRelativeAnchor(endOffset, fragment, ydoc);
          originalText = plainText.slice(startOffset, endOffset);

          if (anchorStart.length === 0 || anchorEnd.length === 0) {
            const lineCount = plainText.split('\n').length;
            reply.code(400).send({
              error: `mark position (line ${markLine}, col ${markColStart}–${markColEnd}) is out of range — note has ${lineCount} line(s) in plain text. Use \`notecove note show --format text\` to see line numbers compatible with --mark-line.`,
            });
            return;
          }

          if (markText !== undefined && markText !== originalText) {
            reply.code(400).send({
              error: `markText mismatch: expected "${originalText}" but got "${markText}"`,
            });
            return;
          }
        }

        const now = Date.now();
        const threadData = {
          noteId,
          anchorStart,
          anchorEnd,
          originalText,
          authorId: profileId,
          authorName: username,
          authorHandle: handle,
          content: '',
          contentJson: parsedContent.contentJson,
          created: now,
          modified: now,
          resolved: false,
        };

        const threadId = noteDoc.addCommentThread(threadData);

        const createdThread = noteDoc.getCommentThread(threadId);
        if (createdThread) {
          await db.upsertCommentThread(threadToCache(createdThread));
        }

        emitLocalEvent(
          'comment.thread_added',
          { type: 'note', id: noteId },
          { itemId: noteId, threadId }
        );
        broadcastToAll('comment.thread_added', noteId, threadId);

        return {
          success: true,
          threadId,
          thread: createdThread,
        };
      } finally {
        await crdtManager.unloadNote(noteId);
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Reply to a comment on a note
  assertMutatingEndpointInRegistry('POST', '/cli/notes/:noteId/comments/:threadId/replies');
  fastify.post<{
    Params: { noteId: string; threadId: string };
    Body: { content: string; format?: string; authorName?: string };
  }>('/cli/notes/:noteId/comments/:threadId/replies', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { noteId, threadId } = request.params;
    const { content, format, authorName: bodyAuthorName } = request.body;

    if (!content || typeof content !== 'string' || content.trim().length === 0) {
      reply.code(400).send({ error: 'Reply content is required' });
      return;
    }
    const parsedContent = await parseCommentInput(
      content,
      format,
      handlerContext.database as SqliteDatabase
    );
    if (!parsedContent.ok) {
      reply.code(400).send({ error: parsedContent.error });
      return;
    }

    if (denyUnlessNotesAccess(request, reply)) return;

    try {
      const { database, crdtManager, broadcastToAll, profileId } = handlerContext;
      const db = database as SqliteDatabase;
      const noteRepo = db.getNoteRepository();
      const taskRepo = db.getTaskRepository();

      const note = await noteRepo.getNote(noteId);
      if (!note) {
        reply.code(404).send({ error: 'Note not found' });
        return;
      }

      const task = await taskRepo.getTask(noteId);
      if (task) {
        reply.code(404).send({ error: 'Note not found (this is a task, use /cli/tasks)' });
        return;
      }

      if (!isNoteAuthorized(request, note)) {
        reply.code(403).send({ error: 'Not authorized for this note' });
        return;
      }

      // body authorName takes precedence over DB state
      const username = bodyAuthorName ?? (await db.getState('username')) ?? 'CLI User';
      const handle = bodyAuthorName
        ? deriveHandle(bodyAuthorName)
        : ((await db.getState('user_handle')) ?? 'cli');

      await crdtManager.loadNote(noteId, note.sdId, false);
      try {
        const noteDoc = crdtManager.getNoteDoc(noteId);

        if (!noteDoc) {
          reply.code(500).send({ error: 'Failed to load note document' });
          return;
        }

        const thread = noteDoc.getCommentThread(threadId);
        if (!thread) {
          reply.code(404).send({ error: 'Comment thread not found' });
          return;
        }

        const now = Date.now();
        const replyData = {
          threadId,
          authorId: profileId,
          authorName: username,
          authorHandle: handle,
          content: '',
          contentJson: parsedContent.contentJson,
          created: now,
          modified: now,
        };

        const replyId = noteDoc.addReply(threadId, replyData);

        const createdReply = noteDoc.getReplies(threadId).find((r) => r.id === replyId);
        if (createdReply) {
          await db.upsertCommentReply(replyToCache(createdReply));
        }

        emitLocalEvent(
          'comment.reply_added',
          { type: 'note', id: noteId },
          { itemId: noteId, threadId, replyId }
        );
        broadcastToAll('comment.reply_added', noteId, threadId, replyId);

        return {
          success: true,
          replyId,
          reply: createdReply,
        };
      } finally {
        await crdtManager.unloadNote(noteId);
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Resolve or reopen a comment thread on a note
  assertMutatingEndpointInRegistry('PATCH', '/cli/notes/:noteId/comments/:threadId');
  fastify.patch<{
    Params: { noteId: string; threadId: string };
    Body: { resolved: boolean };
  }>('/cli/notes/:noteId/comments/:threadId', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { noteId, threadId } = request.params;
    const { resolved } = request.body;

    if (typeof resolved !== 'boolean') {
      reply.code(400).send({ error: "'resolved' must be a boolean" });
      return;
    }

    if (denyUnlessNotesAccess(request, reply)) return;

    try {
      const { database, crdtManager, broadcastToAll, profileId } = handlerContext;
      const db = database as SqliteDatabase;
      const noteRepo = db.getNoteRepository();
      const taskRepo = db.getTaskRepository();

      const note = await noteRepo.getNote(noteId);
      if (!note) {
        reply.code(404).send({ error: 'Note not found' });
        return;
      }

      const task = await taskRepo.getTask(noteId);
      if (task) {
        reply.code(404).send({ error: 'Note not found (this is a task, use /cli/tasks)' });
        return;
      }

      if (!isNoteAuthorized(request, note)) {
        reply.code(403).send({ error: 'Not authorized for this note' });
        return;
      }

      await crdtManager.loadNote(noteId, note.sdId, false);
      try {
        const noteDoc = crdtManager.getNoteDoc(noteId);

        if (!noteDoc) {
          reply.code(500).send({ error: 'Failed to load note document' });
          return;
        }

        const thread = noteDoc.getCommentThread(threadId);
        if (!thread) {
          reply.code(404).send({ error: 'Comment thread not found' });
          return;
        }

        const updates: { resolved: boolean; resolvedBy?: string; resolvedAt?: number } = {
          resolved,
        };
        if (resolved) {
          updates.resolvedBy = profileId;
          updates.resolvedAt = Date.now();
        }

        noteDoc.updateCommentThread(threadId, updates);

        const updatedThread = noteDoc.getCommentThread(threadId);
        if (updatedThread) {
          await db.upsertCommentThread(threadToCache(updatedThread));
        }

        emitLocalEvent(
          'comment.thread_updated',
          { type: 'note', id: noteId },
          { itemId: noteId, threadId }
        );
        broadcastToAll('comment.thread_updated', noteId, threadId);

        return {
          success: true,
          thread: updatedThread,
        };
      } finally {
        await crdtManager.unloadNote(noteId);
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Search notes and tasks
  fastify.get<{
    Querystring: {
      q: string;
      type?: 'all' | 'notes' | 'tasks';
      folder?: string;
      limit?: string;
      offset?: string;
    };
  }>('/cli/search', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const {
      q: query,
      type = 'all',
      folder: folderId,
      limit: limitStr,
      offset: offsetStr,
    } = request.query;
    const limit = limitStr ? parseInt(limitStr, 10) : 50;
    const offset = offsetStr ? parseInt(offsetStr, 10) : 0;

    if (!query || query.trim() === '') {
      reply.code(400).send({ error: 'Query parameter "q" is required' });
      return;
    }

    if (isNaN(limit) || limit < 1 || limit > 1000) {
      reply.code(400).send({ error: 'Limit must be between 1 and 1000' });
      return;
    }

    if (isNaN(offset) || offset < 0 || offset > 10000) {
      reply.code(400).send({ error: 'Offset must be between 0 and 10000' });
      return;
    }

    try {
      const { database } = handlerContext;
      const db = database as SqliteDatabase;

      // Get search results based on type
      let results: Array<{
        id: string;
        type: 'note' | 'task';
        title: string;
        snippet: string;
        folderId: string | null;
        modified: number;
        sdId: string;
      }> = [];

      // Fetch enough records to support offset after authorization filtering.
      // Authorization filtering happens post-query, so we fetch limit+offset records
      // from the DB, apply the filter, then slice [offset:offset+limit].
      const dbFetchLimit = limit + offset;

      if (type === 'all') {
        // Search both notes and tasks
        const unifiedResults = await db.searchUnified(query, dbFetchLimit);

        // Filter by scope: tasks by project, notes by SD
        const authorizedResults = unifiedResults.filter((r) => {
          if (r.type === 'task') {
            return isProjectAuthorized(request, r.projectId);
          }
          // Notes: require notes access and SD authorization
          return isNoteAuthorized(request, { sdId: r.sdId, folderId: r.folderId });
        });

        results = authorizedResults.slice(offset, offset + limit).map((r) => {
          const base = {
            id: r.type === 'note' ? r.noteId : r.taskId,
            type: r.type,
            title: r.title,
            snippet: r.snippet,
            folderId: r.folderId,
            modified: r.modified,
            sdId: r.sdId,
          };
          if (r.type === 'task') {
            return {
              ...base,
              slug: formatTaskSlug(r.projectSlugPrefix, r.taskId, MIN_UNIQUE_PREFIX_LENGTH),
            };
          }
          return base;
        });
      } else if (type === 'notes') {
        // Require notes access for note search
        if (denyUnlessNotesAccess(request, reply)) return;

        // Search only notes
        const noteResults = await db.searchNotes(query, dbFetchLimit);

        // Filter by scope, then apply offset
        const authorizedResults = noteResults.filter((r) =>
          isNoteAuthorized(request, { sdId: r.sdId, folderId: r.folderId })
        );

        results = authorizedResults.slice(offset, offset + limit).map((r) => ({
          id: r.noteId,
          type: 'note' as const,
          title: r.title,
          snippet: r.snippet,
          folderId: r.folderId,
          modified: r.modified,
          sdId: r.sdId,
        }));
      } else if (type === 'tasks') {
        // Search only tasks
        const taskRepo = db.getTaskRepository();
        const taskResults = await taskRepo.searchTasksWithSnippet(query, dbFetchLimit);

        results = taskResults
          .filter((r) => {
            if (r.type !== 'task') return false;
            return isProjectAuthorized(request, r.projectId);
          })
          .slice(offset, offset + limit)
          .map((r) => {
            // UnifiedSearchResult is a union type - narrow to task type
            if (r.type !== 'task') throw new Error('Expected task result');
            return {
              id: r.taskId,
              type: 'task' as const,
              title: r.title,
              snippet: r.snippet,
              folderId: r.folderId,
              modified: r.modified,
              sdId: r.sdId,
              slug: formatTaskSlug(r.projectSlugPrefix, r.taskId, MIN_UNIQUE_PREFIX_LENGTH),
            };
          });
      }

      // Filter by folder if specified
      if (folderId) {
        results = results.filter((r) => r.folderId === folderId);
      }

      return { results };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Open note, task, or folder in desktop app
  fastify.post<{
    Body: {
      noteId?: string;
      headingId?: string;
      taskId?: string;
      folderId?: string;
      noteOnly?: boolean;
    };
  }>('/cli/open', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { noteId, headingId, taskId, folderId, noteOnly } = request.body;

    if (!noteId && !folderId && !taskId) {
      reply.code(400).send({ error: 'noteId, taskId, or folderId is required' });
      return;
    }

    try {
      const { database, createWindowFn, crdtManager } = handlerContext;
      const db = database as SqliteDatabase;

      if (folderId) {
        // Open folder in desktop app
        const folder = await db.getFolder(folderId);
        if (!folder) {
          reply.code(404).send({ error: 'Folder not found' });
          return;
        }

        if (createWindowFn) {
          raiseWindow(createWindowFn({ folderId }));
        }

        return { success: true };
      }

      const { openedEventDebouncer } = handlerContext;

      if (taskId) {
        // Explicit task open: verify the task exists and open in task detail view
        const task = await db.getTaskRepository().getTask(taskId);
        if (!task) {
          reply.code(404).send({ error: 'Task not found' });
          return;
        }
        if (!isTaskAuthorized(request, task)) {
          reply.code(403).send({ error: 'Not authorized for this task' });
          return;
        }
        if (createWindowFn) {
          raiseWindow(createWindowFn({ minimal: true, taskId }));
        }
        if (openedEventDebouncer.shouldEmit('task', taskId)) {
          emitLocalEvent(
            'task.opened',
            { type: 'task', id: taskId },
            withVectorClock(crdtManager, taskId, { openSource: 'cli' })
          );
        }
        return { success: true };
      }

      // Open note/task by noteId
      // Verify note/task exists
      const note = await database.getNote(noteId!);
      if (!note) {
        reply.code(404).send({ error: 'Note or task not found' });
        return;
      }

      // Check authorization: if it's a task, check project auth; if a note, check note auth
      const task = await db.getTaskRepository().getTask(noteId!);
      if (task) {
        // noteOnly: reject task IDs — caller wants only notes
        if (noteOnly) {
          reply.code(422).send({
            error:
              'ID refers to a task, not a note. Use `notecove task open <id>` to open a task, or `notecove open <id>` to open any item.',
          });
          return;
        }
        if (!isTaskAuthorized(request, task)) {
          reply.code(403).send({ error: 'Not authorized for this task' });
          return;
        }
        // Smart-route: open task in task detail view
        if (createWindowFn) {
          raiseWindow(createWindowFn({ minimal: true, taskId: noteId! }));
        }
        if (openedEventDebouncer.shouldEmit('task', noteId!)) {
          emitLocalEvent(
            'task.opened',
            { type: 'task', id: noteId! },
            withVectorClock(crdtManager, noteId!, { openSource: 'cli' })
          );
        }
      } else {
        if (!isNoteAuthorized(request, note)) {
          reply.code(403).send({ error: 'Not authorized for this note' });
          return;
        }
        // Open note in note editor
        if (createWindowFn) {
          raiseWindow(
            createWindowFn({
              noteId: noteId!,
              ...(headingId && { headingId }),
              minimal: true,
            })
          );
        }
        if (openedEventDebouncer.shouldEmit('note', noteId!)) {
          emitLocalEvent(
            'note.opened',
            { type: 'note', id: noteId! },
            withVectorClock(crdtManager, noteId!, { openSource: 'cli' })
          );
        }
      }

      return { success: true };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Helper: compute folder path by walking parent chain via database (DB-first)
  async function computeFolderPathFromDB(folderId: string): Promise<string> {
    if (!handlerContext) return '';
    const { database } = handlerContext;
    const parts: string[] = [];
    let currentId: string | null = folderId;
    while (currentId) {
      const f = await database.getFolder(currentId);
      if (!f) break;
      parts.unshift(f.name);
      currentId = f.parentId;
    }
    return parts.join('/');
  }

  // Helper: find folder in database (for read-only paths — DB-first, no CRDT load)
  async function findFolderInDB(
    folderId: string
  ): Promise<{ sdId: string; folder: FolderCache } | null> {
    if (!handlerContext) return null;
    const { database } = handlerContext;
    const folder = await database.getFolder(folderId);
    if (folder && !folder.deleted) {
      return { sdId: folder.sdId, folder };
    }
    return null;
  }

  // Helper: find which SD contains a folder, loading CRDT for write operations
  // Uses DB to locate the SD (avoids loading CRDT for every SD), then loads CRDT for that SD only
  async function findFolderSD(
    folderId: string
  ): Promise<{ sdId: string; folderTree: FolderTreeDoc } | null> {
    if (!handlerContext) return null;
    const { database, crdtManager } = handlerContext;
    // DB-first: use database to find which SD owns this folder
    const folder = await database.getFolder(folderId);
    if (!folder || folder.deleted) return null;
    const folderTree = await crdtManager.loadFolderTree(folder.sdId);
    const crdtFolder = folderTree.getFolder(folderId);
    if (crdtFolder && !crdtFolder.deleted) {
      return { sdId: folder.sdId, folderTree };
    }
    return null;
  }

  // List folders (enhanced with counts and path)
  fastify.get('/cli/folders', async (_request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    // Require notes access for folder operations
    if (!hasNotesAccess(_request)) {
      reply.code(403).send({ error: 'Notes access not authorized' });
      return;
    }

    try {
      // DB-first: read folders from SQLite cache, no CRDT load needed
      const { database } = handlerContext;

      const sds = await database.getAllStorageDirs();
      // Filter to authorized SDs only
      const authorizedSds = sds.filter((sd) => isSdAuthorized(_request, sd.id));
      const taskRepo = (database as SqliteDatabase).getTaskRepository();

      const allFolders = await Promise.all(
        authorizedSds.map(async (sd) => {
          const folders = await database.getVisibleFoldersBySd(sd.id);

          const enrichedFolders = await Promise.all(
            folders.map(async (folder) => {
              const noteCount = await database.getNoteCountForFolder(sd.id, folder.id);
              const tasks = await taskRepo.listTasks({ folderId: folder.id, sdId: sd.id });
              const children = await database.getChildFolders(folder.id);
              const folderPath = await computeFolderPathFromDB(folder.id);

              return {
                ...folder,
                noteCount,
                taskCount: tasks.length,
                childCount: children.length,
                path: folderPath,
              };
            })
          );

          return {
            sdId: sd.id,
            sdName: sd.name,
            folders: enrichedFolders,
          };
        })
      );

      return { folders: allFolders };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Get single folder details
  fastify.get<{ Params: { id: string } }>('/cli/folders/:id', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    // Require notes access for folder operations
    if (denyUnlessNotesAccess(request, reply)) return;

    try {
      // DB-first: use database to find folder and its SD, no CRDT load needed for reads
      const { database } = handlerContext;
      const { id: folderId } = request.params;
      const taskRepo = (database as SqliteDatabase).getTaskRepository();

      const result = await findFolderInDB(folderId);
      if (!result) {
        reply.code(404).send({ error: `Folder ${folderId} not found` });
        return;
      }

      const { sdId: foundSdId, folder } = result;

      // Verify SD is authorized
      if (denyUnlessSdAuthorized(request, reply, foundSdId)) return;
      const noteCount = await database.getNoteCountForFolder(foundSdId, folderId);
      const tasks = await taskRepo.listTasks({ folderId, sdId: foundSdId });
      const children = await database.getChildFolders(folderId);
      const folderPath = await computeFolderPathFromDB(folderId);

      return {
        folder: {
          ...folder,
          noteCount,
          taskCount: tasks.length,
          childCount: children.length,
          path: folderPath,
          children: children.map((c) => ({
            id: c.id,
            name: c.name,
            order: c.order,
          })),
        },
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Create folder
  assertMutatingEndpointInRegistry('POST', '/cli/folders');
  fastify.post<{ Body: { name: string; parentId?: string | null; sdId: string } }>(
    '/cli/folders',
    async (request, reply) => {
      if (!handlerContext) {
        reply.code(503).send({ error: 'Server not ready' });
        return;
      }

      // Require notes access for folder operations
      if (denyUnlessNotesAccess(request, reply)) return;

      try {
        const { database, crdtManager, broadcastToAll } = handlerContext;
        const { name, parentId = null, sdId: targetSdId } = request.body;

        // Verify target SD is authorized
        if (denyUnlessSdAuthorized(request, reply, targetSdId)) return;

        if (!name || name.trim().length === 0) {
          reply.code(400).send({ error: 'Folder name cannot be empty' });
          return;
        }

        if (!targetSdId) {
          reply.code(400).send({ error: 'sdId is required' });
          return;
        }

        const trimmedName = name.trim();
        const folderTree = await crdtManager.loadFolderTree(targetSdId);

        // Check for name conflicts with siblings
        const siblings =
          parentId === null ? folderTree.getRootFolders() : folderTree.getChildFolders(parentId);
        const nameConflict = siblings.some(
          (f) => f.name.toLowerCase() === trimmedName.toLowerCase()
        );
        if (nameConflict) {
          reply
            .code(409)
            .send({ error: `A folder named "${trimmedName}" already exists in this location` });
          return;
        }

        // Generate new folder ID and compute order
        const folderId = generateBase32Id();
        const sortedSiblings = [...siblings].sort((a, b) =>
          a.name.toLowerCase().localeCompare(b.name.toLowerCase())
        );
        const insertIndex = sortedSiblings.findIndex(
          (f) => f.name.toLowerCase().localeCompare(trimmedName.toLowerCase()) > 0
        );
        const alphabeticalPosition = insertIndex === -1 ? sortedSiblings.length : insertIndex;

        const maxOrder = siblings.reduce((max, f) => Math.max(max, f.order), -1);
        const tempOrder = maxOrder + 1;

        const folderData = {
          id: folderId,
          name: trimmedName,
          parentId,
          sdId: targetSdId,
          order: tempOrder,
          deleted: false,
        };

        // Update CRDT
        folderTree.createFolder(folderData);
        if (siblings.length > 0) {
          folderTree.reorderFolder(folderId, alphabeticalPosition);
        }

        // Update SQLite cache
        const updatedFolder = folderTree.getFolder(folderId);
        if (updatedFolder) {
          const allSiblings = folderTree.getSiblings(folderId);
          for (const sibling of allSiblings) {
            await database.upsertFolder(sibling);
          }
        }

        emitLocalEvent(
          'folder.updated',
          { type: 'folder', id: folderId },
          { sdId: targetSdId, operation: 'create', folderId }
        );
        broadcastToAll('folder.updated', { sdId: targetSdId, operation: 'create', folderId });

        return {
          folder: {
            ...folderTree.getFolder(folderId)!,
            noteCount: 0,
            taskCount: 0,
            childCount: 0,
            path: await computeFolderPathFromDB(folderId),
          },
        };
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        reply.code(500).send({ error: message });
        return;
      }
    }
  );

  // Rename folder
  assertMutatingEndpointInRegistry('PATCH', '/cli/folders/:id');
  fastify.patch<{ Params: { id: string }; Body: { name: string } }>(
    '/cli/folders/:id',
    async (request, reply) => {
      if (!handlerContext) {
        reply.code(503).send({ error: 'Server not ready' });
        return;
      }

      // Require notes access for folder operations
      if (denyUnlessNotesAccess(request, reply)) return;

      try {
        const { database, broadcastToAll } = handlerContext;
        const { id: folderId } = request.params;
        const { name: newName } = request.body;

        if (!newName || newName.trim().length === 0) {
          reply.code(400).send({ error: 'Folder name cannot be empty' });
          return;
        }

        const trimmedName = newName.trim();

        const result = await findFolderSD(folderId);
        if (!result) {
          reply.code(404).send({ error: `Folder ${folderId} not found` });
          return;
        }

        const { sdId: foundSdId, folderTree } = result;

        // Verify SD is authorized
        if (denyUnlessSdAuthorized(request, reply, foundSdId)) return;
        const folder = folderTree.getFolder(folderId)!;

        // Check for name conflicts with siblings
        const siblings =
          folder.parentId === null
            ? folderTree.getRootFolders()
            : folderTree.getChildFolders(folder.parentId);
        const nameConflict = siblings.some(
          (f) => f.id !== folderId && f.name.toLowerCase() === trimmedName.toLowerCase()
        );
        if (nameConflict) {
          reply
            .code(409)
            .send({ error: `A folder named "${trimmedName}" already exists in this location` });
          return;
        }

        // Update CRDT
        folderTree.updateFolder(folderId, { name: trimmedName });

        // Update SQLite cache
        await database.upsertFolder({
          ...folder,
          name: trimmedName,
        });

        emitLocalEvent(
          'folder.updated',
          { type: 'folder', id: folderId },
          { sdId: foundSdId, operation: 'rename', folderId }
        );
        broadcastToAll('folder.updated', { sdId: foundSdId, operation: 'rename', folderId });

        return {
          folder: {
            ...folderTree.getFolder(folderId)!,
            path: await computeFolderPathFromDB(folderId),
          },
        };
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        reply.code(500).send({ error: message });
        return;
      }
    }
  );

  // Delete folder
  assertMutatingEndpointInRegistry('DELETE', '/cli/folders/:id');
  fastify.delete<{ Params: { id: string }; Querystring: { recursive?: string } }>(
    '/cli/folders/:id',
    async (request, reply) => {
      if (!handlerContext) {
        reply.code(503).send({ error: 'Server not ready' });
        return;
      }

      // Require notes access for folder operations
      if (denyUnlessNotesAccess(request, reply)) return;

      try {
        const { database, crdtManager, broadcastToAll } = handlerContext;
        const { id: folderId } = request.params;
        const recursive = request.query.recursive === 'true';

        const result = await findFolderSD(folderId);
        if (!result) {
          reply.code(404).send({ error: `Folder ${folderId} not found` });
          return;
        }

        const { sdId: foundSdId, folderTree } = result;

        // Verify SD is authorized
        if (denyUnlessSdAuthorized(request, reply, foundSdId)) return;
        const folder = folderTree.getFolder(folderId)!;

        // Check if folder is used as a project default
        const projectsUsingFolder = await (
          database as SqliteDatabase
        ).getProjectsUsingFolderAsDefault(folderId);
        if (projectsUsingFolder.length > 0) {
          const projectNames = projectsUsingFolder.map((p: { name: string }) => p.name).join(', ');
          reply.code(409).send({
            error:
              `Cannot delete folder: it is the default folder for project(s): ${projectNames}. ` +
              `Please change the default folder in project settings first.`,
          });
          return;
        }

        const parentFolderId = folder.parentId;
        const mode = recursive ? 'cascade' : 'reparent';

        if (mode === 'cascade') {
          // Get all descendants before deleting
          const descendants = folderTree.getDescendants(folderId);
          const allFolderIds = [folderId, ...descendants.map((d) => d.id)];

          // Move all notes from all deleted folders to the parent folder
          for (const deletedFolderId of allFolderIds) {
            const notes = await database.getNotesByFolder(deletedFolderId);
            for (const note of notes) {
              // Update CRDT metadata
              let noteDoc = crdtManager.getNoteDoc(note.id);
              let loadedHere = false;
              if (!noteDoc) {
                await crdtManager.loadNote(note.id, foundSdId);
                loadedHere = true;
                noteDoc = crdtManager.getNoteDoc(note.id);
              }
              try {
                if (noteDoc) {
                  noteDoc.updateMetadata({ folderId: parentFolderId, modified: Date.now() });
                }
              } finally {
                if (loadedHere) {
                  await crdtManager.unloadNote(note.id);
                }
              }
              await database.upsertNote({
                ...note,
                folderId: parentFolderId,
                modified: Date.now(),
              });
            }
          }

          // Delete all folders
          for (const deletedFolderId of allFolderIds) {
            const folderToDelete = folderTree.getFolder(deletedFolderId);
            if (folderToDelete) {
              folderTree.deleteFolder(deletedFolderId);
              await database.upsertFolder({ ...folderToDelete, deleted: true });
            }
          }
        } else {
          // Reparent mode: move notes and children to parent
          const notes = await database.getNotesByFolder(folderId);
          for (const note of notes) {
            let noteDoc = crdtManager.getNoteDoc(note.id);
            let loadedHere = false;
            if (!noteDoc) {
              await crdtManager.loadNote(note.id, foundSdId);
              loadedHere = true;
              noteDoc = crdtManager.getNoteDoc(note.id);
            }
            try {
              if (noteDoc) {
                noteDoc.updateMetadata({ folderId: parentFolderId, modified: Date.now() });
              }
            } finally {
              if (loadedHere) {
                await crdtManager.unloadNote(note.id);
              }
            }
            await database.upsertNote({
              ...note,
              folderId: parentFolderId,
              modified: Date.now(),
            });
          }

          // Move child folders to parent
          const children = folderTree.getChildFolders(folderId);
          for (const child of children) {
            folderTree.updateFolder(child.id, { parentId: parentFolderId });
            await database.upsertFolder({ ...child, parentId: parentFolderId });
          }

          // Delete just this folder
          folderTree.deleteFolder(folderId);
          await database.upsertFolder({ ...folder, deleted: true });
        }

        emitLocalEvent(
          'folder.updated',
          { type: 'folder', id: folderId },
          { sdId: foundSdId, operation: 'delete', folderId }
        );
        broadcastToAll('folder.updated', { sdId: foundSdId, operation: 'delete', folderId });

        return { success: true };
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        reply.code(500).send({ error: message });
        return;
      }
    }
  );

  // Move folder to a new parent (or root)
  assertMutatingEndpointInRegistry('POST', '/cli/folders/:id/move');
  fastify.post<{ Params: { id: string }; Body: { newParentId: string | null } }>(
    '/cli/folders/:id/move',
    async (request, reply) => {
      if (!handlerContext) {
        reply.code(503).send({ error: 'Server not ready' });
        return;
      }

      if (denyUnlessNotesAccess(request, reply)) return;

      try {
        const { database, broadcastToAll } = handlerContext;
        const { id: folderId } = request.params;
        const { newParentId } = request.body;

        const result = await findFolderSD(folderId);
        if (!result) {
          reply.code(404).send({ error: `Folder ${folderId} not found` });
          return;
        }

        const { sdId: foundSdId, folderTree } = result;

        if (denyUnlessSdAuthorized(request, reply, foundSdId)) return;

        // Prevent cross-SD moves
        if (newParentId !== null) {
          const parentResult = await findFolderSD(newParentId);
          if (!parentResult) {
            reply.code(404).send({ error: `Parent folder ${newParentId} not found` });
            return;
          }
          if (parentResult.sdId !== foundSdId) {
            const [sourceSd, targetSd] = await Promise.all([
              database.getStorageDir(foundSdId),
              database.getStorageDir(parentResult.sdId),
            ]);
            const sourceName = sourceSd?.name ?? foundSdId;
            const targetName = targetSd?.name ?? parentResult.sdId;
            reply.code(400).send({
              error: 'Cannot move folder across storage directory boundaries.',
              context:
                `  Source SD: ${sourceName}\n  Target SD: ${targetName}\n` +
                "Use 'folder create' + 'note edit --folder' to migrate contents manually.",
            });
            return;
          }
        }

        // Prevent circular reference (folder becoming its own descendant)
        if (newParentId !== null) {
          const isDescendant = (ancestorId: string, descendantId: string): boolean => {
            let current = folderTree.getFolder(descendantId);
            while (current) {
              if (current.id === ancestorId) return true;
              if (current.parentId === null) break;
              current = folderTree.getFolder(current.parentId);
            }
            return false;
          };

          if (isDescendant(folderId, newParentId)) {
            reply.code(400).send({ error: 'Cannot move folder to be its own descendant' });
            return;
          }
        }

        // Check for name conflicts in the target parent
        const folder = folderTree.getFolder(folderId)!;
        const targetSiblings =
          newParentId === null
            ? folderTree.getRootFolders()
            : folderTree.getChildFolders(newParentId);
        const nameConflict = targetSiblings.some(
          (f) => f.id !== folderId && f.name.toLowerCase() === folder.name.toLowerCase()
        );
        if (nameConflict) {
          reply.code(409).send({
            error: `A folder named "${folder.name}" already exists in the target location`,
          });
          return;
        }

        // Calculate new order (append to end of siblings)
        const maxOrder = targetSiblings
          .filter((f) => f.id !== folderId)
          .reduce((max, f) => Math.max(max, f.order), -1);
        const newOrder = maxOrder + 1;

        // Update CRDT
        folderTree.updateFolder(folderId, { parentId: newParentId, order: newOrder });

        // Update SQLite cache
        await database.upsertFolder({ ...folder, parentId: newParentId, order: newOrder });

        emitLocalEvent(
          'folder.updated',
          { type: 'folder', id: folderId },
          { sdId: foundSdId, operation: 'move', folderId }
        );
        broadcastToAll('folder.updated', { sdId: foundSdId, operation: 'move', folderId });

        return {
          folder: {
            ...folderTree.getFolder(folderId)!,
            path: await computeFolderPathFromDB(folderId),
          },
        };
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        reply.code(500).send({ error: message });
        return;
      }
    }
  );

  // Reindex all note indexes (tags, links, task-links) from content_text
  fastify.post('/cli/tools/reindex-indexes', async (_request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    try {
      const { database } = handlerContext;
      const db = database as SqliteDatabase;

      const rows = await db.getAdapter().all<{ id: string; content_text: string }>(
        `SELECT id, content_text FROM notes
         WHERE deleted = 0 AND content_text IS NOT NULL AND content_text != ''`
      );

      let count = 0;
      for (const row of rows) {
        try {
          await syncNoteIndexes(database, row.id, row.content_text);
          count++;
        } catch (err) {
          console.error(`[CLI Server] reindex-indexes: failed for note ${row.id}:`, err);
        }
      }

      return { success: true, count };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // REST endpoint: recent events from the ring buffer (non-streaming, for polling / MCP use)
  fastify.get<{
    Querystring: { since?: string; limit?: string; types?: string };
  }>('/cli/events/recent', async (request, reply) => {
    if (denyUnlessEventsAccess(request, reply)) return;

    if (!handlerContext?.eventBus) {
      reply.code(503).send({ error: 'Event bus not ready' });
      return;
    }

    const sinceParam = request.query.since;
    const afterSeq = sinceParam !== undefined ? parseInt(sinceParam, 10) : 0;
    const limitParam = request.query.limit;
    const maxEvents = limitParam !== undefined ? Math.max(1, parseInt(limitParam, 10)) : 100;

    // Parse optional types filter
    const typePatterns: string[] = request.query.types
      ? request.query.types
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      : [];

    let events = handlerContext.eventBus.getEventsSince(isNaN(afterSeq) ? 0 : afterSeq);

    // Apply types filter
    if (typePatterns.length > 0) {
      events = events.filter((event) =>
        typePatterns.some((pattern) => {
          if (pattern === '*') return true;
          if (pattern.endsWith('.*')) return event.type.startsWith(pattern.slice(0, -2) + '.');
          return event.type === pattern;
        })
      );
    }

    // Apply limit — take the last N (most recent)
    if (events.length > maxEvents) {
      events = events.slice(events.length - maxEvents);
    }

    reply.send({ events });
  });

  // SSE events stream
  fastify.get<{ Querystring: { types?: string; detail?: string } }>(
    '/cli/events',
    async (request, reply) => {
      // Require events:subscribe permission
      if (denyUnlessEventsAccess(request, reply)) return;

      if (!handlerContext?.eventBus) {
        reply.code(503).send({ error: 'Event bus not ready' });
        return;
      }

      // Parse optional ?detail= parameter (minimal | full); default = minimal
      const detailParam = request.query.detail ?? 'minimal';
      if (detailParam !== 'minimal' && detailParam !== 'full') {
        reply
          .code(400)
          .send({ error: `Invalid detail value: "${detailParam}". Must be "minimal" or "full".` });
        return;
      }
      const detailFull = detailParam === 'full';

      // Parse optional ?types= filter (comma-separated patterns, e.g. "task.*,note.created")
      const typePatterns: string[] = request.query.types
        ? request.query.types
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean)
        : [];

      // Upgrade to SSE
      reply.raw.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      reply.raw.flushHeaders?.();
      reply.hijack();

      // Fetch current DB state for the event's entity (for detail=full)
      const fetchSnapshot = async (
        event: NotecoveEvent
      ): Promise<Record<string, unknown> | null> => {
        if (!handlerContext) return null;
        const { item } = event;
        if (!item?.id) return null;
        try {
          let snapshot: Record<string, unknown> | null = null;
          if (item.type === 'task') {
            const taskRepo = (handlerContext.database as SqliteDatabase).getTaskRepository();
            snapshot = (await taskRepo.getTask(item.id)) as Record<string, unknown> | null;
          } else if (item.type === 'note') {
            const noteRepo = (handlerContext.database as SqliteDatabase).getNoteRepository();
            snapshot = (await noteRepo.getNote(item.id)) as Record<string, unknown> | null;
          }
          if (snapshot && typeof snapshot['sdId'] === 'string') {
            const sdId = snapshot['sdId'];
            const allSds = await (handlerContext.database as SqliteDatabase).getAllStorageDirs();
            const sd = allSds.find((s) => s.id === sdId);
            const sdEncrypted = !!sd?.encrypted;
            snapshot = {
              ...snapshot,
              sdEncrypted,
              sdLocked: sdEncrypted && !!handlerContext.sdLifecycle?.isLocked(sdId),
            };
          }
          return snapshot;
        } catch {
          // Best-effort: return null on any DB error
        }
        return null;
      };

      // Helper: write one SSE event frame using seq as the SSE id: cursor
      const writeFrame = (event: NotecoveEvent, snapshot?: Record<string, unknown> | null) => {
        const sseId = event.seq ?? event.id;
        if (snapshot !== undefined) {
          const enriched = { ...event, snapshot };
          reply.raw.write(`id: ${sseId}\ndata: ${JSON.stringify(enriched)}\n\n`);
        } else {
          reply.raw.write(`id: ${sseId}\ndata: ${JSON.stringify(event)}\n\n`);
        }
      };

      // Subscribe to the event bus (one subscription per pattern, deduplicated by event ID)
      const seenIds = new Set<string>();
      const sendEvent = (event: NotecoveEvent) => {
        if (seenIds.has(event.id)) return;
        seenIds.add(event.id);
        if (detailFull) {
          // Fetch snapshot asynchronously then write the enriched event
          fetchSnapshot(event)
            .then((snapshot) => {
              writeFrame(event, snapshot);
            })
            .catch(() => {
              writeFrame(event, null);
            });
        } else {
          writeFrame(event);
        }
      };

      const patterns = typePatterns.length > 0 ? typePatterns : ['*'];

      // Replay buffered events if client reconnected with Last-Event-ID
      const lastEventIdHeader = request.headers['last-event-id'];
      if (lastEventIdHeader !== undefined) {
        const afterSeq = parseInt(String(lastEventIdHeader), 10);
        if (!isNaN(afterSeq)) {
          const buffered = handlerContext.eventBus.getEventsSince(afterSeq);
          for (const event of buffered) {
            // Apply types filter to replayed events
            const matchesFilter =
              typePatterns.length === 0 ||
              typePatterns.some((pattern) => {
                if (pattern === '*') return true;
                if (pattern.endsWith('.*'))
                  return event.type.startsWith(pattern.slice(0, -2) + '.');
                return event.type === pattern;
              });
            if (!matchesFilter) continue;
            seenIds.add(event.id);
            if (detailFull) {
              fetchSnapshot(event)
                .then((snapshot) => {
                  writeFrame(event, snapshot);
                })
                .catch(() => {
                  writeFrame(event, null);
                });
            } else {
              writeFrame(event);
            }
          }
        }
      }

      const unsubscribers = patterns.map((pattern) =>
        handlerContext!.eventBus.on(pattern, sendEvent)
      );

      // Send a sentinel comment after replay and subscription are both active.
      // Clients can wait for this before emitting events to ensure they won't miss anything.
      // SSE comment lines (starting with ":") are ignored by event listeners but flush through
      // buffered HTTP streams, making them ideal as connection-established signals.
      reply.raw.write(': connected\n\n');

      // Clean up subscriptions when client disconnects
      request.raw.on('close', () => {
        for (const unsub of unsubscribers) unsub();
      });
    }
  );

  // Inter-instance file routing: called by a newly launched process when a running
  // instance is already open. No auth required — the Unix socket is user-restricted.
  fastify.post<{ Body: { filePath?: string } }>('/instance/open-file', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { filePath } = request.body;
    if (!filePath) {
      reply.code(400).send({ error: 'filePath is required' });
      return;
    }

    // Bring the app to the foreground and target only the most recently focused main window.
    // Skip focus/show in headless test mode (OS focus steal during e2e runs) and in the
    // headless daemon (no window to raise; handlerContext.createWindow() below throws by
    // design in that mode anyway — see daemon-main.ts).
    const isHeadless = isHeadlessTestRun() || isHeadlessDaemon();
    if (!isHeadless) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- see import comment above
      const { app } = require('electron') as typeof import('electron');
      app.focus({ steal: true });
    }
    let target = openFileTargetFn ? openFileTargetFn() : null;
    if (!target) {
      // No main window exists — create one for the import
      target = handlerContext.createWindow();
    }
    if (!target.isDestroyed()) {
      if (!isHeadless) {
        target.show();
        target.focus();
      }
      target.webContents.send('import:openFile', filePath);
    }

    return { ok: true };
  });

  // ─── Semantic search endpoints ───────────────────────────────────────────────

  /**
   * POST /cli/search/advanced
   *
   * Advanced search using FilterConfig + SortConfig (mirrors the Advanced Search
   * dialog). Accepts a CLI-friendly request body with:
   *   - filter: FilterConfig (tags by name via tagFilter.includeTagNames/excludeTagNames)
   *   - sort: SortConfig
   *   - limit?: number (default 50)
   *   - offset?: number (default 0)
   *   - projectSlugs?: string[] — resolved to statesByProject + typesByProject
   *   - stateNames?: string[] — state names scoped to projectSlugs
   *   - taskTypeNames?: string[] — type names scoped to projectSlugs
   *
   * When semanticQuery is set, requires semantic search to be enabled (422 otherwise).
   */
  fastify.post<{
    Body: {
      filter: FilterConfig;
      sort: SortConfig;
      limit?: number;
      offset?: number;
      projectSlugs?: string[];
      stateNames?: string[];
      taskTypeNames?: string[];
    };
  }>('/cli/search/advanced', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const body = request.body;
    if (!body || !body.filter || !body.sort) {
      reply.code(400).send({ error: 'Request body must include "filter" and "sort" fields' });
      return;
    }

    const { filter, sort } = body;
    const limit = body.limit ?? 50;
    const offset = body.offset ?? 0;

    try {
      const { database } = handlerContext;
      const db = database as SqliteDatabase;

      // If semanticQuery is set, verify semantic search is enabled
      if (filter.semanticQuery) {
        const enabled = await database.getState(AppStateKey.SemanticSearchEnabled);
        if (enabled === 'false' || !handlerContext.semanticSearchService) {
          reply.code(422).send({
            error: 'semantic_search_disabled',
            message:
              'Semantic search is not enabled. Enable it in the desktop app Settings > Search.',
          });
          return;
        }
      }

      if (
        body.stateNames &&
        body.stateNames.length > 0 &&
        (!body.projectSlugs || body.projectSlugs.length === 0)
      ) {
        reply.code(400).send({ error: '--state requires --project to be specified' });
        return;
      }

      // Resolve project slugs → statesByProject and typesByProject
      let resolvedFilter = { ...filter };
      if (body.projectSlugs && body.projectSlugs.length > 0) {
        const projectRepo = db.getProjectRepository();
        const allProjects = await projectRepo.listProjects();
        const statesByProject: Record<string, string[]> = {};
        const typesByProject: Record<string, string[]> = {};
        let anyProjectMatched = false;
        const matchedStateNames = new Set<string>();
        const allValidStateNames = new Set<string>();

        for (const slugPrefix of body.projectSlugs) {
          const project = allProjects.find(
            (p) => p.slugPrefix.toLowerCase() === slugPrefix.toLowerCase()
          );
          if (!project) continue;
          anyProjectMatched = true;

          // Resolve state names to state IDs for this project
          if (body.stateNames && body.stateNames.length > 0) {
            const projectStates = await projectRepo.getStates(project.id);
            for (const s of projectStates) allValidStateNames.add(s.name);
            const matchedStateIds = body.stateNames
              .map((name) => {
                const state = projectStates.find(
                  (s) => s.name.toLowerCase() === name.toLowerCase()
                );
                if (state) matchedStateNames.add(name.toLowerCase());
                return state?.id;
              })
              .filter((id): id is string => id !== undefined);
            statesByProject[project.id] = matchedStateIds;
          } else {
            statesByProject[project.id] = [];
          }

          // Resolve task type names to type IDs for this project
          if (body.taskTypeNames && body.taskTypeNames.length > 0) {
            const projectTypes = await projectRepo.getTypes(project.id);
            const matchedTypeIds = body.taskTypeNames
              .map((name) => {
                const type = projectTypes.find((t) => t.name.toLowerCase() === name.toLowerCase());
                return type?.id;
              })
              .filter((id): id is string => id !== undefined);
            typesByProject[project.id] = matchedTypeIds;
          } else {
            typesByProject[project.id] = [];
          }
        }

        if (body.stateNames && body.stateNames.length > 0 && !anyProjectMatched) {
          reply.code(404).send({
            error: `Project not found: ${body.projectSlugs.map((s) => `"${s}"`).join(', ')}`,
          });
          return;
        }

        if (body.stateNames && body.stateNames.length > 0) {
          const unmatchedStateNames = body.stateNames.filter(
            (name) => !matchedStateNames.has(name.toLowerCase())
          );
          if (unmatchedStateNames.length > 0) {
            const validNames = Array.from(allValidStateNames).sort().join(', ');
            reply.code(404).send({
              error: `State not found: ${unmatchedStateNames.map((n) => `"${n}"`).join(', ')}. Valid states: ${validNames}`,
            });
            return;
          }
        }

        if (Object.keys(statesByProject).length > 0 || Object.keys(typesByProject).length > 0) {
          resolvedFilter = {
            ...resolvedFilter,
            task: {
              projectIds: null,
              stateIds: null,
              typeIds: null,
              isTerminal: null,
              minPriority: null,
              maxPriority: null,
              hasParent: null,
              hasChildren: null,
              hasBlockers: null,
              hasUncompletedBlockers: null,
              ...resolvedFilter.task,
              ...(Object.keys(statesByProject).length > 0 && { statesByProject }),
              ...(Object.keys(typesByProject).length > 0 && { typesByProject }),
            },
          };
        }
      }

      // Apply semantic filter (converts semanticQuery → noteIdAllowList)
      if (resolvedFilter.semanticQuery && handlerContext.semanticSearchService) {
        const semanticResults = await handlerContext.semanticSearchService.searchSemantic(
          resolvedFilter.semanticQuery,
          100
        );
        const noteIdAllowList = semanticResults.map((r) => r.noteId);
        resolvedFilter = {
          ...resolvedFilter,
          textSearch: null,
          semanticQuery: null,
          noteIdAllowList,
        };
      }

      // Build and execute the smart folder query
      const sfRepo = db.getSmartFolderRepository();
      const pagination = { limit: limit + offset, offset: 0 };
      const query = buildSmartFolderQuery('__adhoc__', resolvedFilter, sort, pagination);
      const rows = await sfRepo.executeQuery(query.sql, query.params);

      // Apply authorization filtering
      const authorized = rows.filter((row) => {
        const itemType = row['item_type'] as string;
        if (itemType === 'task') {
          const projectId = row['project_id'] as string | null;
          return projectId !== null && isProjectAuthorized(request, projectId);
        }
        return isNoteAuthorized(request, {
          sdId: row['sd_id'] as string,
          folderId: row['folder_id'] as string | null,
        });
      });

      // Project each row to its explicit, camelCase response shape (never spread
      // the raw SQL row — see ADR/integration/cli-json-output-conventions.md
      // rule 2, and gh#118). Task rows are refetched and run through
      // formatTaskForCLI() so advanced search returns byte-for-byte the same
      // TaskSummary shape as `task list`/`task show`, instead of the narrower
      // snake_case column set the smart-folder query itself produces.
      const taskRepo = db.getTaskRepository();
      const projected = await Promise.all(
        authorized.slice(offset, offset + limit).map(async (row) => {
          const itemType = row['item_type'] as string;
          if (itemType === 'task') {
            const taskId = row['id'] as string;
            const task = await taskRepo.getTask(taskId);
            if (!task) {
              // Race: task was deleted between the smart-folder query and this lookup.
              return null;
            }
            return { ...formatTaskForCLI(task), type: 'task' as const };
          }
          return {
            id: row['id'] as string,
            type: 'note' as const,
            title: row['title'] as string,
            snippet: row['content_preview'] as string,
            folderId: row['folder_id'] as string | null,
            modified: row['modified'] as number,
            sdId: row['sd_id'] as string,
          };
        })
      );
      const paginatedResults = projected.filter((result) => result !== null);
      return { results: paginatedResults };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  /**
   * GET /cli/notes/:noteId/similar
   *
   * Find notes/tasks semantically similar to the given note.
   * Uses findSimilarNotes() which blends cosine similarity with link-count boost.
   *
   * Query params:
   *   limit — max results (default 10)
   */
  fastify.get<{
    Params: { noteId: string };
    Querystring: { limit?: string };
  }>('/cli/notes/:noteId/similar', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    if (denyUnlessNotesAccess(request, reply)) return;

    const { noteId } = request.params;
    const limit = request.query.limit ? parseInt(request.query.limit, 10) : 10;

    try {
      const { database } = handlerContext;

      // Verify semantic search is enabled
      const enabled = await database.getState(AppStateKey.SemanticSearchEnabled);
      if (enabled === 'false' || !handlerContext.semanticSearchService) {
        reply.code(422).send({
          error: 'semantic_search_disabled',
          message:
            'Semantic search is not enabled. Enable it in the desktop app Settings > Search.',
        });
        return;
      }

      const results: SimilarNoteResult[] =
        await handlerContext.semanticSearchService.findSimilarNotes(noteId, limit);

      // Apply authorization filtering
      const authorized = results.filter((r) =>
        isNoteAuthorized(request, { sdId: r.sdId, folderId: r.folderId })
      );

      return { results: authorized };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  /**
   * GET /cli/tasks/:taskId/similar
   *
   * Find notes/tasks semantically similar to the given task.
   * In NoteCove, task IDs ARE note IDs (tasks are stored as notes with task
   * metadata). The CLI command resolves slug → taskId client-side before calling
   * this endpoint, consistent with all other /cli/tasks/:taskId endpoints.
   *
   * Query params:
   *   limit — max results (default 10)
   */
  fastify.get<{
    Params: { taskId: string };
    Querystring: { limit?: string };
  }>('/cli/tasks/:taskId/similar', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { taskId } = request.params;
    const limit = request.query.limit ? parseInt(request.query.limit, 10) : 10;

    try {
      const { database } = handlerContext;

      // Verify semantic search is enabled
      const enabled = await database.getState(AppStateKey.SemanticSearchEnabled);
      if (enabled === 'false' || !handlerContext.semanticSearchService) {
        reply.code(422).send({
          error: 'semantic_search_disabled',
          message:
            'Semantic search is not enabled. Enable it in the desktop app Settings > Search.',
        });
        return;
      }

      const results: SimilarNoteResult[] =
        await handlerContext.semanticSearchService.findSimilarNotes(taskId, limit);

      // Apply authorization filtering — tasks are notes; filter by note authorization
      const authorized = results.filter((r) =>
        isNoteAuthorized(request, { sdId: r.sdId, folderId: r.folderId })
      );

      return { results: authorized };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // ── Activity Log endpoints ───────────────────────────────────────────────

  fastify.get<{
    Querystring: {
      limit?: string;
      type?: string;
      typePattern?: string;
      itemType?: string;
      itemId?: string;
      since?: string;
      until?: string;
      source?: string;
    };
  }>('/cli/activity-log/search', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    const db = handlerContext.database as SqliteDatabase;
    const repo = new EventLogRepository(db.getAdapter());
    const q = request.query;
    const filter: EventLogFilter = {
      limit: q.limit !== undefined ? parseInt(q.limit, 10) : 100,
    };
    if (q.type) filter.type = q.type;
    if (q.typePattern) filter.typePattern = q.typePattern;
    if (q.itemType) filter.itemType = q.itemType;
    if (q.itemId) filter.itemId = q.itemId;
    if (q.source === 'local' || q.source === 'sync') filter.source = q.source;
    if (q.since !== undefined) filter.since = parseInt(q.since, 10);
    if (q.until !== undefined) filter.until = parseInt(q.until, 10);
    const events = await repo.query(filter);
    return { events };
  });

  fastify.get('/cli/activity-log/stats', async (_request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    const db = handlerContext.database as SqliteDatabase;
    const repo = new EventLogRepository(db.getAdapter());
    const stats = await repo.getStats();
    return stats;
  });

  fastify.post<{ Body: { before?: unknown } }>(
    '/cli/activity-log/purge',
    async (request, reply) => {
      if (!handlerContext) {
        reply.code(503).send({ error: 'Server not ready' });
        return;
      }
      const { before } = request.body ?? {};
      if (before === undefined || typeof before !== 'number') {
        reply.code(400).send({ error: '"before" must be a number (timestamp in ms)' });
        return;
      }
      const db = handlerContext.database as SqliteDatabase;
      const repo = new EventLogRepository(db.getAdapter());
      const result = await repo.purgeBefore(before);
      return result;
    }
  );

  // Nearby sync (MPC) diagnostics — trusted peers and pending updates
  fastify.get('/cli/sync/status', async (_request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    try {
      const db = handlerContext.database as SqliteDatabase;
      const adapter = db.getAdapter();

      const trustedPeersRepo = new TrustedPeersRepository(adapter);
      const peers = await trustedPeersRepo.listAll();
      const pendingRows = await adapter.all<{
        item_id: string;
        item_type: string;
        sender_instance_id: string;
        received_at: number;
        cnt: number;
        latest_received_at: number;
      }>(
        `SELECT item_id, item_type,
                COUNT(*) AS cnt,
                MAX(received_at) AS latest_received_at,
                GROUP_CONCAT(DISTINCT sender_instance_id) AS sender_instance_ids
         FROM peer_pending_updates
         GROUP BY item_id, item_type
         ORDER BY latest_received_at DESC`,
        []
      );

      const total = pendingRows.reduce((sum, r) => sum + r.cnt, 0);
      const byItem = pendingRows.map((r) => ({
        itemId: r.item_id,
        itemType: r.item_type,
        count: r.cnt,
        latestReceivedAt: r.latest_received_at,
        // GROUP_CONCAT returns a comma-separated string
        senderInstanceIds: String(
          (r as unknown as { sender_instance_ids: string }).sender_instance_ids ?? ''
        )
          .split(',')
          .filter(Boolean),
      }));

      return {
        trustedPeers: peers.map((p) => ({
          instanceId: p.instanceId,
          deviceName: p.deviceName,
          approvedAt: p.approvedAt,
          sharedSdKeys: p.sharedSdKeys,
        })),
        pendingUpdates: { total, byItem },
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // ==========================================================================
  // Smart Folder endpoints
  // ==========================================================================

  /**
   * Resolve tag IDs in a filter to tag names for cross-profile compatibility.
   * Tag IDs are profile-local; names are stable across profiles.
   */
  async function enrichSmartFolderFilter(
    filter: FilterConfig,
    db: SqliteDatabase
  ): Promise<FilterConfig> {
    if (!filter.tagFilter) return filter;

    const resolveNames = async (ids: string[] | null | undefined): Promise<string[] | null> => {
      if (!ids || ids.length === 0) return null;
      const names: string[] = [];
      for (const id of ids) {
        const tag = await db.getTag(id);
        if (tag) names.push(tag.name);
      }
      return names.length > 0 ? names : null;
    };

    const includeTagNames = await resolveNames(filter.tagFilter.includeTagIds);
    const excludeTagNames = await resolveNames(filter.tagFilter.excludeTagIds);

    return {
      ...filter,
      tagFilter: {
        ...filter.tagFilter,
        includeTagNames: includeTagNames ?? filter.tagFilter.includeTagNames ?? null,
        excludeTagNames: excludeTagNames ?? filter.tagFilter.excludeTagNames ?? null,
      },
    };
  }

  // List smart folders (all SDs, or filtered by ?sdId=)
  fastify.get<{ Querystring: { sdId?: string } }>('/cli/smart-folders', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    if (denyUnlessNotesAccess(request, reply)) return;

    try {
      const db = handlerContext.database as SqliteDatabase;
      const sfRepo = db.getSmartFolderRepository();
      const { sdId } = request.query;

      let smartFolders: SmartFolderCache[];
      if (sdId) {
        if (denyUnlessSdAuthorized(request, reply, sdId)) return;
        smartFolders = await sfRepo.getSmartFoldersBySd(sdId);
      } else {
        const allFolders = await sfRepo.getAllSmartFolders();
        smartFolders = allFolders.filter((sf) => isSdAuthorized(request, sf.sdId));
      }

      return { smartFolders: smartFolders.map(toSmartFolderResponse) };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Get single smart folder
  fastify.get<{ Params: { id: string } }>('/cli/smart-folders/:id', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    if (denyUnlessNotesAccess(request, reply)) return;

    try {
      const db = handlerContext.database as SqliteDatabase;
      const sfRepo = db.getSmartFolderRepository();
      const { id } = request.params;

      const smartFolder = await sfRepo.getSmartFolder(id);
      if (!smartFolder) {
        reply.code(404).send({ error: `Smart folder not found: ${id}` });
        return;
      }

      if (!isSdAuthorized(request, smartFolder.sdId)) {
        reply.code(403).send({ error: 'Not authorized for this storage directory' });
        return;
      }

      return { smartFolder: toSmartFolderResponse(smartFolder) };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Create smart folder
  assertMutatingEndpointInRegistry('POST', '/cli/smart-folders');
  fastify.post<{
    Body: {
      sdId: string;
      name: string;
      icon?: string;
      filter?: Partial<FilterConfig>;
      sort?: Partial<SortConfig>;
    };
  }>('/cli/smart-folders', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    if (denyUnlessNotesAccess(request, reply)) return;

    try {
      const { database, crdtManager, broadcastToAll } = handlerContext;
      const db = database as SqliteDatabase;
      const { sdId, name, icon = 'folder', filter: filterInput, sort: sortInput } = request.body;
      // Merge with defaults rather than requiring a fully-populated FilterConfig,
      // so flags like --tags/--item-types (which only set one or two fields) work
      // without needing the full shape (gh#123 Phase 9 finding).
      const filter: FilterConfig = { ...DEFAULT_FILTER_CONFIG, ...filterInput };
      const sort: SortConfig = { ...DEFAULT_SORT_CONFIG, ...sortInput };

      if (!sdId) {
        reply.code(400).send({ error: 'sdId is required' });
        return;
      }

      const nameError = validateSmartFolderName(name ?? '');
      if (nameError) {
        reply.code(400).send({ error: nameError });
        return;
      }

      if (!isValidSmartFolderIcon(icon)) {
        reply.code(400).send({
          error: `Invalid icon "${icon}". Valid icons: folder, star, flag, clock, archive, inbox, tag, bookmark, lightning, filter`,
        });
        return;
      }

      if (denyUnlessSdAuthorized(request, reply, sdId)) return;

      const filterError = validateFilterConfig(filter);
      if (filterError) {
        reply.code(400).send({ error: filterError });
        return;
      }

      const enrichedFilter = await enrichSmartFolderFilter(filter, db);
      const sfDoc = await crdtManager.loadSmartFolderDoc(sdId);
      const created: SmartFolder = sfDoc.createFolder({
        name: name.trim(),
        icon,
        filter: enrichedFilter,
        sort,
        sdId,
      });

      await crdtManager.syncSmartFoldersToCache(sdId);

      broadcastToAll('smart_folder.updated', {
        sdId,
        operation: 'create',
        smartFolderId: created.id,
      });
      emitLocalEvent(
        'smart_folder.created',
        { type: 'smart_folder', id: created.id },
        { sdId, name: created.name }
      );

      reply.code(201);
      return { smartFolder: created };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Update smart folder
  assertMutatingEndpointInRegistry('PATCH', '/cli/smart-folders/:id');
  fastify.patch<{
    Params: { id: string };
    Body: {
      name?: string;
      icon?: string;
      filter?: Partial<FilterConfig>;
      sort?: Partial<SortConfig>;
    };
  }>('/cli/smart-folders/:id', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    if (denyUnlessNotesAccess(request, reply)) return;

    try {
      const { database, crdtManager, broadcastToAll } = handlerContext;
      const db = database as SqliteDatabase;
      const { id } = request.params;
      const { name, icon, filter: filterInput, sort: sortInput } = request.body;

      if (
        name === undefined &&
        icon === undefined &&
        filterInput === undefined &&
        sortInput === undefined
      ) {
        reply.code(400).send({ error: 'At least one field must be provided to update' });
        return;
      }

      const existing = await db.getSmartFolderRepository().getSmartFolder(id);
      if (!existing) {
        reply.code(404).send({ error: `Smart folder not found: ${id}` });
        return;
      }

      if (!isSdAuthorized(request, existing.sdId)) {
        reply.code(403).send({ error: 'Not authorized for this storage directory' });
        return;
      }

      if (name !== undefined) {
        const nameError = validateSmartFolderName(name);
        if (nameError) {
          reply.code(400).send({ error: nameError });
          return;
        }
      }

      if (icon !== undefined && !isValidSmartFolderIcon(icon)) {
        reply.code(400).send({
          error: `Invalid icon "${icon}". Valid icons: folder, star, flag, clock, archive, inbox, tag, bookmark, lightning, filter`,
        });
        return;
      }

      // Merge with the folder's existing filter/sort rather than requiring a
      // fully-populated FilterConfig/SortConfig, so flags like --tags/--item-types
      // (which only set one or two fields) patch in place instead of needing the
      // full shape or wiping unrelated fields back to defaults (gh#123 Phase 9
      // finding).
      const filter: FilterConfig | undefined =
        filterInput !== undefined
          ? { ...(JSON.parse(existing.filterJson) as FilterConfig), ...filterInput }
          : undefined;
      const sort: SortConfig | undefined =
        sortInput !== undefined
          ? { ...(JSON.parse(existing.sortJson) as SortConfig), ...sortInput }
          : undefined;

      if (filter !== undefined) {
        const filterError = validateFilterConfig(filter);
        if (filterError) {
          reply.code(400).send({ error: filterError });
          return;
        }
      }

      const updates: {
        name?: string;
        icon?: SmartFolder['icon'];
        filter?: FilterConfig;
        sort?: SortConfig;
      } = {};
      if (name !== undefined) updates.name = name.trim();
      if (icon !== undefined) updates.icon = icon;
      if (filter !== undefined) updates.filter = await enrichSmartFolderFilter(filter, db);
      if (sort !== undefined) updates.sort = sort;

      const sfDoc = await crdtManager.loadSmartFolderDoc(existing.sdId);
      sfDoc.updateFolder(id, updates);
      await crdtManager.syncSmartFoldersToCache(existing.sdId);

      broadcastToAll('smart_folder.updated', {
        sdId: existing.sdId,
        operation: 'update',
        smartFolderId: id,
      });
      emitLocalEvent(
        'smart_folder.modified',
        { type: 'smart_folder', id },
        { sdId: existing.sdId }
      );

      return { success: true };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Delete smart folder
  assertMutatingEndpointInRegistry('DELETE', '/cli/smart-folders/:id');
  fastify.delete<{ Params: { id: string } }>('/cli/smart-folders/:id', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    if (denyUnlessNotesAccess(request, reply)) return;

    try {
      const { database, crdtManager, broadcastToAll } = handlerContext;
      const db = database as SqliteDatabase;
      const { id } = request.params;

      const existing = await db.getSmartFolderRepository().getSmartFolder(id);
      if (!existing) {
        reply.code(404).send({ error: `Smart folder not found: ${id}` });
        return;
      }

      if (!isSdAuthorized(request, existing.sdId)) {
        reply.code(403).send({ error: 'Not authorized for this storage directory' });
        return;
      }

      const sfDoc = await crdtManager.loadSmartFolderDoc(existing.sdId);
      sfDoc.deleteFolder(id);
      await crdtManager.syncSmartFoldersToCache(existing.sdId);

      const sfRepo = db.getSmartFolderRepository();
      await sfRepo.deleteAllItemPositions(id);

      broadcastToAll('smart_folder.updated', {
        sdId: existing.sdId,
        operation: 'delete',
        smartFolderId: id,
      });
      emitLocalEvent('smart_folder.deleted', { type: 'smart_folder', id }, { sdId: existing.sdId });

      return { success: true };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Query smart folder (run saved filter)
  fastify.get<{
    Params: { id: string };
    Querystring: { limit?: string };
  }>('/cli/smart-folders/:id/query', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    if (denyUnlessNotesAccess(request, reply)) return;

    try {
      const db = handlerContext.database as SqliteDatabase;
      const sfRepo = db.getSmartFolderRepository();
      const { id } = request.params;
      const limit = request.query.limit ? parseInt(request.query.limit, 10) : undefined;

      const cached = await sfRepo.getSmartFolder(id);
      if (!cached) {
        reply.code(404).send({ error: `Smart folder not found: ${id}` });
        return;
      }

      if (!isSdAuthorized(request, cached.sdId)) {
        reply.code(403).send({ error: 'Not authorized for this storage directory' });
        return;
      }

      const filter = JSON.parse(cached.filterJson) as FilterConfig;
      const sort = JSON.parse(cached.sortJson) as SortConfig;
      const pagination = limit ? { limit, offset: 0 } : undefined;

      const query = buildSmartFolderQuery(id, filter, sort, pagination);
      const rows = await sfRepo.executeQuery(query.sql, query.params);

      // Apply authorization filtering
      const authorized = rows.filter((row) => {
        const itemType = row['item_type'] as string;
        if (itemType === 'task') {
          const projectId = row['project_id'] as string | null;
          return projectId !== null && isProjectAuthorized(request, projectId);
        }
        return isNoteAuthorized(request, {
          sdId: row['sd_id'] as string,
          folderId: row['folder_id'] as string | null,
        });
      });

      // Project each row to its explicit, camelCase response shape (never spread
      // the raw SQL row — see ADR/integration/cli-json-output-conventions.md
      // rule 2, and gh#123). Task rows are refetched and run through
      // formatTaskForCLI() so smart-folder query returns byte-for-byte the same
      // TaskSummary shape as `task list`/`task show`, instead of the narrower
      // snake_case column set the smart-folder query itself produces. Mirrors
      // the adhoc-search endpoint's pattern above.
      const projected = await Promise.all(
        authorized.map(async (row) => {
          const itemType = row['item_type'] as string;
          if (itemType === 'task') {
            const taskId = row['id'] as string;
            const task = await db.getTaskRepository().getTask(taskId);
            if (!task) {
              // Race: task was deleted between the smart-folder query and this lookup.
              return null;
            }
            return { ...formatTaskForCLI(task), type: 'task' as const };
          }
          return {
            id: row['id'] as string,
            type: 'note' as const,
            title: row['title'] as string,
            snippet: row['content_preview'] as string,
            folderId: row['folder_id'] as string | null,
            modified: row['modified'] as number,
            sdId: row['sd_id'] as string,
          };
        })
      );
      const results = projected.filter((result) => result !== null);

      return { results };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // ---------------------------------------------------------------------
  // Chat channels (gh#131 Phase 2: CLI & MCP surface)
  // ---------------------------------------------------------------------

  interface ChannelResponseInput {
    id: string;
    sdId: string;
    name: string;
    participants: string[];
    pinnedLinkId: string | null;
    deleted: boolean;
    created: number;
    modified: number;
  }

  function toChannelResponse(input: ChannelResponseInput) {
    return {
      id: input.id,
      sdId: input.sdId,
      name: input.name,
      participants: input.participants,
      pinnedLinkId: input.pinnedLinkId,
      deleted: input.deleted,
      created: input.created,
      modified: input.modified,
    };
  }

  function channelCacheToResponse(cache: ChatChannelCache) {
    return toChannelResponse({
      id: cache.id,
      sdId: cache.sdId,
      name: cache.name,
      participants: JSON.parse(cache.participantsJson) as string[],
      pinnedLinkId: cache.pinnedLinkId,
      deleted: cache.deleted,
      created: cache.created,
      modified: cache.modified,
    });
  }

  interface MessageResponseInput {
    id: string;
    channelId: string;
    authorId: string;
    authorName: string;
    authorHandle: string;
    content: string;
    contentJson?: string | null;
    created: number;
    modified: number;
    editedAt?: number | null;
    deleted: boolean;
    deletedAt?: number | null;
    embeddedLinks: EmbeddedLink[];
  }

  async function toMessageResponse(
    message: MessageResponseInput,
    database: SqliteDatabase,
    channelSdId: string,
    replies: unknown[],
    reactions: unknown[]
  ) {
    const delivered = await resolveMessageDelivered(
      database,
      channelSdId,
      message.id,
      message.embeddedLinks
    );
    const response: Record<string, unknown> = {
      id: message.id,
      channelId: message.channelId,
      authorId: message.authorId,
      authorName: message.authorName,
      authorHandle: message.authorHandle,
      content: message.content,
      contentJson: message.contentJson ?? null,
      created: message.created,
      modified: message.modified,
      deleted: message.deleted,
      deletedAt: message.deletedAt ?? null,
      delivered,
      replies,
      reactions,
    };
    if (message.editedAt !== undefined && message.editedAt !== null) {
      response['editedAt'] = message.editedAt;
    }
    return response;
  }

  function parseChatMessageInput(
    content: string,
    format: string | undefined
  ): { ok: true; contentJson: string } | { ok: false; error: string } {
    if (format !== undefined && format !== 'markdown' && format !== 'prosemirror') {
      return { ok: false, error: 'format must be "markdown" or "prosemirror"' };
    }
    try {
      return { ok: true, contentJson: chatMessageContentJsonFromInput(content, format) };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  function encodeChannelMessageCursor(message: { created: number; id: string }): string {
    return `${message.created}:${message.id}`;
  }

  function decodeChannelMessageCursor(cursor: string): { created: number; id: string } | null {
    const idx = cursor.indexOf(':');
    if (idx <= 0) {
      return null;
    }
    const created = Number(cursor.slice(0, idx));
    const id = cursor.slice(idx + 1);
    if (!Number.isFinite(created) || id.length === 0) {
      return null;
    }
    return { created, id };
  }

  const DEFAULT_CHANNEL_MESSAGE_PAGE_LIMIT = 50;

  const CHANNEL_EXPORT_FORMATS = ['markdown', 'json'] as const;
  type ChannelExportFormat = (typeof CHANNEL_EXPORT_FORMATS)[number];

  /** Rendered text for a transcript entry: the real content, or a deleted placeholder. */
  function transcriptText(entry: { content: string; contentJson?: string | null }): string {
    return chatMessageMarkdown(entry);
  }

  interface ChannelTranscriptReply {
    id: string;
    authorId: string;
    authorName: string;
    authorHandle: string;
    created: number;
    text: string;
  }

  interface ChannelTranscriptReaction {
    emoji: string;
    authorName: string;
  }

  interface ChannelTranscriptMessage {
    id: string;
    authorId: string;
    authorName: string;
    authorHandle: string;
    created: number;
    modified: number;
    deleted: boolean;
    deletedAt: number | null;
    text: string;
    replies: ChannelTranscriptReply[];
    reactions: ChannelTranscriptReaction[];
  }

  async function buildChannelTranscript(
    channel: ChatChannelCache
  ): Promise<{ channel: ChatChannelCache; messages: ChannelTranscriptMessage[] }> {
    const { database } = handlerContext!;
    const chatChannelRepo = (database as SqliteDatabase).getChatChannelRepository();

    const allMessages = await chatChannelRepo.getMessagesForChannel(channel.id);
    const sorted = [...allMessages].sort(
      (a, b) => a.created - b.created || a.id.localeCompare(b.id)
    );

    const messages = await Promise.all(
      sorted.map(async (m): Promise<ChannelTranscriptMessage> => {
        const [replies, reactions] = await Promise.all([
          chatChannelRepo.getRepliesForMessage(m.id),
          chatChannelRepo.getReactionsForTarget('message', m.id),
        ]);
        return {
          id: m.id,
          authorId: m.authorId,
          authorName: m.authorName,
          authorHandle: m.authorHandle,
          created: m.created,
          modified: m.modified,
          deleted: m.deleted,
          deletedAt: m.deletedAt,
          text: m.deleted ? '[deleted]' : transcriptText(m),
          replies: replies.map((r) => ({
            id: r.id,
            authorId: r.authorId,
            authorName: r.authorName,
            authorHandle: r.authorHandle,
            created: r.created,
            text: transcriptText(r),
          })),
          reactions: reactions.map((r) => ({ emoji: r.emoji, authorName: r.authorName })),
        };
      })
    );

    return { channel, messages };
  }

  function channelTranscriptToMarkdown(transcript: {
    channel: ChatChannelCache;
    messages: ChannelTranscriptMessage[];
  }): string {
    const lines: string[] = [`# ${transcript.channel.name}`, ''];
    for (const m of transcript.messages) {
      lines.push(`**${m.authorName}** (${new Date(m.created).toISOString()}):`);
      lines.push(m.text);
      for (const r of m.replies) {
        lines.push(`  > **${r.authorName}** (${new Date(r.created).toISOString()}): ${r.text}`);
      }
      if (m.reactions.length > 0) {
        lines.push(`  (${m.reactions.map((r) => r.emoji).join(' ')})`);
      }
      lines.push('');
      lines.push('---');
      lines.push('');
    }
    return lines.join('\n');
  }

  function channelTranscriptToJson(transcript: {
    channel: ChatChannelCache;
    messages: ChannelTranscriptMessage[];
  }): string {
    return JSON.stringify({
      channel: {
        id: transcript.channel.id,
        name: transcript.channel.name,
        participants: JSON.parse(transcript.channel.participantsJson) as string[],
        created: transcript.channel.created,
        modified: transcript.channel.modified,
      },
      messages: transcript.messages,
    });
  }

  // Create a chat channel
  assertMutatingEndpointInRegistry('POST', '/cli/channels');
  fastify.post<{
    Body: { sdId: string; name: string; participants?: string[] };
  }>('/cli/channels', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { sdId, name, participants } = request.body;

    if (!sdId || typeof sdId !== 'string' || sdId.trim().length === 0) {
      reply.code(400).send({ error: 'sdId is required' });
      return;
    }
    if (!name || typeof name !== 'string' || name.trim().length === 0) {
      reply.code(400).send({ error: 'name is required' });
      return;
    }

    if (denyUnlessSdAuthorized(request, reply, sdId)) return;

    try {
      const { database, crdtManager } = handlerContext;
      const db = database as SqliteDatabase;
      const chatChannelRepo = db.getChatChannelRepository();

      const channelId = generateBase32Id();

      await crdtManager.loadChannel(channelId, sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          reply.code(500).send({ error: 'Failed to load channel document' });
          return;
        }

        channelDoc.initialize({
          id: channelId,
          sdId,
          name,
          participants: participants ?? [],
          deleted: false,
        });

        const metadata = channelDoc.getMetadata();
        if (!metadata) {
          reply.code(500).send({ error: 'Failed to initialize channel document' });
          return;
        }

        await chatChannelRepo.upsertChannel({
          id: metadata.id,
          sdId: metadata.sdId,
          name: metadata.name,
          participantsJson: JSON.stringify(metadata.participants),
          pinnedLinkId: metadata.pinnedLinkId,
          deleted: metadata.deleted,
          purged: metadata.purged,
          created: metadata.created,
          modified: metadata.modified,
        });

        return {
          success: true,
          channelId,
          channel: toChannelResponse(metadata),
        };
      } finally {
        await crdtManager.unloadChannel(channelId);
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // List chat channels for a storage directory
  fastify.get<{
    Querystring: { sdId?: string };
  }>('/cli/channels', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { sdId } = request.query;
    if (!sdId || typeof sdId !== 'string' || sdId.trim().length === 0) {
      reply.code(400).send({ error: 'sdId query parameter is required' });
      return;
    }

    if (denyUnlessSdAuthorized(request, reply, sdId)) return;

    try {
      const { database } = handlerContext;
      const db = database as SqliteDatabase;
      const chatChannelRepo = db.getChatChannelRepository();

      const channels = await chatChannelRepo.getChannelsForSD(sdId);
      return channels.map((channel) => channelCacheToResponse(channel));
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Show a single chat channel
  fastify.get<{
    Params: { channelId: string };
  }>('/cli/channels/:channelId', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { channelId } = request.params;

    try {
      const { database } = handlerContext;
      const db = database as SqliteDatabase;
      const chatChannelRepo = db.getChatChannelRepository();

      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }

      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      return channelCacheToResponse(channel);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Post a message to a chat channel
  assertMutatingEndpointInRegistry('POST', '/cli/channels/:channelId/messages');
  fastify.post<{
    Params: { channelId: string };
    Body: { content: string; format?: string; authorName?: string };
  }>('/cli/channels/:channelId/messages', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { channelId } = request.params;
    const { content, format, authorName: bodyAuthorName } = request.body;

    if (!content || typeof content !== 'string' || content.trim().length === 0) {
      reply.code(400).send({ error: 'Message content is required' });
      return;
    }
    const parsedContent = parseChatMessageInput(content, format);
    if (!parsedContent.ok) {
      reply.code(400).send({ error: parsedContent.error });
      return;
    }

    try {
      const { database, crdtManager, profileId } = handlerContext;
      const db = database as SqliteDatabase;
      const chatChannelRepo = db.getChatChannelRepository();

      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }

      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      const username = bodyAuthorName ?? (await db.getState('username')) ?? 'CLI User';
      const handle = bodyAuthorName
        ? deriveHandle(bodyAuthorName)
        : ((await db.getState('user_handle')) ?? 'cli');

      const plainText = chatMessagePlainText({
        content: '',
        contentJson: parsedContent.contentJson,
      });
      const scannedLinks = scanEmbeddedLinks(plainText);
      const embeddedLinks = await resolveEmbeddedLinks(
        database,
        crdtManager,
        channel.sdId,
        scannedLinks
      );

      await crdtManager.loadChannel(channelId, channel.sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          reply.code(500).send({ error: 'Failed to load channel document' });
          return;
        }

        const now = Date.now();
        const messageId = channelDoc.addMessage({
          channelId,
          authorId: profileId,
          authorName: username,
          authorHandle: handle,
          content: '',
          contentJson: parsedContent.contentJson,
          created: now,
          modified: now,
          embeddedLinks,
        });

        const createdMessage = channelDoc.getMessage(messageId);
        if (createdMessage) {
          await chatChannelRepo.upsertMessage({
            id: createdMessage.id,
            channelId: createdMessage.channelId,
            authorId: createdMessage.authorId,
            authorName: createdMessage.authorName,
            authorHandle: createdMessage.authorHandle,
            content: createdMessage.content,
            contentJson: createdMessage.contentJson ?? null,
            created: createdMessage.created,
            modified: createdMessage.modified,
            editedAt: createdMessage.editedAt ?? null,
            deleted: createdMessage.deleted,
            deletedAt: createdMessage.deletedAt ?? null,
            embeddedLinksJson: JSON.stringify(createdMessage.embeddedLinks),
          });
        }

        return {
          success: true,
          messageId,
          message: createdMessage
            ? await toMessageResponse(createdMessage, db, channel.sdId, [], [])
            : null,
        };
      } finally {
        await crdtManager.unloadChannel(channelId);
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // List messages in a chat channel (keyset-paginated)
  fastify.get<{
    Params: { channelId: string };
    Querystring: { since?: string; limit?: string };
  }>('/cli/channels/:channelId/messages', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { channelId } = request.params;
    const { since, limit: limitParam } = request.query;

    let sinceCursor: { created: number; id: string } | null = null;
    if (since !== undefined) {
      sinceCursor = decodeChannelMessageCursor(since);
      if (!sinceCursor) {
        reply.code(400).send({ error: 'Invalid since cursor' });
        return;
      }
    }

    let limit = DEFAULT_CHANNEL_MESSAGE_PAGE_LIMIT;
    if (limitParam !== undefined) {
      limit = Number(limitParam);
      if (!Number.isFinite(limit) || limit <= 0) {
        reply.code(400).send({ error: 'limit must be a positive number' });
        return;
      }
    }

    try {
      const { database } = handlerContext;
      const db = database as SqliteDatabase;
      const chatChannelRepo = db.getChatChannelRepository();

      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }

      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      const allMessages = await chatChannelRepo.getMessagesForChannel(channelId);
      const sorted = [...allMessages].sort(
        (a, b) => a.created - b.created || a.id.localeCompare(b.id)
      );
      const filtered = sinceCursor
        ? sorted.filter(
            (m) =>
              m.created > sinceCursor.created ||
              (m.created === sinceCursor.created && m.id > sinceCursor.id)
          )
        : sorted;
      const page = filtered.slice(0, limit);
      const hasMore = filtered.length > limit;
      const lastInPage = page[page.length - 1];
      const nextCursor = hasMore && lastInPage ? encodeChannelMessageCursor(lastInPage) : null;

      const messages = await Promise.all(
        page.map(async (m) => {
          const replies = await chatChannelRepo.getRepliesForMessage(m.id);
          const reactions = await chatChannelRepo.getReactionsForTarget('message', m.id);
          const embeddedLinks: EmbeddedLink[] = m.embeddedLinksJson
            ? JSON.parse(m.embeddedLinksJson)
            : [];
          return toMessageResponse({ ...m, embeddedLinks }, db, channel.sdId, replies, reactions);
        })
      );

      return { messages, nextCursor };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Export a chat channel to a transcript file (read-only — not a mutating
  // endpoint, not in cli-endpoint-registry; same plumbing pattern as note
  // export's requestBinary call, but with a markdown/json transcript
  // converter written from scratch against the channel's message-list shape
  // rather than note export's docx pipeline)
  fastify.get<{
    Params: { channelId: string; format: string };
  }>('/cli/channels/:channelId/export/:format', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { channelId, format } = request.params;
    if (!CHANNEL_EXPORT_FORMATS.includes(format as ChannelExportFormat)) {
      reply.code(400).send({
        error: `Unsupported format "${format}". Supported: ${CHANNEL_EXPORT_FORMATS.join(', ')}`,
      });
      return;
    }

    try {
      const { database } = handlerContext;
      const db = database as SqliteDatabase;
      const chatChannelRepo = db.getChatChannelRepository();

      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }

      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      const transcript = await buildChannelTranscript(channel);
      const body =
        format === 'json'
          ? channelTranscriptToJson(transcript)
          : channelTranscriptToMarkdown(transcript);
      const buffer = Buffer.from(body, 'utf8');

      reply.header('Content-Type', format === 'json' ? 'application/json' : 'text/markdown');
      reply.header('Content-Length', buffer.length);
      reply.send(buffer);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // ---------------------------------------------------------------------------
  // Channel history routes (list/diff/tag only — no restore/duplicate: see
  // channel/history.ts for why those are dropped for chat channels).
  //
  // These don't use resolveHistoryItem/denyUnlessNotesAccess like note/task
  // history: channels aren't in the notes/tasks tables, so they're authorized
  // the same way the channel export route above is — fetch the channel first,
  // then denyUnlessSdAuthorized against its sdId.
  //
  // They do get the same pending-updates merge step note/task history gets
  // (getPendingChannelHistoryUpdates, the channel-itemType analogue of
  // getPendingHistoryUpdates): no live code path inserts 'chat_channel' rows
  // into peer_pending_updates yet (MPC/nearby sync only produces 'note'/
  // 'task' rows today), so this is forward-compatible parity rather than a
  // fix for a currently-reachable data-loss bug.
  // ---------------------------------------------------------------------------

  // List history sessions for a channel
  fastify.get<{
    Params: { channelId: string };
  }>('/cli/channels/:channelId/history/sessions', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    const { channelId } = request.params;
    try {
      const chatChannelRepo = (
        handlerContext.database as SqliteDatabase
      ).getChatChannelRepository();
      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }
      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      const sdPath = handlerContext.storageManager.getSDPath(channel.sdId);
      const logsDir = getChannelHistoryLogsDir(sdPath, channelId);
      const pendingUpdates = await getPendingChannelHistoryUpdates(
        handlerContext.database,
        channelId
      );
      const fsAdapter = getSdFileSystem();
      const timelineBuilder = new TimelineBuilder(fsAdapter);
      const sessions: ActivitySession[] = await timelineBuilder.buildTimeline(
        logsDir,
        pendingUpdates
      );
      return sessions.map(toHistorySession);
    } catch (error: unknown) {
      reply.code(500).send({ error: error instanceof Error ? error.message : String(error) });
      return;
    }
  });

  // Compute diff between two history points for a channel
  fastify.get<{
    Params: { channelId: string };
    Querystring: { from?: string; to?: string };
  }>('/cli/channels/:channelId/history/diff', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    const { channelId } = request.params;
    const { from: fromStr, to: toStr } = request.query;
    if (!fromStr || !toStr) {
      reply.code(400).send({ error: 'Missing required query params: from, to' });
      return;
    }
    const fromTs = parseTimestampParam(fromStr);
    const toTs = parseTimestampParam(toStr);
    if (fromTs === null || toTs === null) {
      reply.code(400).send({ error: 'Invalid timestamp in from or to' });
      return;
    }
    try {
      const chatChannelRepo = (
        handlerContext.database as SqliteDatabase
      ).getChatChannelRepository();
      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }
      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      const sdPath = handlerContext.storageManager.getSDPath(channel.sdId);
      const logsDir = getChannelHistoryLogsDir(sdPath, channelId);
      const pendingUpdates = await getPendingChannelHistoryUpdates(
        handlerContext.database,
        channelId
      );
      const docA = await buildHistoricalDoc(logsDir, fromTs, pendingUpdates);
      const docB = await buildHistoricalDoc(logsDir, toTs, pendingUpdates);
      const diff: DiffResult = computeChannelHistoryDiff(docA, docB, channelId);
      return diff;
    } catch (error: unknown) {
      reply.code(500).send({ error: error instanceof Error ? error.message : String(error) });
      return;
    }
  });

  // List revision tags for a channel
  fastify.get<{
    Params: { channelId: string };
  }>('/cli/channels/:channelId/history/tags', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    const { channelId } = request.params;
    try {
      const chatChannelRepo = (
        handlerContext.database as SqliteDatabase
      ).getChatChannelRepository();
      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }
      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      const { crdtManager } = handlerContext;
      await crdtManager.loadChannel(channelId, channel.sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          reply.code(500).send({ error: 'Failed to load CRDT doc' });
          return;
        }
        const tagsDoc = new RevisionTagsDoc(channelDoc);
        const tags: RevisionTag[] = tagsDoc.getTags();
        return tags.map(toHistoryTag);
      } finally {
        await crdtManager.unloadChannel(channelId);
      }
    } catch (error: unknown) {
      reply.code(500).send({ error: error instanceof Error ? error.message : String(error) });
      return;
    }
  });

  // Add a revision tag to a channel
  assertMutatingEndpointInRegistry('POST', '/cli/channels/:channelId/history/tags');
  fastify.post<{
    Params: { channelId: string };
    Body: { name: string; at?: number };
  }>('/cli/channels/:channelId/history/tags', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    const { channelId } = request.params;
    const { name, at: atTs } = request.body;
    if (!name) {
      reply.code(400).send({ error: 'name is required' });
      return;
    }
    try {
      const chatChannelRepo = (
        handlerContext.database as SqliteDatabase
      ).getChatChannelRepository();
      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }
      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      const { crdtManager, storageManager } = handlerContext;
      await crdtManager.loadChannel(channelId, channel.sdId);
      let tagId: string;
      let tags: RevisionTag[];
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          reply.code(500).send({ error: 'Failed to load CRDT doc' });
          return;
        }

        let stateVector: Uint8Array;
        if (atTs !== undefined) {
          const sdPath = storageManager.getSDPath(channel.sdId);
          const logsDir = getChannelHistoryLogsDir(sdPath, channelId);
          const pendingUpdates = await getPendingChannelHistoryUpdates(
            handlerContext.database,
            channelId
          );
          const historicalDoc = await buildHistoricalDoc(logsDir, atTs, pendingUpdates);
          stateVector = Y.encodeStateVector(historicalDoc);
        } else {
          stateVector = Y.encodeStateVector(channelDoc.doc);
        }

        const tagsDoc = new RevisionTagsDoc(channelDoc);
        tagId = tagsDoc.createTag(name, stateVector, atTs);
        tags = tagsDoc.getTags();
      } finally {
        await crdtManager.unloadChannel(channelId);
      }
      const created = tags.find((t) => t.id === tagId);
      reply.code(201).send(created ?? { id: tagId, name, createdAt: Date.now() });
    } catch (error: unknown) {
      reply.code(500).send({ error: error instanceof Error ? error.message : String(error) });
      return;
    }
  });

  // Remove a revision tag from a channel by ID
  assertMutatingEndpointInRegistry('DELETE', '/cli/channels/:channelId/history/tags/:tagId');
  fastify.delete<{
    Params: { channelId: string; tagId: string };
  }>('/cli/channels/:channelId/history/tags/:tagId', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    const { channelId, tagId } = request.params;
    try {
      const chatChannelRepo = (
        handlerContext.database as SqliteDatabase
      ).getChatChannelRepository();
      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }
      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      const { crdtManager } = handlerContext;
      await crdtManager.loadChannel(channelId, channel.sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          reply.code(500).send({ error: 'Failed to load CRDT doc' });
          return;
        }
        const tagsDoc = new RevisionTagsDoc(channelDoc);
        try {
          tagsDoc.deleteTag(tagId);
        } catch {
          reply.code(404).send({ error: `Tag not found: ${tagId}` });
          return;
        }
      } finally {
        await crdtManager.unloadChannel(channelId);
      }
      return { success: true };
    } catch (error: unknown) {
      reply.code(500).send({ error: error instanceof Error ? error.message : String(error) });
      return;
    }
  });

  // Reply to a message in a chat channel
  assertMutatingEndpointInRegistry('POST', '/cli/channels/:channelId/messages/:messageId/replies');
  fastify.post<{
    Params: { channelId: string; messageId: string };
    Body: { content: string; format?: string; authorName?: string };
  }>('/cli/channels/:channelId/messages/:messageId/replies', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { channelId, messageId } = request.params;
    const { content, format, authorName: bodyAuthorName } = request.body;

    if (!content || typeof content !== 'string' || content.trim().length === 0) {
      reply.code(400).send({ error: 'Reply content is required' });
      return;
    }
    const parsedContent = parseChatMessageInput(content, format);
    if (!parsedContent.ok) {
      reply.code(400).send({ error: parsedContent.error });
      return;
    }

    try {
      const { database, crdtManager, profileId } = handlerContext;
      const db = database as SqliteDatabase;
      const chatChannelRepo = db.getChatChannelRepository();

      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }

      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      const existingMessage = await chatChannelRepo.getMessage(messageId);
      if (!existingMessage || existingMessage.channelId !== channelId) {
        reply.code(404).send({ error: 'Message not found' });
        return;
      }

      const username = bodyAuthorName ?? (await db.getState('username')) ?? 'CLI User';
      const handle = bodyAuthorName
        ? deriveHandle(bodyAuthorName)
        : ((await db.getState('user_handle')) ?? 'cli');

      await crdtManager.loadChannel(channelId, channel.sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          reply.code(500).send({ error: 'Failed to load channel document' });
          return;
        }

        const now = Date.now();
        const replyId = channelDoc.addReply(messageId, {
          messageId,
          authorId: profileId,
          authorName: username,
          authorHandle: handle,
          content: '',
          contentJson: parsedContent.contentJson,
          created: now,
          modified: now,
        });

        const createdReply = channelDoc.getReplies(messageId).find((r) => r.id === replyId);
        if (createdReply) {
          await chatChannelRepo.upsertReply({
            id: createdReply.id,
            messageId: createdReply.messageId,
            authorId: createdReply.authorId,
            authorName: createdReply.authorName,
            authorHandle: createdReply.authorHandle,
            content: createdReply.content,
            contentJson: createdReply.contentJson ?? null,
            created: createdReply.created,
            modified: createdReply.modified,
          });
        }

        return {
          success: true,
          replyId,
          reply: createdReply ?? null,
        };
      } finally {
        await crdtManager.unloadChannel(channelId);
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // React to a message in a chat channel
  assertMutatingEndpointInRegistry(
    'POST',
    '/cli/channels/:channelId/messages/:messageId/reactions'
  );
  fastify.post<{
    Params: { channelId: string; messageId: string };
    Body: { emoji: string; authorName?: string };
  }>('/cli/channels/:channelId/messages/:messageId/reactions', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { channelId, messageId } = request.params;
    const { emoji, authorName: bodyAuthorName } = request.body;

    if (!emoji || typeof emoji !== 'string' || emoji.trim().length === 0) {
      reply.code(400).send({ error: 'emoji is required' });
      return;
    }

    try {
      const { database, crdtManager, profileId } = handlerContext;
      const db = database as SqliteDatabase;
      const chatChannelRepo = db.getChatChannelRepository();

      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }

      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      const existingMessage = await chatChannelRepo.getMessage(messageId);
      if (!existingMessage || existingMessage.channelId !== channelId) {
        reply.code(404).send({ error: 'Message not found' });
        return;
      }

      const username = bodyAuthorName ?? (await db.getState('username')) ?? 'CLI User';

      await crdtManager.loadChannel(channelId, channel.sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          reply.code(500).send({ error: 'Failed to load channel document' });
          return;
        }

        const reactionId = channelDoc.addReaction(messageId, {
          targetType: 'message',
          targetId: messageId,
          emoji,
          authorId: profileId,
          authorName: username,
          created: Date.now(),
        });

        const createdReaction = channelDoc.getReactions(messageId).find((r) => r.id === reactionId);
        if (createdReaction) {
          await chatChannelRepo.upsertReaction({
            id: createdReaction.id,
            targetType: createdReaction.targetType,
            targetId: createdReaction.targetId,
            emoji: createdReaction.emoji,
            authorId: createdReaction.authorId,
            authorName: createdReaction.authorName,
            created: createdReaction.created,
          });
        }

        return {
          success: true,
          reactionId,
          reaction: createdReaction ?? null,
        };
      } finally {
        await crdtManager.unloadChannel(channelId);
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Soft-delete a chat channel
  assertMutatingEndpointInRegistry('DELETE', '/cli/channels/:channelId');
  fastify.delete<{
    Params: { channelId: string };
  }>('/cli/channels/:channelId', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { channelId } = request.params;

    try {
      const { database, crdtManager, broadcastToAll } = handlerContext;
      const db = database as SqliteDatabase;
      const chatChannelRepo = db.getChatChannelRepository();

      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }

      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      await crdtManager.loadChannel(channelId, channel.sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          reply.code(500).send({ error: 'Failed to load channel document' });
          return;
        }

        channelDoc.deleteChannel();
        const metadata = channelDoc.getMetadata();
        if (!metadata) {
          reply.code(500).send({ error: 'Failed to read channel document' });
          return;
        }

        await chatChannelRepo.upsertChannel({
          id: metadata.id,
          sdId: metadata.sdId,
          name: metadata.name,
          participantsJson: JSON.stringify(metadata.participants),
          pinnedLinkId: metadata.pinnedLinkId,
          deleted: metadata.deleted,
          purged: metadata.purged,
          created: metadata.created,
          modified: metadata.modified,
        });

        broadcastToAll('channel.deleted', { channelId, sdId: channel.sdId });

        return {
          success: true,
          channel: toChannelResponse(metadata),
        };
      } finally {
        await crdtManager.unloadChannel(channelId);
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Restore a soft-deleted chat channel
  assertMutatingEndpointInRegistry('POST', '/cli/channels/:channelId/restore');
  fastify.post<{
    Params: { channelId: string };
  }>('/cli/channels/:channelId/restore', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { channelId } = request.params;

    try {
      const { database, crdtManager, broadcastToAll } = handlerContext;
      const db = database as SqliteDatabase;
      const chatChannelRepo = db.getChatChannelRepository();

      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }

      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      await crdtManager.loadChannel(channelId, channel.sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          reply.code(500).send({ error: 'Failed to load channel document' });
          return;
        }

        try {
          channelDoc.restoreChannel();
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.toLowerCase().includes('purged')) {
            reply.code(422).send({ error: msg });
            return;
          }
          throw err;
        }

        const metadata = channelDoc.getMetadata();
        if (!metadata) {
          reply.code(500).send({ error: 'Failed to read channel document' });
          return;
        }

        await chatChannelRepo.upsertChannel({
          id: metadata.id,
          sdId: metadata.sdId,
          name: metadata.name,
          participantsJson: JSON.stringify(metadata.participants),
          pinnedLinkId: metadata.pinnedLinkId,
          deleted: metadata.deleted,
          purged: metadata.purged,
          created: metadata.created,
          modified: metadata.modified,
        });

        broadcastToAll('channel.restored', { channelId, sdId: channel.sdId });

        return {
          success: true,
          channel: toChannelResponse(metadata),
        };
      } finally {
        await crdtManager.unloadChannel(channelId);
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Permanently delete a chat channel
  assertMutatingEndpointInRegistry('POST', '/cli/channels/:channelId/purge');
  fastify.post<{
    Params: { channelId: string };
  }>('/cli/channels/:channelId/purge', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { channelId } = request.params;

    try {
      const { database } = handlerContext;
      const db = database as SqliteDatabase;
      const chatChannelRepo = db.getChatChannelRepository();

      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }

      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      try {
        await permanentlyDeleteChannel(handlerContext, channelId);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('must be soft-deleted')) {
          reply.code(422).send({ error: msg });
          return;
        }
        throw err;
      }

      return { success: true };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Edit a message in a chat channel
  assertMutatingEndpointInRegistry('PATCH', '/cli/channels/:channelId/messages/:messageId');
  fastify.patch<{
    Params: { channelId: string; messageId: string };
    Body: { content: string; format?: string };
  }>('/cli/channels/:channelId/messages/:messageId', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { channelId, messageId } = request.params;
    const { content, format } = request.body;

    if (!content || typeof content !== 'string' || content.trim().length === 0) {
      reply.code(400).send({ error: 'Message content is required' });
      return;
    }
    const parsedContent = parseChatMessageInput(content, format);
    if (!parsedContent.ok) {
      reply.code(400).send({ error: parsedContent.error });
      return;
    }

    try {
      const { database, crdtManager } = handlerContext;
      const db = database as SqliteDatabase;
      const chatChannelRepo = db.getChatChannelRepository();

      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }

      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      const existingMessage = await chatChannelRepo.getMessage(messageId);
      if (!existingMessage || existingMessage.channelId !== channelId) {
        reply.code(404).send({ error: 'Message not found' });
        return;
      }

      await crdtManager.loadChannel(channelId, channel.sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          reply.code(500).send({ error: 'Failed to load channel document' });
          return;
        }

        const resolved = await resolveLiveDocForEdit(
          channelId,
          channel.sdId,
          'channel',
          channelDoc.doc
        );
        if (!resolved.ok) {
          reply.code(resolved.status).send(resolved.body);
          return;
        }

        channelDoc.editMessage(messageId, {
          content: '',
          contentJson: parsedContent.contentJson,
        });

        const updatedMessage = channelDoc.getMessage(messageId);
        if (updatedMessage) {
          await chatChannelRepo.upsertMessage({
            id: updatedMessage.id,
            channelId: updatedMessage.channelId,
            authorId: updatedMessage.authorId,
            authorName: updatedMessage.authorName,
            authorHandle: updatedMessage.authorHandle,
            content: updatedMessage.content,
            contentJson: updatedMessage.contentJson ?? null,
            created: updatedMessage.created,
            modified: updatedMessage.modified,
            editedAt: updatedMessage.editedAt ?? null,
            deleted: updatedMessage.deleted,
            deletedAt: updatedMessage.deletedAt ?? null,
            embeddedLinksJson: JSON.stringify(updatedMessage.embeddedLinks),
          });
        }

        const replies = await chatChannelRepo.getRepliesForMessage(messageId);
        const reactions = await chatChannelRepo.getReactionsForTarget('message', messageId);

        return {
          success: true,
          message: updatedMessage
            ? await toMessageResponse(updatedMessage, db, channel.sdId, replies, reactions)
            : null,
        };
      } finally {
        await crdtManager.unloadChannel(channelId);
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Soft-delete a message in a chat channel
  assertMutatingEndpointInRegistry('DELETE', '/cli/channels/:channelId/messages/:messageId');
  fastify.delete<{
    Params: { channelId: string; messageId: string };
  }>('/cli/channels/:channelId/messages/:messageId', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { channelId, messageId } = request.params;

    try {
      const { database, crdtManager } = handlerContext;
      const db = database as SqliteDatabase;
      const chatChannelRepo = db.getChatChannelRepository();

      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }

      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      const existingMessage = await chatChannelRepo.getMessage(messageId);
      if (!existingMessage || existingMessage.channelId !== channelId) {
        reply.code(404).send({ error: 'Message not found' });
        return;
      }

      await crdtManager.loadChannel(channelId, channel.sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          reply.code(500).send({ error: 'Failed to load channel document' });
          return;
        }

        channelDoc.deleteMessage(messageId);

        const updatedMessage = channelDoc.getMessage(messageId);
        if (updatedMessage) {
          await chatChannelRepo.upsertMessage({
            id: updatedMessage.id,
            channelId: updatedMessage.channelId,
            authorId: updatedMessage.authorId,
            authorName: updatedMessage.authorName,
            authorHandle: updatedMessage.authorHandle,
            content: updatedMessage.content,
            contentJson: updatedMessage.contentJson ?? null,
            created: updatedMessage.created,
            modified: updatedMessage.modified,
            editedAt: updatedMessage.editedAt ?? null,
            deleted: updatedMessage.deleted,
            deletedAt: updatedMessage.deletedAt ?? null,
            embeddedLinksJson: JSON.stringify(updatedMessage.embeddedLinks),
          });
        }

        const replies = await chatChannelRepo.getRepliesForMessage(messageId);
        const reactions = await chatChannelRepo.getReactionsForTarget('message', messageId);

        return {
          success: true,
          message: updatedMessage
            ? await toMessageResponse(updatedMessage, db, channel.sdId, replies, reactions)
            : null,
        };
      } finally {
        await crdtManager.unloadChannel(channelId);
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Start server on Unix socket or named pipe
  // Ensure socket directory exists on Unix systems
  if (process.platform !== 'win32') {
    const socketDir = path.dirname(socketPath);
    fs.mkdirSync(socketDir, { recursive: true });

    // Remove existing socket file if it exists (from previous crashed instance)
    try {
      fs.unlinkSync(socketPath);
    } catch {
      // Ignore error if file doesn't exist
    }
  }

  await fastify.listen({ path: socketPath });
  console.log(`[CLI Server] Listening on ${socketPath}`);

  return fastify;
}
