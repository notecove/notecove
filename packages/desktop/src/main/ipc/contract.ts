/**
 * IPC Contract — Single source of truth for IPC channel signatures
 *
 * This module defines the type-safe contract between main and renderer processes.
 * Both handler registration (main) and preload API (renderer) should validate
 * against these types at compile time.
 *
 * Migration note: Channels are added incrementally. Not all channels are typed yet.
 * As channels are migrated, add them here and use typedHandle/typedInvoke.
 *
 * @see ADR/integration/ipc-protocol.md
 */

import type {
  AttachmentBrowseQuery,
  AttachmentBrowseResult,
  BacklinkItem,
  NoteCache,
  HeadingInfo,
  UnifiedSearchResult,
  TrustedPeer,
} from '@notecove/shared';
import type { NoteMetadata } from './types';
import type { TaskForExport } from '../../renderer/src/types/electron/export-import-types';

// ---------------------------------------------------------------------------
// Commands (renderer → main): channel → [params, return]
// ---------------------------------------------------------------------------

/**
 * IPC command signatures: maps channel name to [params tuple, return type].
 *
 * Usage:
 *   IPCCommandContract['note:load']  →  { params: [noteId: string]; result: void }
 */
export interface IPCCommandContract {
  // --- Note lifecycle (ref-counted) ---
  'note:load': { params: [noteId: string]; result: void };
  'note:unload': { params: [noteId: string]; result: void };
  /** Combined load + getState in one IPC round trip — preferred over calling both separately */
  'note:loadAndGetState': { params: [noteId: string]; result: Uint8Array };

  // --- Note CRDT operations (Uint8Array transfer) ---
  'note:getState': {
    params: [noteId: string, stateVector?: Uint8Array];
    result: Uint8Array;
  };
  'note:applyUpdate': {
    params: [noteId: string, update: Uint8Array, skipTimestampUpdate?: boolean];
    result: void;
  };

  // --- Note CRUD ---
  'note:create': {
    params: [sdId: string, folderId: string, initialContent: string];
    result: string;
  };
  'note:delete': { params: [noteId: string]; result: void };
  'note:restore': { params: [noteId: string]; result: void };
  'note:permanentDelete': { params: [noteId: string]; result: void };
  'note:duplicate': {
    params: [noteId: string, targetSdId?: string, targetFolderId?: string | null];
    result: string;
  };
  'note:togglePin': { params: [noteId: string]; result: void };
  'note:move': {
    params: [noteId: string, newFolderId: string | null, targetSdId?: string];
    result: void;
  };
  'note:getMetadata': { params: [noteId: string]; result: NoteMetadata };
  'note:updateTitle': {
    params: [noteId: string, title: string, contentText?: string];
    result: void;
  };
  'note:updateListPosition': {
    params: [noteId: string, position: string | null];
    result: void;
  };
  'note:updateFolderListPosition': {
    params: [noteId: string, position: string | null];
    result: void;
  };

  // --- Note queries ---
  'note:list': {
    params: [
      sdId: string,
      folderId?: string | null,
      tagFilter?: { includeTagIds?: string[]; excludeTagIds?: string[] },
    ];
    result: NoteCache[];
  };
  'note:search': {
    params: [query: string, limit?: number];
    result: { noteId: string; title: string; snippet: string; rank: number }[];
  };
  'note:searchUnified': {
    params: [
      query: string,
      limit?: number,
      tagFilter?: { includeTagIds?: string[]; excludeTagIds?: string[] },
    ];
    result: UnifiedSearchResult[];
  };
  'note:getRecentlyModified': {
    params: [limit?: number];
    result: UnifiedSearchResult[];
  };
  'note:getCountForFolder': {
    params: [sdId: string, folderId: string | null];
    result: number;
  };
  'note:getAllNotesCount': { params: [sdId: string]; result: number };
  'note:getDeletedNoteCount': { params: [sdId: string]; result: number };
  'note:emptyTrash': { params: [sdId: string]; result: number };

  // --- Folder operations ---
  'folder:list': { params: [sdId: string]; result: unknown };
  'folder:create': {
    params: [sdId: string, parentId: string | null, name: string];
    result: string;
  };
  'folder:rename': { params: [folderId: string, newName: string]; result: void };
  'folder:delete': { params: [folderId: string]; result: void };

  // --- Attachments Browser (read-only) ---
  'attachmentBrowser:search': {
    params: [query?: AttachmentBrowseQuery];
    result: AttachmentBrowseResult;
  };
  'attachmentBrowser:openOwner': {
    params: [itemId: string];
    result: { success: boolean; error?: string };
  };
  'attachmentBrowser:getImageThumbnail': {
    params: [attachmentId: string];
    result: string | null;
  };
  'attachmentBrowser:exportImage': {
    params: [attachmentId: string];
    result: string | null;
  };

  // --- Auto-update ---
  'update:check': { params: []; result: void };
  'update:install': { params: []; result: void };

  // --- Tab management (macOS) ---
  'window:newTab': { params: []; result: void };
  'window:openNoteInNewTab': {
    params: [noteId: string, minimal?: boolean];
    result: { success: boolean; error?: string };
  };
  'window:openTaskInNewTab': {
    params: [taskId: string, minimal?: boolean];
    result: { success: boolean; error?: string };
  };

  // --- Print Preview (gh#104) ---
  'window:openPrintPreviewForTask': {
    params: [taskId: string];
    result: { success: boolean; error?: string };
  };
  'export:getTasksForExport': {
    params: [taskIds: string[]];
    result: TaskForExport[];
  };

