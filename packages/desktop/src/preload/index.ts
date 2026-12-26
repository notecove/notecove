/**
 * Electron Preload Script
 *
 * This script runs in a sandboxed context with access to both Node.js APIs
 * and the renderer's DOM. It exposes safe IPC methods to the renderer.
 */

import { contextBridge, ipcRenderer, webUtils } from 'electron';

// Import all API modules
import { noteApi, historyApi, tagApi, linkApi } from './api/note-api';
import { folderApi } from './api/folder-api';
import { sdApi } from './api/sd-api';
import { syncApi, pollingApi } from './api/sync-api';
import { appStateApi, configApi, shellApi, clipboardApi, profileApi, appApi } from './api/app-api';
import { diagnosticsApi } from './api/diagnostics-api';
import { windowStateApi, windowApi, windowsApi, menuApi, shutdownApi } from './api/window-api';
import { imageApi, thumbnailApi } from './api/image-api';
import { attachmentApi } from './api/attachment-api';
import { attachmentBrowserApi } from './api/attachment-browser-api';
import { mediaApi } from './api/media-api';
import { commentApi, mentionApi, userApi } from './api/comment-api';
import { chatChannelApi, chatChannelHistoryApi } from './api/chat-channel-api';
import {
  toolsApi,
  exportApi,
  importApi,
  testingApi,
  inspectorApi,
  featureFlagsApi,
  internalApi,
} from './api/misc-api';
import { themeApi } from './api/theme-api';
import { oembedApi } from './api/oembed-api';
import { checkboxSettingsApi } from './api/checkbox-settings-api';
import { fontSettingsApi } from './api/font-settings-api';
import { pageWidthApi } from './api/page-width-api';
import { spellcheckSettingsApi } from './api/spellcheck-settings-api';
import { taskApi } from './api/task-api';
import { projectApi } from './api/project-api';
import { cliAuthApi } from './api/cli-auth-api';
import { cliIntegrationApi } from './api/cli-integration-api';
import { remoteCliInstallApi } from './api/remote-cli-install-api';
import { remoteHeadlessInstallApi } from './api/remote-headless-install-api';
import { remoteInstallManagementApi } from './api/remote-install-management-api';
import { smartFolderApi } from './api/smart-folder-api';
import { referenceApi } from './api/reference-api';
import { bibtexApi } from './api/bibtex-api';
import { updateApi } from './api/update-api';
import { pomodoroApi } from './api/pomodoro-api';
import { notificationRuleApi } from './api/notification-rule-api';
import { notificationMatchApi } from './api/notification-match-api';
import { activityLogApi } from './api/activity-log-api';
import { mpcApi } from './api/mpc-api';

// Expose IPC API to renderer
contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,
  isTestMode: process.env['E2E_SUPPRESS_STARTUP_TIPS'] === '1',

  // Note operations
  note: noteApi,

  // History operations
  history: historyApi,

  // Tag operations
  tag: tagApi,

  // Link operations
  link: linkApi,

  // Folder operations
  folder: folderApi,

  // Storage Directory operations
  sd: sdApi,

  // Sync operations
  sync: syncApi,

  // Polling group operations
  polling: pollingApi,

  // App state operations
  appState: appStateApi,

  // Shutdown progress operations
  shutdown: shutdownApi,

  // Config operations
  config: configApi,

  // Diagnostics operations
  diagnostics: diagnosticsApi,

  // Menu event listeners
  menu: menuApi,

  // Tools operations
  tools: toolsApi,

  // Export operations
  export: exportApi,

  // Import operations
  import: importApi,

  // Testing operations (only available if main process registered handler)
  testing: testingApi,

  // Profile operations (for debugging)
  profile: profileApi,

  // App info operations (for titlebar and About dialog)
  app: appApi,

  // Shell operations (for opening external URLs)
  shell: shellApi,

  // Clipboard operations (for testing and copy functionality)
  clipboard: clipboardApi,

  // Window state operations (for session restoration)
  windowState: windowStateApi,

  // Window operations
  window: windowApi,

  // Switchable window list (GH #41)
  windows: windowsApi,

  // Storage inspector operations
  inspector: inspectorApi,

  // Image operations
  image: imageApi,

  // Thumbnail operations
  thumbnail: thumbnailApi,

  // Attachment operations (PDF, video)
  attachment: attachmentApi,

  // Attachments Browser (cross-SD browse/search)
  attachmentBrowser: attachmentBrowserApi,

  // Media operations (new ordinal-based storage)
  media: mediaApi,

  // Comment operations
  comment: commentApi,

  // Mention operations
  mention: mentionApi,

  // Chat channel operations
  chatChannel: chatChannelApi,

  // Chat channel history operations
  chatChannelHistory: chatChannelHistoryApi,

  // User operations
  user: userApi,

  // Theme operations
  theme: themeApi,

  // Checkbox settings operations
  checkboxSettings: checkboxSettingsApi,

  // Font settings operations
  fontSettings: fontSettingsApi,
  pageWidth: pageWidthApi,

  // Spellcheck settings and suggestions
  spellcheckSettings: spellcheckSettingsApi,

  // Feature flags operations
  featureFlags: featureFlagsApi,

  // oEmbed link unfurling operations
  oembed: oembedApi,

  // Task operations
  task: taskApi,

  // Project operations
  project: projectApi,

  // CLI authentication operations
  cliAuth: cliAuthApi,

  // CLI shell integration operations
  cliIntegration: cliIntegrationApi,

  // Remote CLI install operations
  remoteCliInstall: remoteCliInstallApi,

  // Remote headless install operations
  remoteHeadlessInstall: remoteHeadlessInstallApi,

  // Remote install management operations (list/upgrade/remove)
  remoteInstallManagement: remoteInstallManagementApi,

  // Smart folder operations
  smartFolder: smartFolderApi,

  // Bibliographic reference operations
  reference: referenceApi,

  // Per-SD BibTeX settings
  bibtex: bibtexApi,

  // Auto-update operations
  update: updateApi,

  // Pomodoro timer operations
  pomodoro: pomodoroApi,
  notificationRule: notificationRuleApi,
  notificationMatch: notificationMatchApi,

  // Activity Log
  activityLog: activityLogApi,

  // Nearby Sync (MPC)
  mpc: mpcApi,

  // File system utilities
  // getPathForFile: returns the native FS path for a dropped File object (Electron 32+)
  getPathForFile: (file: File): string => webUtils.getPathForFile(file),

  // File size settings
  fileSizeSettings: {
    get: (): Promise<{ warnMB: number; maxMB: number }> =>
      ipcRenderer.invoke('settings:getFileSizes') as Promise<{ warnMB: number; maxMB: number }>,
    set: (settings: { warnMB?: number; maxMB?: number }): Promise<void> =>
      ipcRenderer.invoke('settings:setFileSizes', settings) as Promise<void>,
    // maxMB the running CLI server's body limit was sized for (fixed at startup),
    // or null if not running. Used to warn when a restart is needed.
    getCliServerMaxMB: (): Promise<number | null> =>
      ipcRenderer.invoke('settings:getCliServerMaxMB') as Promise<number | null>,
  },

  // Internal testing operations (only available in NODE_ENV=test)
  internal: internalApi,
});

