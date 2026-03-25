/**
 * Browser stub for window.electronAPI
 *
 * This provides a minimal stub implementation that allows the app to load
 * in a browser context. Methods throw errors indicating they need the
 * real web client implementation (to be added in Phase 4).
 *
 * This file is used during the Phase 0 spike to prove the build works.
 */

type StubAsyncFunction = (...args: unknown[]) => Promise<never>;

const notImplemented = (method: string): StubAsyncFunction => {
  return () => {
    throw new Error(`[Browser] ${method} not yet implemented. Web client coming in Phase 4.`);
  };
};

// Event subscription stub - returns a no-op unsubscribe function
const stubEventSubscription = (_callback: unknown): (() => void) => {
  return () => {
    /* no-op unsubscribe */
  };
};

/**
 * Stub implementation of window.electronAPI for browser context.
 * All methods throw "not implemented" errors.
 */
export const browserApiStub: typeof window.electronAPI = {
  platform: 'browser',

  note: {
    load: notImplemented('note.load'),
    unload: notImplemented('note.unload'),
    getState: notImplemented('note.getState'),
    applyUpdate: notImplemented('note.applyUpdate'),
    create: notImplemented('note.create'),
    delete: notImplemented('note.delete'),
    restore: notImplemented('note.restore'),
    permanentDelete: notImplemented('note.permanentDelete'),
    duplicate: notImplemented('note.duplicate'),
    togglePin: notImplemented('note.togglePin'),
    move: notImplemented('note.move'),
    getMetadata: notImplemented('note.getMetadata'),
    updateTitle: notImplemented('note.updateTitle'),
    updateListPosition: notImplemented('note.updateListPosition'),
    updateFolderListPosition: notImplemented('note.updateFolderListPosition'),
    list: notImplemented('note.list'),
    search: notImplemented('note.search'),
    searchUnified: notImplemented('note.searchUnified'),
    getCountForFolder: notImplemented('note.getCountForFolder'),
    getAllNotesCount: notImplemented('note.getAllNotesCount'),
    getDeletedNoteCount: notImplemented('note.getDeletedNoteCount'),
    emptyTrash: notImplemented('note.emptyTrash'),
    createSnapshot: notImplemented('note.createSnapshot'),
    getInfo: notImplemented('note.getInfo'),
    reloadFromCRDTLogs: notImplemented('note.reloadFromCRDTLogs'),
    getSyncEvents: notImplemented('note.getSyncEvents'),
    getFolderWordCount: notImplemented('note.getFolderWordCount'),
    onUpdated: stubEventSubscription,
    onDeleted: stubEventSubscription,
    onRestored: stubEventSubscription,
    onPermanentDeleted: stubEventSubscription,
    onPinned: stubEventSubscription,
    onCreated: stubEventSubscription,
    onExternalUpdate: stubEventSubscription,
    onTitleUpdated: stubEventSubscription,
    onMoved: stubEventSubscription,
    onModifiedUpdated: stubEventSubscription,
    onSyncEvent: stubEventSubscription,
  },

  history: {
    getTimeline: notImplemented('history.getTimeline'),
    getStats: notImplemented('history.getStats'),
    reconstructAt: notImplemented('history.reconstructAt'),
    getSessionPreview: notImplemented('history.getSessionPreview'),
    createTag: notImplemented('history.createTag'),
    getTags: notImplemented('history.getTags'),
    updateTag: notImplemented('history.updateTag'),
    deleteTag: notImplemented('history.deleteTag'),
    computeDiff: notImplemented('history.computeDiff'),
    duplicateAtPoint: notImplemented('history.duplicateAtPoint'),
    resolveInstanceIds: notImplemented('history.resolveInstanceIds'),
    getFullStateAt: notImplemented('history.getFullStateAt'),
    restoreAt: notImplemented('history.restoreAt'),
  },

  tag: {
    getAll: notImplemented('tag.getAll'),
    getForNotes: notImplemented('tag.getForNotes'),
  },

  link: {
    getBacklinks: notImplemented('link.getBacklinks'),
    searchNotesForAutocomplete: notImplemented('link.searchNotesForAutocomplete'),
    getHeadingsForNote: notImplemented('link.getHeadingsForNote'),
  },

  folder: {
    list: notImplemented('folder.list'),
    listAll: notImplemented('folder.listAll'),
    get: notImplemented('folder.get'),
    getChildInfo: notImplemented('folder.getChildInfo'),
    create: notImplemented('folder.create'),
    rename: notImplemented('folder.rename'),
    delete: notImplemented('folder.delete'),
    move: notImplemented('folder.move'),
    reorder: notImplemented('folder.reorder'),
    onUpdated: stubEventSubscription,
    emitSelected: notImplemented('folder.emitSelected'),
    onSelected: stubEventSubscription,
  },

  sd: {
    list: notImplemented('sd.list'),
    create: notImplemented('sd.create'),
    createNew: notImplemented('sd.createNew'),
    setFolderIcon: notImplemented('sd.setFolderIcon'),
    setActive: notImplemented('sd.setActive'),
    getActive: notImplemented('sd.getActive'),
    delete: notImplemented('sd.delete'),
    rename: notImplemented('sd.rename'),
    selectPath: notImplemented('sd.selectPath'),
    checkExistingSd: notImplemented('sd.checkExistingSd'),
    getCloudStoragePaths: notImplemented('sd.getCloudStoragePaths'),
    onOpenSettings: stubEventSubscription,
    onUpdated: stubEventSubscription,
    onInitProgress: stubEventSubscription,
    onInitComplete: stubEventSubscription,
    onInitError: stubEventSubscription,
    onCloudSyncWarning: stubEventSubscription,
    pinCloudSync: notImplemented('sd.pinCloudSync'),
    dismissCloudSyncWarning: notImplemented('sd.dismissCloudSyncWarning'),
  },

  sync: {
    openWindow: notImplemented('sync.openWindow'),
    getStatus: notImplemented('sync.getStatus'),
    exportDiagnostics: notImplemented('sync.exportDiagnostics'),
    onProgress: stubEventSubscription,
    onStatusChanged: stubEventSubscription,
    getActiveSyncs: notImplemented('sync.getActiveSyncs'),
    onActiveSyncsChanged: stubEventSubscription,
  },

  polling: {
    getSettings: notImplemented('polling.getSettings'),
    setSettings: notImplemented('polling.setSettings'),
    getSettingsForSd: notImplemented('polling.getSettingsForSd'),
    setSettingsForSd: notImplemented('polling.setSettingsForSd'),
    getGroupStatus: notImplemented('polling.getGroupStatus'),
  },

  appState: {
    get: notImplemented('appState.get'),
    set: notImplemented('appState.set'),
  },

  shutdown: {
    onProgress: stubEventSubscription,
    onComplete: stubEventSubscription,
  },

  config: {
    getDatabasePath: notImplemented('config.getDatabasePath'),
    setDatabasePath: notImplemented('config.setDatabasePath'),
    getLastSeenVersion: notImplemented('config.getLastSeenVersion'),
    markVersionSeen: notImplemented('config.markVersionSeen'),
  },

  telemetry: {
    getSettings: notImplemented('telemetry.getSettings'),
    updateSettings: notImplemented('telemetry.updateSettings'),
  },

  diagnostics: {
    getDuplicateNotes: notImplemented('diagnostics.getDuplicateNotes'),
    getOrphanedCRDTFiles: notImplemented('diagnostics.getOrphanedCRDTFiles'),
    getMissingCRDTFiles: notImplemented('diagnostics.getMissingCRDTFiles'),
    getStaleMigrationLocks: notImplemented('diagnostics.getStaleMigrationLocks'),
    getOrphanedActivityLogs: notImplemented('diagnostics.getOrphanedActivityLogs'),
    removeStaleMigrationLock: notImplemented('diagnostics.removeStaleMigrationLock'),
    cleanupOrphanedActivityLog: notImplemented('diagnostics.cleanupOrphanedActivityLog'),
    importOrphanedCRDT: notImplemented('diagnostics.importOrphanedCRDT'),
    deleteMissingCRDTEntry: notImplemented('diagnostics.deleteMissingCRDTEntry'),
    deleteDuplicateNote: notImplemented('diagnostics.deleteDuplicateNote'),
    checkFolderTreeHealth: notImplemented('diagnostics.checkFolderTreeHealth'),
    repairFolderTree: notImplemented('diagnostics.repairFolderTree'),
  },

  menu: {
    onNewNote: stubEventSubscription,
    onNewFolder: stubEventSubscription,
    onFind: stubEventSubscription,
    onFindInNote: stubEventSubscription,
    onToggleDarkMode: stubEventSubscription,
    onToggleFolderPanel: stubEventSubscription,
    onToggleTagsPanel: stubEventSubscription,
    onToggleNotesListPanel: stubEventSubscription,
    onCreateSnapshot: stubEventSubscription,
    onViewHistory: stubEventSubscription,
    onItemInfo: stubEventSubscription,
    onExportSelectedNotes: stubEventSubscription,
    onExportAllNotes: stubEventSubscription,
    onExportNoteDocx: stubEventSubscription,
    onExportSelectedNotesDocx: stubEventSubscription,
    onImportMarkdown: stubEventSubscription,
    onReloadFromCRDTLogs: stubEventSubscription,
    onReindexNotes: stubEventSubscription,
    onRepairFolderTree: stubEventSubscription,
    onStorageInspector: stubEventSubscription,
    onFeatureFlags: stubEventSubscription,
    onPrint: stubEventSubscription,
    onPresent: stubEventSubscription,
    onViewItemJSON: stubEventSubscription,
    onCliInstall: stubEventSubscription,
    onCliUninstall: stubEventSubscription,
    onCliStatus: stubEventSubscription,
    setEnabled: (_id: unknown, _enabled: unknown): void => {},
  },

  tools: {
    reindexNotes: notImplemented('tools.reindexNotes'),
    onReindexProgress: stubEventSubscription,
    onReindexComplete: stubEventSubscription,
    onReindexError: stubEventSubscription,
  },

  cliIntegration: {
    getStatus: notImplemented('cliIntegration.getStatus'),
    getShells: notImplemented('cliIntegration.getShells'),
    install: notImplemented('cliIntegration.install'),
    uninstall: notImplemented('cliIntegration.uninstall'),
    getConfig: notImplemented('cliIntegration.getConfig'),
  },

  export: {
    selectDirectory: notImplemented('export.selectDirectory'),
    writeFile: notImplemented('export.writeFile'),
    createDirectory: notImplemented('export.createDirectory'),
    getNotesForExport: notImplemented('export.getNotesForExport'),
    showCompletionMessage: notImplemented('export.showCompletionMessage'),
    copyImageFile: notImplemented('export.copyImageFile'),
    getFolderPath: notImplemented('export.getFolderPath'),
    noteToDocx: notImplemented('export.noteToDocx'),
    notesToDocx: notImplemented('export.notesToDocx'),
  },

  import: {
    selectSource: notImplemented('import.selectSource'),
    scanSource: notImplemented('import.scanSource'),
    execute: notImplemented('import.execute'),
    cancel: notImplemented('import.cancel'),
    onProgress: stubEventSubscription,
  },

  testing: {
    createWindow: notImplemented('testing.createWindow'),
    setNoteTimestamp: notImplemented('testing.setNoteTimestamp'),
    getAllTags: notImplemented('testing.getAllTags'),
    getTagsForNote: notImplemented('testing.getTagsForNote'),
    getNoteById: notImplemented('testing.getNoteById'),
    onFileWatcherEvent: stubEventSubscription,
    onGracePeriodEnded: stubEventSubscription,
    onActivitySyncComplete: stubEventSubscription,
    onActivityWatcherDebug: stubEventSubscription,
    onInitialSyncComplete: stubEventSubscription,
    onAllInitialSyncsComplete: stubEventSubscription,
  },

  app: {
    getInfo: notImplemented('app.getInfo'),
    signalReady: () => {
      // No-op in browser stub — splash coordination is Electron-only
    },
    onShowTip: () => {
      // No-op in browser stub — Help menu is Electron-only
      return () => {};
    },
  },

  webServer: {
    start: notImplemented('webServer.start'),
    stop: notImplemented('webServer.stop'),
    getStatus: notImplemented('webServer.getStatus'),
    getSettings: notImplemented('webServer.getSettings'),
    setSettings: notImplemented('webServer.setSettings'),
    regenerateToken: notImplemented('webServer.regenerateToken'),
    getConnectedClients: notImplemented('webServer.getConnectedClients'),
    disconnectClient: notImplemented('webServer.disconnectClient'),
    disconnectAllClients: notImplemented('webServer.disconnectAllClients'),
    getCertificateInfo: notImplemented('webServer.getCertificateInfo'),
  },

  shell: {
    openExternal: notImplemented('shell.openExternal'),
    openPath: notImplemented('shell.openPath'),
  },

  clipboard: {
    writeText: notImplemented('clipboard.writeText'),
    readText: notImplemented('clipboard.readText'),
    writeRich: notImplemented('clipboard.writeRich'),
  },

  windowState: {
    reportCurrentNote: notImplemented('windowState.reportCurrentNote'),
    reportEditorState: notImplemented('windowState.reportEditorState'),
    reportPanelLayout: notImplemented('windowState.reportPanelLayout'),
    getSavedState: notImplemented('windowState.getSavedState'),
    reportVisibleNotes: notImplemented('windowState.reportVisibleNotes'),
    reportVisibleTasks: notImplemented('windowState.reportVisibleTasks'),
  },

  window: {
    onWindowConfigure: () => () => {},
    openNoteInfo: notImplemented('window.openNoteInfo'),
    openStorageInspector: notImplemented('window.openStorageInspector'),
    openPrintPreview: notImplemented('window.openPrintPreview'),
    openPresentation: notImplemented('window.openPresentation'),
    openSpeakerNotes: notImplemented('window.openSpeakerNotes'),
    presentationSlideChanged: notImplemented('window.presentationSlideChanged'),
    getPresentationCurrentSlide: notImplemented('window.getPresentationCurrentSlide'),
    onPresentationSlideChanged: () => () => {},
    openJSONViewer: notImplemented('window.openJSONViewer'),
    openNoteInNewWindow: notImplemented('window.openNoteInNewWindow'),
    openTaskInNewWindow: notImplemented('window.openTaskInNewWindow'),
  },

  image: {
    save: notImplemented('image.save'),
    getDataUrl: notImplemented('image.getDataUrl'),
    getPath: notImplemented('image.getPath'),
    delete: notImplemented('image.delete'),
    exists: notImplemented('image.exists'),
    getMetadata: notImplemented('image.getMetadata'),
    list: notImplemented('image.list'),
    getStorageStats: notImplemented('image.getStorageStats'),
    pickAndSave: notImplemented('image.pickAndSave'),
    downloadAndSave: notImplemented('image.downloadAndSave'),
    copyToClipboard: notImplemented('image.copyToClipboard'),
    saveAs: notImplemented('image.saveAs'),
    openExternal: notImplemented('image.openExternal'),
    copyToSD: notImplemented('image.copyToSD'),
    onAvailable: () => () => {
      /* No-op in browser mode */
    },
  },

  thumbnail: {
    get: notImplemented('thumbnail.get'),
    getDataUrl: notImplemented('thumbnail.getDataUrl'),
    exists: notImplemented('thumbnail.exists'),
    delete: notImplemented('thumbnail.delete'),
    generate: notImplemented('thumbnail.generate'),
  },

  media: {
    saveForNote: notImplemented('media.saveForNote'),
    saveForTask: notImplemented('media.saveForTask'),
    getDataUrlForNote: notImplemented('media.getDataUrlForNote'),
    getDataUrlForTask: notImplemented('media.getDataUrlForTask'),
    getPathForNote: notImplemented('media.getPathForNote'),
    getPathForTask: notImplemented('media.getPathForTask'),
    listForNote: notImplemented('media.listForNote'),
    listForTask: notImplemented('media.listForTask'),
    deleteForNote: notImplemented('media.deleteForNote'),
    deleteForTask: notImplemented('media.deleteForTask'),
    getByRef: notImplemented('media.getByRef'),
    pickAndSaveForNote: notImplemented('media.pickAndSaveForNote'),
    pickAndSaveForTask: notImplemented('media.pickAndSaveForTask'),
    downloadAndSaveForNote: notImplemented('media.downloadAndSaveForNote'),
  },

  attachment: {
    getPdfPath: notImplemented('attachment.getPdfPath'),
    getPdfData: notImplemented('attachment.getPdfData'),
    getThumbnailPath: notImplemented('attachment.getThumbnailPath'),
    getThumbnailDataUrl: notImplemented('attachment.getThumbnailDataUrl'),
    addPdf: notImplemented('attachment.addPdf'),
    pickAndAddPdf: notImplemented('attachment.pickAndAddPdf'),
    exportPdf: notImplemented('attachment.exportPdf'),
    deletePdf: notImplemented('attachment.deletePdf'),
    // Video methods
    getVideoPath: notImplemented('attachment.getVideoPath'),
    getVideoThumbnailDataUrl: notImplemented('attachment.getVideoThumbnailDataUrl'),
    addVideo: notImplemented('attachment.addVideo'),
    pickAndAddVideo: notImplemented('attachment.pickAndAddVideo'),
    exportVideo: notImplemented('attachment.exportVideo'),
    deleteVideo: notImplemented('attachment.deleteVideo'),
  },

  inspector: {
    listSDContents: notImplemented('inspector.listSDContents'),
    readFileInfo: notImplemented('inspector.readFileInfo'),
    parseFile: notImplemented('inspector.parseFile'),
  },

  comment: {
    getThreads: notImplemented('comment.getThreads'),
    addThread: notImplemented('comment.addThread'),
    updateThread: notImplemented('comment.updateThread'),
    deleteThread: notImplemented('comment.deleteThread'),
    addReply: notImplemented('comment.addReply'),
    getReplies: notImplemented('comment.getReplies'),
    updateReply: notImplemented('comment.updateReply'),
    deleteReply: notImplemented('comment.deleteReply'),
    getReactions: notImplemented('comment.getReactions'),
    addReaction: notImplemented('comment.addReaction'),
    removeReaction: notImplemented('comment.removeReaction'),
    onThreadAdded: stubEventSubscription,
    onThreadUpdated: stubEventSubscription,
    onThreadDeleted: stubEventSubscription,
    onReplyAdded: stubEventSubscription,
    onReplyUpdated: stubEventSubscription,
    onReplyDeleted: stubEventSubscription,
    onReactionAdded: stubEventSubscription,
    onReactionRemoved: stubEventSubscription,
  },

  mention: {
    getUsers: notImplemented('mention.getUsers'),
  },

  user: {
    getCurrentProfile: notImplemented('user.getCurrentProfile'),
    getProfileMode: () => Promise.resolve('local' as const),
    onProfileChanged: stubEventSubscription,
  },

  theme: {
    set: notImplemented('theme.set'),
    onChanged: stubEventSubscription,
  },

  checkboxSettings: {
    onChanged: stubEventSubscription,
  },

  spellcheckSettings: {
    onChanged: stubEventSubscription,
    isWordMisspelled: () => false,
    getWordSuggestions: () => [],
  },

  fontSettings: {
    set: notImplemented('fontSettings.set'),
    onChanged: stubEventSubscription,
  },

  featureFlags: {
    getAll: notImplemented('featureFlags.getAll'),
    get: notImplemented('featureFlags.get'),
    set: notImplemented('featureFlags.set'),
    onChange: stubEventSubscription,
  },

  oembed: {
    unfurl: notImplemented('oembed.unfurl'),
    refresh: notImplemented('oembed.refresh'),
    clearCache: notImplemented('oembed.clearCache'),
    getCacheStats: notImplemented('oembed.getCacheStats'),
    getFavicon: notImplemented('oembed.getFavicon'),
    debug: {
      listFavicons: notImplemented('oembed.debug.listFavicons'),
      listThumbnails: notImplemented('oembed.debug.listThumbnails'),
      listFetchCache: notImplemented('oembed.debug.listFetchCache'),
      deleteFavicon: notImplemented('oembed.debug.deleteFavicon'),
      deleteThumbnail: notImplemented('oembed.debug.deleteThumbnail'),
      clearAllFavicons: notImplemented('oembed.debug.clearAllFavicons'),
      clearAllThumbnails: notImplemented('oembed.debug.clearAllThumbnails'),
    },
  },

  task: {
    create: notImplemented('task.create'),
    get: notImplemented('task.get'),
    getBySlug: notImplemented('task.getBySlug'),
    update: notImplemented('task.update'),
    delete: notImplemented('task.delete'),
    move: notImplemented('task.move'),
    moveToProject: notImplemented('task.moveToProject'),
    permanentDelete: notImplemented('task.permanentDelete'),
    emptyTrash: notImplemented('task.emptyTrash'),
    getDeletedTaskCount: notImplemented('task.getDeletedTaskCount'),
    list: notImplemented('task.list'),
    listByProject: notImplemented('task.listByProject'),
    search: notImplemented('task.search'),
    getReadyTasks: notImplemented('task.getReadyTasks'),
    getChildren: notImplemented('task.getChildren'),
    getParent: notImplemented('task.getParent'),
    updateState: notImplemented('task.updateState'),
    updatePriority: notImplemented('task.updatePriority'),
    addBlocker: notImplemented('task.addBlocker'),
    removeBlocker: notImplemented('task.removeBlocker'),
    getBlockers: notImplemented('task.getBlockers'),
    getBlockedBy: notImplemented('task.getBlockedBy'),
    addDiscoveredFrom: notImplemented('task.addDiscoveredFrom'),
    removeDiscoveredFrom: notImplemented('task.removeDiscoveredFrom'),
    getDiscoveredFrom: notImplemented('task.getDiscoveredFrom'),
    getExposed: notImplemented('task.getExposed'),
    onCreated: stubEventSubscription,
    onUpdated: stubEventSubscription,
    onDeleted: stubEventSubscription,
    onMoved: stubEventSubscription,
    onPermanentDeleted: stubEventSubscription,
    onStateChanged: stubEventSubscription,
    onPriorityChanged: stubEventSubscription,
    onBlockerAdded: stubEventSubscription,
    onBlockerRemoved: stubEventSubscription,
    onDiscoveredFromAdded: stubEventSubscription,
    onDiscoveredFromRemoved: stubEventSubscription,
    togglePin: notImplemented('task.togglePin'),
    onPinned: stubEventSubscription,
    setBoardPosition: notImplemented('task.setBoardPosition'),
    removeBoardPosition: notImplemented('task.removeBoardPosition'),
    getBoardPositions: notImplemented('task.getBoardPositions'),
  },

  project: {
    create: notImplemented('project.create'),
    get: notImplemented('project.get'),
    getBySlug: notImplemented('project.getBySlug'),
    update: notImplemented('project.update'),
    delete: notImplemented('project.delete'),
    restore: notImplemented('project.restore'),
    purge: notImplemented('project.purge'),
    list: notImplemented('project.list'),
    listBySd: notImplemented('project.listBySd'),
    reorder: notImplemented('project.reorder'),
    getStates: notImplemented('project.getStates'),
    addState: notImplemented('project.addState'),
    updateState: notImplemented('project.updateState'),
    removeState: notImplemented('project.removeState'),
    reorderStates: notImplemented('project.reorderStates'),
    getTypes: notImplemented('project.getTypes'),
    addType: notImplemented('project.addType'),
    updateType: notImplemented('project.updateType'),
    removeType: notImplemented('project.removeType'),
    reorderTypes: notImplemented('project.reorderTypes'),
    onCreated: stubEventSubscription,
    onUpdated: stubEventSubscription,
    onDeleted: stubEventSubscription,
    onRestored: stubEventSubscription,
    onPurged: stubEventSubscription,
    onReordered: stubEventSubscription,
    onStateAdded: stubEventSubscription,
    onStateUpdated: stubEventSubscription,
    onStateRemoved: stubEventSubscription,
    onStatesReordered: stubEventSubscription,
    onTypeAdded: stubEventSubscription,
    onTypeUpdated: stubEventSubscription,
    onTypeRemoved: stubEventSubscription,
    onTypesReordered: stubEventSubscription,
    // Board stubs
    getBoards: notImplemented('project.getBoards'),
    getBoard: notImplemented('project.getBoard'),
    addBoard: notImplemented('project.addBoard'),
    updateBoard: notImplemented('project.updateBoard'),
    deleteBoard: notImplemented('project.deleteBoard'),
    // Field visibility stubs
    getFieldVisibility: notImplemented('project.getFieldVisibility'),
    setFieldVisibility: notImplemented('project.setFieldVisibility'),
    openWindow: notImplemented('project.openWindow'),
    openWindowWithTask: notImplemented('project.openWindowWithTask'),
    closeWindow: notImplemented('project.closeWindow'),
    getViewMode: notImplemented('project.getViewMode'),
    setViewMode: notImplemented('project.setViewMode'),
    onBoardAdded: stubEventSubscription,
    onBoardUpdated: stubEventSubscription,
    onBoardDeleted: stubEventSubscription,
    onFieldVisibilityChanged: stubEventSubscription,
    onWindowOpened: stubEventSubscription,
    onWindowClosed: stubEventSubscription,
    onViewModeChanged: stubEventSubscription,
    onSelectTask: stubEventSubscription,
  },

  cliAuth: {
    onAuthRequest: stubEventSubscription,
    approveAuthRequest: () => {
      throw new Error('[Browser] cliAuth.approveAuthRequest not available in browser');
    },
    denyAuthRequest: () => {
      throw new Error('[Browser] cliAuth.denyAuthRequest not available in browser');
    },
    listAuthorizations: notImplemented('cliAuth.listAuthorizations'),
    revokeAuthorization: notImplemented('cliAuth.revokeAuthorization'),
  },

  update: {
    checkForUpdates: notImplemented('update.checkForUpdates'),
    installUpdate: notImplemented('update.installUpdate'),
    onChecking: stubEventSubscription,
    onUpdateAvailable: stubEventSubscription,
    onUpdateNotAvailable: stubEventSubscription,
    onDownloadProgress: stubEventSubscription,
    onUpdateDownloaded: stubEventSubscription,
    onUpdateError: stubEventSubscription,
  },

  smartFolder: {
    list: notImplemented('smartFolder.list'),
    get: notImplemented('smartFolder.get'),
    create: notImplemented('smartFolder.create'),
    update: notImplemented('smartFolder.update'),
    delete: notImplemented('smartFolder.delete'),
    query: notImplemented('smartFolder.query'),
    count: notImplemented('smartFolder.count'),
    updatePosition: notImplemented('smartFolder.updatePosition'),
    duplicate: notImplemented('smartFolder.duplicate'),
    reorder: notImplemented('smartFolder.reorder'),
    onUpdated: stubEventSubscription,
    onReordered: stubEventSubscription,
  },
};

/**
 * Initialize the browser stub on window.electronAPI if running in browser context.
 * Call this early in the app bootstrap before any components try to use the API.
 */
export function initBrowserApiStub(): void {
  if (typeof window !== 'undefined' && typeof window.electronAPI === 'undefined') {
    console.log('[Browser] Installing electronAPI stub');
    window.electronAPI = browserApiStub;
  }
}