  // --- Presentation Mode ---
  'window:openPresentation': {
    params: [noteId: string];
    result: { success: boolean; error?: string };
  };
  'window:openSpeakerNotes': {
    params: [noteId: string];
    result: { success: boolean; error?: string };
  };
  'window:presentationSlideChanged': {
    params: [noteId: string, slideIndex: number];
    result: void;
  };
  'window:getPresentationCurrentSlide': {
    params: [noteId: string];
    result: number;
  };

  // --- Page width (wide page mode) ---
  'pageWidth:setItem': { params: [itemId: string, width: 'normal' | 'wide']; result: void };
  'pageWidth:setDefault': { params: [width: 'normal' | 'wide']; result: void };

  // --- Tag / Link ---
  'tag:getAll': {
    params: [];
    result: { id: string; name: string; count: number }[];
  };
  'tag:getForNotes': {
    params: [noteIds: string[]];
    result: Record<string, { id: string; name: string }[]>;
  };
  'link:getBacklinks': { params: [noteId: string]; result: NoteCache[] };
  'link:getBacklinksEnriched': { params: [noteId: string]; result: BacklinkItem[] };
  'link:getHeadingsForNote': { params: [noteId: string]; result: HeadingInfo[] };

  // --- Nearby Sync (MPC) ---
  'mpc:startSync': { params: []; result: void };
  'mpc:stopSync': { params: []; result: void };
  'mpc:getTrustedPeers': { params: []; result: TrustedPeer[] };
  'mpc:removeTrustedPeer': { params: [instanceId: string]; result: void };
  'mpc:isAvailable': { params: []; result: boolean };
  // Discovery flow (new Sync Nearby UI)
  'mpc:getCurrentState': { params: []; result: NearbySyncState };
  'mpc:startDiscovery': { params: []; result: void };
  'mpc:invitePeer': { params: [peerId: string]; result: void };
  'mpc:cancelDiscovery': { params: []; result: void };
}

// ---------------------------------------------------------------------------
// Events (main → renderer): channel → payload tuple
// ---------------------------------------------------------------------------

/**
 * Update info payload sent when an update is available or downloaded
 */
export interface UpdateInfo {
  version: string;
  releaseNotes?: string;
  /** True when auto-update cannot apply (e.g., Linux DEB/RPM) — user should download manually */
  manualDownloadRequired?: boolean;
}

/**
 * Download progress payload for update downloads
 */
export interface UpdateDownloadProgress {
  percent: number;
  bytesPerSecond: number;
  transferred: number;
  total: number;
}

/**
 * Discriminated union for the Sync Nearby window state machine.
 * Mirrors iOS NearbySyncState.
 */
export type NearbySyncState =
  | { status: 'idle' }
  | { status: 'discovering' }
  | { status: 'connecting'; peerName: string }
  | { status: 'handshaking'; peerName: string }
  | { status: 'awaitingApproval'; peerName: string }
  | { status: 'exchangingLogs'; peerName: string }
  | { status: 'syncing'; peerName: string; candidateCount: number; current: number }
  | { status: 'computing'; peerName: string; current: number; total: number }
  | { status: 'done'; peerName: string; itemsExchanged: number }
  | { status: 'failed'; error: string };

interface IPCEventContract {
  // --- Auto-update events ---
  'update:checking': [];
  'update:available': [info: UpdateInfo];
  'update:not-available': [info: UpdateInfo];
  'update:download-progress': [progress: UpdateDownloadProgress];
  'update:downloaded': [info: UpdateInfo];
  'update:error': [message: string];

  'note:updated': [noteId: string, update: Uint8Array];
  'note:deleted': [noteId: string];
  'note:restored': [noteId: string];
  'note:permanentDeleted': [noteId: string];
  'note:pinned': [data: { noteId: string; pinned: boolean }];
  'note:created': [data: { sdId: string; noteId: string; folderId: string | null }];
  'note:title-updated': [
    data: { noteId: string; title: string; modified: number; contentPreview?: string },
  ];
  'note:moved': [data: { noteId: string; oldFolderId: string | null; newFolderId: string }];
  /** Cross-SD move: note oldNoteId was replaced by newNoteId (renderers showing the old note should follow) */
  'note:migrated': [
    data: { oldNoteId: string; newNoteId: string; sdId: string; folderId: string | null },
  ];
  'note:modified-updated': [data: { noteId: string; modified: number }];
  'note:external-update': [data: { operation: string; noteIds: string[] }];
  'folder:updated': [folderId: string];
  'task:permanentDeleted': [taskId: string];
  /** itemId null = the default page width changed */
  'pageWidth:changed': [data: { itemId: string | null; width: 'normal' | 'wide' }];
  'presentation:slideChanged': [noteId: string, slideIndex: number];

  // --- Nearby Sync (MPC) ---
  /** Renderer should show an approval dialog and respond via mpc:approvalResponse */
  'mpc:requestApproval': [peerId: string, hostname: string, sharedSdKeys: string[]];
  'mpc:syncStatusChanged': [isSyncing: boolean];
  // Discovery flow events
  'mpc:peerDiscovered': [peerId: string, displayName: string];
  'mpc:peerLost': [peerId: string];
  'mpc:nearbyStateChanged': [state: NearbySyncState];
}

// ---------------------------------------------------------------------------
// Type helpers
// ---------------------------------------------------------------------------

/** Extract the params tuple for a command channel */
export type IPCParams<C extends keyof IPCCommandContract> = IPCCommandContract[C]['params'];

/** Extract the return type for a command channel */
export type IPCResult<C extends keyof IPCCommandContract> = IPCCommandContract[C]['result'];

/** Extract the event payload tuple */
export type IPCEventPayload<E extends keyof IPCEventContract> = IPCEventContract[E];