// Set window.__NOTECOVE_PROFILE__ for DevTools inspection
void ipcRenderer.invoke('profile:getInfo').then(
  (info: unknown) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__NOTECOVE_PROFILE__ = info;
  },
  (err: unknown) => {
    console.warn('[preload] Failed to get profile info:', err);
  }
);

// Set window.__NOTECOVE_OEMBED_DEBUG__ for oEmbed debugging from console
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(window as any).__NOTECOVE_OEMBED_DEBUG__ = {
  // Test a URL
  async unfurl(url: string) {
    console.log('[oEmbed Debug] Unfurling:', url);
    const result = await oembedApi.unfurl(url);
    console.log('[oEmbed Debug] Result:', result);
    return result;
  },

  // Get cache stats
  async stats() {
    const stats = await oembedApi.getCacheStats();
    console.table(stats);
    return stats;
  },

  // List favicons
  async favicons() {
    const favicons = await oembedApi.debug.listFavicons();
    console.log('[oEmbed Debug] Favicons:', favicons.length);
    console.table(
      favicons.map((f) => ({
        domain: f.domain,
        size: f.dataUrl.length,
        fetched: new Date(f.fetchedAt).toLocaleString(),
      }))
    );
    return favicons;
  },

  // List thumbnails
  async thumbnails() {
    const thumbnails = await oembedApi.debug.listThumbnails();
    console.log('[oEmbed Debug] Thumbnails:', thumbnails.length);
    console.table(
      thumbnails.map((t) => ({
        url: t.url.substring(0, 60) + '...',
        sizeBytes: t.sizeBytes,
        fetched: new Date(t.fetchedAt).toLocaleString(),
      }))
    );
    return thumbnails;
  },

  // List fetch cache
  async fetchCache() {
    const cache = await oembedApi.debug.listFetchCache();
    console.log('[oEmbed Debug] Fetch cache entries:', cache.length);
    console.table(
      cache.map((c) => {
        let type = 'unknown';
        try {
          const parsed = JSON.parse(c.rawJson) as { type?: string };
          type = parsed.type ?? 'unknown';
        } catch {
          // Ignore parse errors
        }
        return {
          url: c.url.substring(0, 60) + '...',
          type,
          fetched: new Date(c.fetchedAt).toLocaleString(),
        };
      })
    );
    return cache;
  },

  // Clear all caches
  async clearAll() {
    console.log('[oEmbed Debug] Clearing all caches...');
    await oembedApi.clearCache();
    await oembedApi.debug.clearAllFavicons();
    await oembedApi.debug.clearAllThumbnails();
    console.log('[oEmbed Debug] All caches cleared');
  },

  // Help text
  help() {
    console.log(`
oEmbed Debug Helper - Available commands:

  __NOTECOVE_OEMBED_DEBUG__.unfurl(url)     - Test unfurling a URL
  __NOTECOVE_OEMBED_DEBUG__.stats()         - Show cache statistics
  __NOTECOVE_OEMBED_DEBUG__.favicons()      - List all cached favicons
  __NOTECOVE_OEMBED_DEBUG__.thumbnails()    - List all cached thumbnails
  __NOTECOVE_OEMBED_DEBUG__.fetchCache()    - List fetch cache entries
  __NOTECOVE_OEMBED_DEBUG__.clearAll()      - Clear all caches
`);
  },
};
