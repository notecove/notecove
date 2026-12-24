/**
 * Note-related API: note operations, history, tags, and links
 */

import { ipcRenderer } from 'electron';
import type { NoteMetadata } from '../../main/ipc/types';
import type { BacklinkItem, NoteCache, HeadingInfo, UnifiedSearchResult } from '@notecove/shared';

export const noteApi = {
  load: (noteId: string): Promise<void> => ipcRenderer.invoke('note:load', noteId) as Promise<void>,
  /** Combined load + getState in one IPC round trip. Prefer this over calling load() then getState(). */
  loadAndGetState: (noteId: string): Promise<Uint8Array> =>
    ipcRenderer.invoke('note:loadAndGetState', noteId) as Promise<Uint8Array>,
  unload: (noteId: string): Promise<void> =>
    ipcRenderer.invoke('note:unload', noteId) as Promise<void>,
  getState: (noteId: string, stateVector?: Uint8Array): Promise<Uint8Array> =>
    ipcRenderer.invoke('note:getState', noteId, stateVector) as Promise<Uint8Array>,
  applyUpdate: (noteId: string, update: Uint8Array, skipTimestampUpdate?: boolean): Promise<void> =>
    ipcRenderer.invoke('note:applyUpdate', noteId, update, skipTimestampUpdate) as Promise<void>,
  create: (sdId: string, folderId: string | null, initialContent: string): Promise<string> =>
    ipcRenderer.invoke('note:create', sdId, folderId, initialContent) as Promise<string>,
  delete: (noteId: string): Promise<void> =>
    ipcRenderer.invoke('note:delete', noteId) as Promise<void>,
  restore: (noteId: string): Promise<void> =>
    ipcRenderer.invoke('note:restore', noteId) as Promise<void>,
  permanentDelete: (noteId: string): Promise<void> =>
    ipcRenderer.invoke('note:permanentDelete', noteId) as Promise<void>,
  duplicate: (
    noteId: string,
    targetSdId?: string,
    targetFolderId?: string | null
  ): Promise<string> =>
    ipcRenderer.invoke('note:duplicate', noteId, targetSdId, targetFolderId) as Promise<string>,
  togglePin: (noteId: string): Promise<void> =>
    ipcRenderer.invoke('note:togglePin', noteId) as Promise<void>,
  move: (noteId: string, newFolderId: string | null, targetSdId?: string): Promise<void> =>
    ipcRenderer.invoke('note:move', noteId, newFolderId, targetSdId) as Promise<void>,
  getMetadata: (noteId: string): Promise<NoteMetadata> =>
    ipcRenderer.invoke('note:getMetadata', noteId) as Promise<NoteMetadata>,
  findByIdPrefix: (partialId: string, limit?: number): Promise<NoteCache[]> =>
    ipcRenderer.invoke('note:findByIdPrefix', partialId, limit) as Promise<NoteCache[]>,
  updateTitle: (noteId: string, title: string, contentText?: string): Promise<void> =>
    ipcRenderer.invoke('note:updateTitle', noteId, title, contentText) as Promise<void>,
  updateListPosition: (noteId: string, position: string | null): Promise<void> =>
    ipcRenderer.invoke('note:updateListPosition', noteId, position) as Promise<void>,
  updateFolderListPosition: (noteId: string, position: string | null): Promise<void> =>
    ipcRenderer.invoke('note:updateFolderListPosition', noteId, position) as Promise<void>,
  list: (
    sdId: string,
    folderId?: string | null,
    tagFilter?: { includeTagIds?: string[]; excludeTagIds?: string[] }
  ): Promise<
    {
      id: string;
      title: string;
      sdId: string;
      folderId: string | null;
      created: number;
      modified: number;
      deleted: boolean;
      contentPreview: string;
      contentText: string;
    }[]
  > =>
    ipcRenderer.invoke('note:list', sdId, folderId, tagFilter) as Promise<
      {
        id: string;
        title: string;
        sdId: string;
        folderId: string | null;
        created: number;
        modified: number;
        deleted: boolean;
        contentPreview: string;
        contentText: string;
      }[]
    >,

  search: (
    query: string,
    limit?: number
  ): Promise<
    {
      noteId: string;
      title: string;
      snippet: string;
      rank: number;
    }[]
  > =>
    ipcRenderer.invoke('note:search', query, limit) as Promise<
      {
        noteId: string;
        title: string;
        snippet: string;
        rank: number;
      }[]
    >,

  searchUnified: (
    query: string,
    limit?: number,
    tagFilter?: { includeTagIds?: string[]; excludeTagIds?: string[] }
  ): Promise<UnifiedSearchResult[]> =>
    ipcRenderer.invoke('note:searchUnified', query, limit, tagFilter) as Promise<
      UnifiedSearchResult[]
    >,

  getRecentlyModified: (limit?: number): Promise<UnifiedSearchResult[]> =>
    ipcRenderer.invoke('note:getRecentlyModified', limit) as Promise<UnifiedSearchResult[]>,

  getCountForFolder: (sdId: string, folderId: string | null): Promise<number> =>
    ipcRenderer.invoke('note:getCountForFolder', sdId, folderId) as Promise<number>,
  getAllNotesCount: (sdId: string): Promise<number> =>
    ipcRenderer.invoke('note:getAllNotesCount', sdId) as Promise<number>,
  getDeletedNoteCount: (sdId: string): Promise<number> =>
    ipcRenderer.invoke('note:getDeletedNoteCount', sdId) as Promise<number>,
  emptyTrash: (sdId: string): Promise<number> =>
    ipcRenderer.invoke('note:emptyTrash', sdId) as Promise<number>,
  createSnapshot: (
    noteId: string
  ): Promise<{ success: boolean; filename?: string; error?: string }> =>
    ipcRenderer.invoke('note:createSnapshot', noteId) as Promise<{
      success: boolean;
      filename?: string;
      error?: string;
    }>,
  getInfo: (noteId: string) =>
    ipcRenderer.invoke('note:getInfo', noteId) as Promise<{
      id: string;
      title: string;
      sdId: string;
      sdName: string;
      sdPath: string;
      folderId: string | null;
      folderName: string | null;
      folderPath: string | null;
      fullFolderPath: string;
      created: number;
      modified: number;
      tags: string[];
      characterCount: number;
      wordCount: number;
      paragraphCount: number;
      vectorClock: Record<string, { sequence: number; offset: number; file: string }>;
      documentHash: string;
      crdtUpdateCount: number;
      noteDirPath: string;
      totalFileSize: number;
      snapshotCount: number;
      deleted: boolean;
      pinned: boolean;
      contentPreview: string;
    } | null>,
  reloadFromCRDTLogs: (noteId: string): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('note:reloadFromCRDTLogs', noteId) as Promise<{
      success: boolean;
      error?: string;
    }>,
  getSyncEvents: (
    noteId: string
  ): Promise<
    {
      id: string;
      timestamp: number;
      noteId: string;
      direction: 'outgoing' | 'incoming';
      instanceId: string;
      summary: string;
      sequence: number;
      updateSize: number;
    }[]
  > =>
    ipcRenderer.invoke('note:getSyncEvents', noteId) as Promise<
      {
        id: string;
        timestamp: number;
        noteId: string;
        direction: 'outgoing' | 'incoming';
        instanceId: string;
        summary: string;
        sequence: number;
        updateSize: number;
      }[]
    >,

  getFolderWordCount: (
    sdId: string,
    folderId: string,
    includeSubfolders: boolean
  ): Promise<number> =>
    ipcRenderer.invoke(
      'note:getFolderWordCount',
      sdId,
      folderId,
      includeSubfolders
    ) as Promise<number>,

  getTotalWordCount: (sdId: string): Promise<number> =>
    ipcRenderer.invoke('note:getTotalWordCount', sdId) as Promise<number>,

  // Event listeners
  onUpdated: (callback: (noteId: string, update: Uint8Array) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      noteId: string,
      update: Uint8Array
    ): void => {
      callback(noteId, update);
    };
    ipcRenderer.on('note:updated', listener);
    return () => {
      ipcRenderer.removeListener('note:updated', listener);
    };
  },
  onMetadataUpdated: (
    callback: (note: {
      id: string;
      folderListPosition?: string | null;
      listPosition?: string | null;
      pinned?: boolean;
      [key: string]: unknown;
    }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      note: {
        id: string;
        folderListPosition?: string | null;
        listPosition?: string | null;
        pinned?: boolean;
        [key: string]: unknown;
      }
    ): void => {
      callback(note);
    };
    ipcRenderer.on('note:metadata-updated', listener);
    return () => {
      ipcRenderer.removeListener('note:metadata-updated', listener);
    };
  },
  onDeleted: (callback: (noteId: string) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, noteId: string): void => {
      callback(noteId);
    };
    ipcRenderer.on('note:deleted', listener);
    return () => {
      ipcRenderer.removeListener('note:deleted', listener);
    };
  },
  onRestored: (callback: (noteId: string) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, noteId: string): void => {
      callback(noteId);
    };
    ipcRenderer.on('note:restored', listener);
    return () => {
      ipcRenderer.removeListener('note:restored', listener);
    };
  },
  onPermanentDeleted: (callback: (noteId: string) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, noteId: string): void => {
      callback(noteId);
    };
    ipcRenderer.on('note:permanentDeleted', listener);
    return () => {
      ipcRenderer.removeListener('note:permanentDeleted', listener);
    };
  },
  onPinned: (callback: (data: { noteId: string; pinned: boolean }) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { noteId: string; pinned: boolean }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('note:pinned', listener);
    return () => {
      ipcRenderer.removeListener('note:pinned', listener);
    };
  },
  onCreated: (
    callback: (data: { sdId: string; noteId: string; folderId: string | null }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { sdId: string; noteId: string; folderId: string | null }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('note:created', listener);
    return () => {
      ipcRenderer.removeListener('note:created', listener);
    };
  },
  onExternalUpdate: (
    callback: (data: { operation: string; noteIds: string[] }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { operation: string; noteIds: string[] }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('note:external-update', listener);
    return () => {
      ipcRenderer.removeListener('note:external-update', listener);
    };
  },
  onTitleUpdated: (
    callback: (data: {
      noteId: string;
      title: string;
      modified: number;
      contentPreview?: string;
    }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { noteId: string; title: string; modified: number; contentPreview?: string }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('note:title-updated', listener);
    return () => {
      ipcRenderer.removeListener('note:title-updated', listener);
    };
  },
  onMoved: (
    callback: (data: { noteId: string; oldFolderId: string | null; newFolderId: string }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { noteId: string; oldFolderId: string | null; newFolderId: string }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('note:moved', listener);
    return () => {
      ipcRenderer.removeListener('note:moved', listener);
    };
  },
  onMigrated: (
    callback: (data: {
      oldNoteId: string;
      newNoteId: string;
      sdId: string;
      folderId: string | null;
    }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { oldNoteId: string; newNoteId: string; sdId: string; folderId: string | null }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('note:migrated', listener);
    return () => {
      ipcRenderer.removeListener('note:migrated', listener);
    };
  },
  onModifiedUpdated: (
    callback: (data: { noteId: string; modified: number }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { noteId: string; modified: number }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('note:modified-updated', listener);
    return () => {
      ipcRenderer.removeListener('note:modified-updated', listener);
    };
  },
  onSyncEvent: (
    callback: (event: {
      id: string;
      timestamp: number;
      noteId: string;
      direction: 'outgoing' | 'incoming';
      instanceId: string;
      summary: string;
      sequence: number;
      updateSize: number;
    }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      syncEvent: {
        id: string;
        timestamp: number;
        noteId: string;
        direction: 'outgoing' | 'incoming';
        instanceId: string;
        summary: string;
        sequence: number;
        updateSize: number;
      }
    ): void => {
      callback(syncEvent);
    };
    ipcRenderer.on('note:syncEvent', listener);
    return () => {
      ipcRenderer.removeListener('note:syncEvent', listener);
    };
  },

  /** Fire-and-forget signal that a note was opened in the UI. Drives note.opened event. */
  signalOpened: (noteId: string): void => {
    ipcRenderer.send('note:opened', noteId);
  },
};

export const historyApi = {
  getTimeline: (noteId: string) => ipcRenderer.invoke('history:getTimeline', noteId),
  getStats: (noteId: string) => ipcRenderer.invoke('history:getStats', noteId),
  reconstructAt: (noteId: string, point: { timestamp: number; updateIndex?: number }) =>
    ipcRenderer.invoke('history:reconstructAt', noteId, point),
  getSessionPreview: (noteId: string, sessionId: string) =>
    ipcRenderer.invoke('history:getSessionPreview', noteId, sessionId),
  createTag: (noteId: string, name: string, stateVector: Uint8Array, historyTimestamp?: number) =>
    ipcRenderer.invoke('history:createTag', noteId, name, stateVector, historyTimestamp),
  getTags: (noteId: string) => ipcRenderer.invoke('history:getTags', noteId),
  updateTag: (noteId: string, tagId: string, name: string) =>
    ipcRenderer.invoke('history:updateTag', noteId, tagId, name),
  deleteTag: (noteId: string, tagId: string) =>
    ipcRenderer.invoke('history:deleteTag', noteId, tagId),
  computeDiff: (noteId: string, pointA: { timestamp: number }, pointB: { timestamp: number }) =>
    ipcRenderer.invoke('history:computeDiff', noteId, pointA, pointB),
  duplicateAtPoint: (
    noteId: string,
    point: { timestamp: number },
    titleSuffix: string
  ): Promise<string> =>
    ipcRenderer.invoke('history:duplicateAtPoint', noteId, point, titleSuffix) as Promise<string>,
  resolveInstanceIds: (noteId: string, instanceIds: string[]): Promise<Record<string, string>> =>
    ipcRenderer.invoke('history:resolveInstanceIds', noteId, instanceIds) as Promise<
      Record<string, string>
    >,
  getFullStateAt: (noteId: string, point: { timestamp: number }): Promise<Uint8Array> =>
    ipcRenderer.invoke('history:getFullStateAt', noteId, point) as Promise<Uint8Array>,
  /**
   * Restore note content to its state at the given timestamp.
   * Applies the restoration as a transaction on the live doc — no return value needed.
   */
  restoreAt: (noteId: string, point: { timestamp: number }): Promise<void> =>
    ipcRenderer.invoke('history:restoreAt', noteId, point) as Promise<void>,
};

export const tagApi = {
  getAll: (): Promise<{ id: string; name: string; count: number }[]> =>
    ipcRenderer.invoke('tag:getAll') as Promise<{ id: string; name: string; count: number }[]>,
  getForNotes: (noteIds: string[]): Promise<Record<string, { id: string; name: string }[]>> =>
    ipcRenderer.invoke('tag:getForNotes', noteIds) as Promise<
      Record<string, { id: string; name: string }[]>
    >,
};

export const linkApi = {
  getBacklinks: (noteId: string): Promise<NoteCache[]> =>
    ipcRenderer.invoke('link:getBacklinks', noteId) as Promise<NoteCache[]>,
  getBacklinksEnriched: (noteId: string): Promise<BacklinkItem[]> =>
    ipcRenderer.invoke('link:getBacklinksEnriched', noteId) as Promise<BacklinkItem[]>,
  getSimilarNotes: (
    noteId: string,
    limit?: number
  ): Promise<
    {
      noteId: string;
      title: string;
      sdId: string;
      folderId: string | null;
      created: number;
      modified: number;
      heading: string | null;
      distance: number;
      inboundLinkCount: number;
      score: number;
    }[]
  > =>
    ipcRenderer.invoke('link:getSimilarNotes', noteId, limit) as Promise<
      {
        noteId: string;
        title: string;
        sdId: string;
        folderId: string | null;
        created: number;
        modified: number;
        heading: string | null;
        distance: number;
        inboundLinkCount: number;
        score: number;
      }[]
    >,
  searchNotesForAutocomplete: (
    query: string
  ): Promise<
    {
      id: string;
      title: string;
      sdId: string;
      folderId: string | null;
      folderPath: string;
      created: number;
      modified: number;
    }[]
  > =>
    ipcRenderer.invoke('link:searchNotesForAutocomplete', query) as Promise<
      {
        id: string;
        title: string;
        sdId: string;
        folderId: string | null;
        folderPath: string;
        created: number;
        modified: number;
      }[]
    >,
  searchFoldersForAutocomplete: (
    query: string
  ): Promise<{ id: string; name: string; path: string; sdId: string; sdName: string }[]> =>
    ipcRenderer.invoke('link:searchFoldersForAutocomplete', query) as Promise<
      { id: string; name: string; path: string; sdId: string; sdName: string }[]
    >,
  getFolderById: (
    folderId: string
  ): Promise<{ id: string; name: string; path: string; sdId: string; sdName: string } | null> =>
    ipcRenderer.invoke('link:getFolderById', folderId) as Promise<{
      id: string;
      name: string;
      path: string;
      sdId: string;
      sdName: string;
    } | null>,
  /**
   * Get all headings from a note for autocomplete and display.
   * @param noteId The note ID to get headings from
   * @returns Array of headings with text, level, and ID
   */
  getHeadingsForNote: (noteId: string): Promise<HeadingInfo[]> =>
    ipcRenderer.invoke('link:getHeadingsForNote', noteId) as Promise<HeadingInfo[]>,
  /**
   * Debug note resolution for inter-note links.
   * Returns diagnostic information about why a note might not be resolving.
   * @param noteId The note ID to debug
   * @returns Debug information about the note
   */
  debugNoteResolution: (
    noteId: string
  ): Promise<{
    noteId: string;
    existsInDatabase: boolean;
    noteData: {
      id: string;
      title: string;
      deleted: boolean;
      sdId: string;
      created: number;
      modified: number;
    } | null;
    isTask: boolean;
    taskData: unknown;
    foundInGetActiveNotes: boolean;
    foundInSearchNotesForAutocomplete: boolean;
    allActiveNotesCount: number;
    searchResults: Array<{ id: string; title: string }>;
  }> => ipcRenderer.invoke('link:debugNoteResolution', noteId),
};
