/**
 * Application Menu Module
 *
 * Handles creation and management of the application menu.
 * Extracted from main/index.ts to improve modularity.
 */

import { app, BrowserWindow, dialog, Menu, shell } from 'electron';
import { is } from '@electron-toolkit/utils';
import { AppStateKey, MENU_CHANNELS, type Database } from '@notecove/shared';
import type { IPCHandlers } from './ipc';
import type { WindowStateManager } from './window-state-manager';
import type { ProjectWindowManager } from './project-window-manager';
import type { AutoUpdateService } from './auto-update-service';
import { showProfilePicker } from './profile-picker';
import { launchProfileAlongside, isProfileLocked } from './profile-launcher';
import { getLegalUrls } from './legal-config';
import { safeBroadcast } from './safe-broadcast';
import { switchToTabPosition } from './tabs/tab-switcher';
import { listWindows, raiseWindow, getSwitcherTarget } from './window-list';
import { addTabbedWindowWhenShown } from './tab-grouping';

/**
 * Dependencies required by the menu system
 */
export interface MenuDependencies {
  /** Main application window (can be null before creation) */
  mainWindow: BrowserWindow | null;
  /** Sync status window reference (can be null) */
  syncStatusWindow: BrowserWindow | null;
  /** All open windows */
  allWindows: BrowserWindow[];
  /** IPC handlers for menu actions */
  ipcHandlers: IPCHandlers | null;
  /** Database instance */
  database: Database | null;
  /** Window state manager */
  windowStateManager: WindowStateManager | null;
  /** Project window manager */
  projectWindowManager: ProjectWindowManager | null;
  /** Currently selected profile ID */
  selectedProfileId: string | null;
  /** Auto-update service (null in dev mode) */
  autoUpdateService?: AutoUpdateService | null;
  /** Current value of the "Always Show Tab Bar" setting (gh#91), read at startup/kept current by the caller since createMenu() builds its checkbox synchronously */
  alwaysShowTabBar?: boolean;
  /** Called after Always Show Tab Bar is toggled and persisted, so main process can update its cache and re-sweep open windows */
  onAlwaysShowTabBarChanged?: (value: boolean) => void;
  /** Function to create new windows */
  createWindow: (options?: {
    noteId?: string;
    minimal?: boolean;
    syncStatus?: boolean;
    nearbySync?: boolean;
    noteInfo?: boolean;
    storageInspector?: boolean;
    sdPicker?: boolean;
    attachmentsBrowser?: boolean;
    about?: boolean;
    printPreview?: boolean;
    targetNoteId?: string;
    noteTitle?: string;
    parentWindow?: BrowserWindow;
    sdId?: string;
    sdPath?: string;
    sdName?: string;
    bounds?: { x: number; y: number; width: number; height: number };
    isMaximized?: boolean;
    isFullScreen?: boolean;
    standalone?: boolean;
  }) => BrowserWindow;
  /** Called after theme preset is saved and broadcast, so main process can update cached window background color */
  onThemeChanged?: (presetId: string) => void;
  /** Writes sync diagnostic manifests for all SDs, returns written file paths */
  writeSyncManifests?: () => Promise<string[]>;
}

/**
 * Trigger a manual update check and show the result in a native dialog.
 */
async function checkForUpdatesWithDialog(service: AutoUpdateService): Promise<void> {
  // If an update is already downloaded, skip the check and offer to install
  if (service.state === 'downloaded') {
    const { response } = await dialog.showMessageBox({
      type: 'info',
      title: 'Update Ready',
      message: 'An update has already been downloaded.',
      detail: 'Restart NoteCove to apply the update.',
      buttons: ['Update and Restart', 'Later'],
      defaultId: 0,
      cancelId: 1,
    });
    if (response === 0) {
      service.quitAndInstall();
    }
    return;
  }

  const result = await new Promise<
    | { type: 'not-available' }
    | { type: 'available'; version: string }
    | { type: 'error'; message: string }
  >((resolve) => {
    const cleanup = (): void => {
      service.off('update-not-available', onNotAvailable);
      service.off('update-available', onAvailable);
      service.off('update-downloaded', onDownloaded);
      service.off('update-error', onError);
    };
    const onNotAvailable = (): void => {
      cleanup();
      resolve({ type: 'not-available' });
    };
    const onAvailable = (info: { version: string }): void => {
      cleanup();
      resolve({ type: 'available', version: info.version });
    };
    const onDownloaded = (info: { version: string }): void => {
      cleanup();
      resolve({ type: 'available', version: info.version });
    };
    const onError = (message: string): void => {
      cleanup();
      resolve({ type: 'error', message });
    };

    service.on('update-not-available', onNotAvailable);
    service.on('update-available', onAvailable);
    service.on('update-downloaded', onDownloaded);
    service.on('update-error', onError);

    void service.checkForUpdates(true);
  });

  if (result.type === 'not-available') {
    await dialog.showMessageBox({
      type: 'info',
      title: 'No Updates Available',
      message: "You're on the latest version.",
      detail: `NoteCove ${app.getVersion()} is the latest release.`,
      buttons: ['OK'],
    });
  } else if (result.type === 'available') {
    const { response } = await dialog.showMessageBox({
      type: 'info',
      title: 'Update Available',
      message: `A new version (${result.version}) is available.`,
      detail: `You are currently running v${app.getVersion()}.`,
      buttons: ['Update and Restart', 'Later'],
      defaultId: 0,
      cancelId: 1,
    });
    if (response === 0) {
      service.quitAndInstall();
    }
  } else {
    await dialog.showMessageBox({
      type: 'error',
      title: 'Update Check Failed',
      message: 'Could not check for updates.',
      detail: result.message,
      buttons: ['OK'],
    });
  }
}

/**
 * Update the "View History" menu item label based on the currently selected
 * item type in the renderer. Called via IPC when the renderer's selection changes.
 *
 *   'note'    → "View Note History"
 *   'task'    → "View Task History"
 *   'channel' → "View Channel History"
 *   null      → "View History" (nothing selected)
 */
export function updateViewHistoryMenuLabel(type: 'note' | 'task' | 'channel' | null): void {
  const menu = Menu.getApplicationMenu();
  const item = menu?.getMenuItemById('view-history');
  if (item) {
    item.label =
      type === 'task'
        ? 'View Task History'
        : type === 'note'
          ? 'View Note History'
          : type === 'channel'
            ? 'View Channel History'
            : 'View History';
  }
}

/**
 * Create and set the application menu
 */
export function createMenu(deps: MenuDependencies): void {
  const isMac = process.platform === 'darwin';
  const {
    mainWindow,
    syncStatusWindow,
    allWindows,
    ipcHandlers,
    database,
    windowStateManager,
    selectedProfileId,
    createWindow,
    autoUpdateService,
    onThemeChanged,
    alwaysShowTabBar,
    onAlwaysShowTabBarChanged,
  } = deps;

  // Window menu entries: one checkbox item per open window, the focused one checked
  const windowListItems = (): Electron.MenuItemConstructorOptions[] => {
    const entries = listWindows(allWindows, BrowserWindow.getFocusedWindow()?.id);
    if (entries.length === 0) return [];
    return [
      { type: 'separator' },
      ...entries.map((entry): Electron.MenuItemConstructorOptions => ({
        label: entry.title,
        type: 'checkbox',
        checked: entry.focused,
        click: () => {
          const win = allWindows.find((w) => !w.isDestroyed() && w.id === entry.id);
          if (win) raiseWindow(win);
        },
      })),
    ];
  };

  const template: Electron.MenuItemConstructorOptions[] = [
    // macOS application menu
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              {
                label: 'About NoteCove',
                click: () => {
                  createWindow({ about: true });
                },
              },
              { type: 'separator' as const },
              {
                label: 'Settings...',
                accelerator: 'Cmd+,',
                click: () => {
                  if (ipcHandlers) {
                    ipcHandlers.openSettings();
                  }
                },
              },
              {
                label: 'Check for Updates...',
                visible: !!autoUpdateService,
                click: () => {
                  if (autoUpdateService) {
                    void checkForUpdatesWithDialog(autoUpdateService);
                  }
                },
              },
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'New Note',
          accelerator: 'CmdOrCtrl+N',
          click: () => {
            const focusedWindow = BrowserWindow.getFocusedWindow();
            if (focusedWindow) {
              focusedWindow.webContents.send('menu:new-note');
            } else if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('menu:new-note');
            }
          },
        },
        {
          label: 'New Folder',
          click: () => {
            const focusedWindow = BrowserWindow.getFocusedWindow();
            if (focusedWindow) {
              focusedWindow.webContents.send('menu:new-folder');
            } else if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('menu:new-folder');
            }
          },
        },
        {
          label: 'New Window',
          accelerator: isMac ? 'Cmd+Shift+W' : 'Ctrl+Shift+W',
          click: () => {
            createWindow({ standalone: true });
          },
        },
        { type: 'separator' },
        {
          label: 'Export Selected Notes to Markdown...',
          accelerator: 'CmdOrCtrl+Shift+E',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.send('menu:export-selected-notes');
            }
          },
        },
        {
          label: 'Export All Notes to Markdown...',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.send('menu:export-all-notes');
            }
          },
        },
        { type: 'separator' },
        {
          label: 'Export Current Note to DOCX...',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.send('menu:export-note-docx');
            }
          },
        },
        {
          label: 'Export Selected Notes to DOCX...',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.send('menu:export-selected-notes-docx');
            }
          },
        },
        { type: 'separator' },
        {
          label: 'Import Markdown...',
          accelerator: process.platform === 'darwin' ? 'Cmd+Shift+I' : 'Ctrl+Shift+M',
          click: () => {
            const focusedWindow = BrowserWindow.getFocusedWindow();
            if (focusedWindow) {
              focusedWindow.webContents.send('menu:import-markdown');
            } else if (mainWindow) {
              mainWindow.webContents.send('menu:import-markdown');
            }
          },
        },
        { type: 'separator' },
        {
          label: 'Print...',
          accelerator: 'CmdOrCtrl+P',
          click: () => {
            const focusedWindow = BrowserWindow.getFocusedWindow();
            if (focusedWindow) {
              focusedWindow.webContents.send('menu:print');
            } else if (mainWindow) {
              mainWindow.webContents.send('menu:print');
            }
          },
        },
        { type: 'separator' },
        {
          label: 'Switch Profile...',
          click: () => {
            // Show profile picker and either spawn alongside or restart with new profile
            void (async () => {
              const appDataDir = app.getPath('userData');
              const isDevBuild = !app.isPackaged;

              const result = await showProfilePicker({
                isDevBuild,
                appDataDir,
                forceShow: true,
                allowOpenAlongside: true,
              });

              if (result.profileId && result.profileId !== selectedProfileId) {
                console.log(`[Profile] Switching to profile: ${result.profileId}`);

                if (result.openInNewWindow) {
                  // User chose to open the selected profile alongside the current instance.
                  // Check that the target profile isn't already running.
                  const locked = await isProfileLocked(appDataDir, result.profileId);
                  if (locked) {
                    dialog.showErrorBox(
                      'Profile Already Open',
                      `The selected profile is already open in another window.`
                    );
                    return;
                  }
                  launchProfileAlongside(result.profileId);
                } else {
                  // User chose to replace the current instance.
                  // Use app.quit() (not app.exit()) so the will-quit lifecycle handler
                  // runs and properly releases the profile lock and closes the database
                  // before the new instance starts.
                  // Clear ELECTRON_RENDERER_URL so the relaunched process loads the renderer
                  // from disk (dist-electron/renderer/) rather than from the Vite dev server.
                  // In electron-vite dev mode, the dev server exits when the current process
                  // exits, so the relaunched process must not try to connect to it.
                  process.env['ELECTRON_RENDERER_URL'] = '';
                  app.relaunch({
                    args: process.argv.slice(1).concat([`--profile-id=${result.profileId}`]),
                  });
                  app.quit();
                }
              }
            })();
          },
        },
        { type: 'separator' },
        // Settings on Windows/Linux only (on macOS it's in App menu)
        ...(!isMac
          ? [
              {
                label: 'Settings...',
                accelerator: 'Ctrl+,',
                click: () => {
                  if (ipcHandlers) {
                    ipcHandlers.openSettings();
                  }
                },
              },
              { type: 'separator' as const },
            ]
          : []),
        {
          label: 'Close Window',
          accelerator: 'CmdOrCtrl+W',
          role: 'close' as const,
        },
        ...(!isMac ? [{ type: 'separator' as const }, { role: 'quit' as const }] : []),
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
        { type: 'separator' },
        {
          label: 'Quick Open',
          accelerator: 'CmdOrCtrl+O',
          click: () => {
            const focusedWindow = BrowserWindow.getFocusedWindow();
            if (focusedWindow) {
              focusedWindow.webContents.send('menu:quick-open');
            } else if (mainWindow) {
              mainWindow.webContents.send('menu:quick-open');
            }
          },
        },
        {
          label: 'Find Note',
          accelerator: 'CmdOrCtrl+Shift+F',
          click: () => {
            const focusedWindow = BrowserWindow.getFocusedWindow();
            if (focusedWindow) {
              focusedWindow.webContents.send('menu:find');
            } else if (mainWindow) {
              mainWindow.webContents.send('menu:find');
            }
          },
        },
        {
          label: 'Find in Editor',
          accelerator: 'CmdOrCtrl+F',
          click: () => {
            const focusedWindow = BrowserWindow.getFocusedWindow();
            if (focusedWindow) {
              focusedWindow.webContents.send('menu:find-in-note');
            } else if (mainWindow) {
              mainWindow.webContents.send('menu:find-in-note');
            }
          },
        },
        {
          label: 'Advanced Search',
          accelerator: 'CmdOrCtrl+Alt+F',
          click: () => {
            const focusedWindow = BrowserWindow.getFocusedWindow();
            if (focusedWindow) {
              focusedWindow.webContents.send('menu:advanced-search');
            } else if (mainWindow) {
              mainWindow.webContents.send('menu:advanced-search');
            }
          },
        },
      ],
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Toggle Dark Mode',
          accelerator: 'CmdOrCtrl+Shift+D',
          click: () => {
            void (async () => {
              if (!database) return;

              // Read current theme preset from database
              const currentPreset = await database.getState(AppStateKey.ThemePreset);
              // Toggle: if already light, switch to vs-code-dark; otherwise switch to light
              const newPreset = currentPreset === 'light' ? 'vs-code-dark' : 'light';

              // Save new preset to database
              await database.setState(AppStateKey.ThemePreset, newPreset);

              // Broadcast to ALL windows including hidden pool windows
              safeBroadcast('theme:changed', newPreset);

              // Notify main process so it can update cachedWindowBackgroundColor and pool windows
              onThemeChanged?.(newPreset);
            })();
          },
        },
        {
          // gh#91: keeps the native tab bar visible on lone-tab windows.
          // Native AppKit limitation (see refreshAllTabBarVisibility) — this
          // only has any effect on a window that has, at some point, actually
          // joined a real tab group; it cannot conjure one onto a brand-new
          // standalone window that has never been grouped.
          label: 'Always Show Tab Bar',
          type: 'checkbox',
          checked: alwaysShowTabBar ?? false,
          click: (menuItem) => {
            // Electron flips a checkbox item's own `checked` before invoking
            // click, so this reads the post-toggle value off menuItem rather
            // than re-deriving it from `alwaysShowTabBar`, which may be stale
            // (createMenu() isn't re-run on every state change).
            const newValue = menuItem.checked;
            void (async () => {
              if (!database) return;
              await database.setState(AppStateKey.AlwaysShowTabBar, newValue ? 'true' : 'false');
              onAlwaysShowTabBarChanged?.(newValue);
            })();
          },
        },
        { type: 'separator' },
        {
          label: 'Toggle Left Sidebar',
          accelerator: 'CmdOrCtrl+Shift+1',
          click: () => {
            const focusedWindow = BrowserWindow.getFocusedWindow();
            if (focusedWindow) {
              focusedWindow.webContents.send('menu:toggle-folder-panel');
            } else if (mainWindow) {
              mainWindow.webContents.send('menu:toggle-folder-panel');
            }
          },
        },
        {
          label: 'Toggle Notes List',
          accelerator: 'CmdOrCtrl+Shift+0',
          click: () => {
            const focusedWindow = BrowserWindow.getFocusedWindow();
            if (focusedWindow) {
              focusedWindow.webContents.send('menu:toggle-notes-list-panel');
            } else if (mainWindow) {
              mainWindow.webContents.send('menu:toggle-notes-list-panel');
            }
          },
        },
        {
          label: 'Outline',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: () => {
            const focusedWindow = BrowserWindow.getFocusedWindow();
            if (focusedWindow) {
              focusedWindow.webContents.send('menu:toggle-outline');
            } else if (mainWindow) {
              mainWindow.webContents.send('menu:toggle-outline');
            }
          },
        },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { type: 'separator' },
        {
          label: 'Present',
          accelerator: 'CmdOrCtrl+Shift+P',
          click: () => {
            const focusedWindow = BrowserWindow.getFocusedWindow();
            if (focusedWindow) {
              focusedWindow.webContents.send('menu:present');
            } else if (mainWindow) {
              mainWindow.webContents.send('menu:present');
            }
          },
        },
        { type: 'separator' },
        { role: 'toggleDevTools' },
      ],
    },
    {
      label: 'Navigate',
      submenu: [
        {
          label: 'Go Back',
          accelerator: 'CmdOrCtrl+[',
          click: () => {
            safeBroadcast('menu:navigate-back');
          },
        },
        {
          label: 'Go Forward',
          accelerator: 'CmdOrCtrl+]',
          click: () => {
            safeBroadcast('menu:navigate-forward');
          },
        },
      ],
    },
    {
      // GH #72: the window-scoped items below (View History, View Backlinks,
      // Item Info, View Item JSON, Create Snapshot) are sent via safeBroadcast
      // to every open window rather than a single focused one, because
      // BrowserWindow.getFocusedWindow()/.isFocused() are unreliable for
      // single-note windows. Each renderer must self-filter on
      // document.hasFocus() via focusGuardedMenuHandler — see
      // packages/desktop/src/renderer/src/utils/menu-command-guard.ts.
      label: 'Tools',
      submenu: [
        {
          label: 'Sync Nearby',
          click: () => {
            createWindow({ nearbySync: true });
          },
        },
        {
          label: 'Attachments Browser',
          click: () => {
            createWindow({ attachmentsBrowser: true });
          },
        },
        { type: 'separator' as const },
        {
          id: 'view-history',
          label: 'View History',
          accelerator: 'CmdOrCtrl+Alt+H',
          click: () => {
            safeBroadcast(MENU_CHANNELS.viewHistory);
          },
        },
        {
          label: 'View Backlinks',
          accelerator: 'CmdOrCtrl+Shift+B',
          click: () => {
            safeBroadcast(MENU_CHANNELS.viewBacklinks);
          },
        },
        { type: 'separator' as const },
        {
          label: 'Advanced',
          submenu: [
            {
              label: 'Item Info',
              // No accelerator - conflicts with Import Markdown (Cmd+Shift+I)
              click: () => {
                safeBroadcast(MENU_CHANNELS.itemInfo);
              },
            },
            {
              label: 'View Item JSON',
              click: () => {
                safeBroadcast(MENU_CHANNELS.viewItemJSON);
              },
            },
            { type: 'separator' as const },
            {
              label: 'Create Snapshot',
              click: () => {
                safeBroadcast(MENU_CHANNELS.createSnapshot);
              },
            },
            { type: 'separator' as const },
            {
              label: 'Sync Status',
              click: () => {
                createWindow({ syncStatus: true });
              },
            },
            {
              label: 'Storage Inspector',
              click: () => {
                void (async () => {
                  if (!database) return;

                  // Get all SDs
                  const sds = await database.getAllStorageDirs();
                  if (sds.length === 0) return;

                  // If only one SD, open inspector directly
                  if (sds.length === 1 && sds[0]) {
                    const sd = sds[0];
                    createWindow({
                      storageInspector: true,
                      sdId: sd.id,
                      sdPath: sd.path,
                      sdName: sd.name,
                    });
                    return;
                  }

                  // Multiple SDs - open picker window
                  createWindow({
                    sdPicker: true,
                  });
                })();
              },
            },
            { type: 'separator' as const },
            {
              label: 'Reload Note from CRDT Logs',
              click: () => {
                const focusedWindow = BrowserWindow.getFocusedWindow();
                if (focusedWindow) {
                  focusedWindow.webContents.send('menu:reloadFromCRDTLogs');
                } else if (mainWindow) {
                  mainWindow.webContents.send('menu:reloadFromCRDTLogs');
                }
              },
            },
            ...(is.dev
              ? [
                  { type: 'separator' as const },
                  {
                    label: 'Show Window States (Debug)',
                    click: () => {
                      // Debug: Show current window state info
                      const windowInfo = allWindows.map((win, index) => {
                        const bounds = win.getBounds();
                        const isMaximized = win.isMaximized();
                        const isFullScreen = win.isFullScreen();
                        const url = win.webContents.getURL();
                        const urlParams = new URL(url).searchParams;
                        return {
                          index,
                          id: win.id,
                          isMain: win === mainWindow,
                          isSyncStatus: win === syncStatusWindow,
                          bounds,
                          isMaximized,
                          isFullScreen,
                          noteId: urlParams.get('noteId'),
                          minimal: urlParams.get('minimal') === 'true',
                          syncStatus: urlParams.get('syncStatus') === 'true',
                        };
                      });
                      console.log(
                        '[WindowState Debug] Current windows:',
                        JSON.stringify(windowInfo, null, 2)
                      );
                      // Also show in a dialog for easy viewing
                      // eslint-disable-next-line @typescript-eslint/no-require-imports
                      const { dialog } = require('electron') as typeof import('electron');
                      void dialog.showMessageBox({
                        type: 'info',
                        title: 'Window States (Debug)',
                        message: `${allWindows.length} window(s) open`,
                        detail: JSON.stringify(windowInfo, null, 2),
                      });
                    },
                  },
                ]
              : []),
            { type: 'separator' as const },
            {
              label: 'Reindex Notes',
              click: () => {
                if (mainWindow) {
                  mainWindow.webContents.send('menu:reindexNotes');
                }
              },
            },
            {
              label: 'Repair Folder Tree',
              click: () => {
                if (mainWindow) {
                  mainWindow.webContents.send('menu:repairFolderTree');
                }
              },
            },
            { type: 'separator' as const },
            {
              label: 'Export Diagnostic Logs...',
              accelerator: 'CmdOrCtrl+Alt+L',
              click: () => {
                void (async () => {
                  const { loopRecorder } = await import('./loop-recorder');
                  const { dialog, shell } = await import('electron');
                  const { writeFile } = await import('fs/promises');

                  const dump = loopRecorder.dump();
                  const filename = `notecove-diagnostics-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;

                  const result = await dialog.showSaveDialog({
                    title: 'Export Diagnostic Logs',
                    defaultPath: filename,
                    filters: [{ name: 'JSON', extensions: ['json'] }],
                  });

                  if (!result.canceled && result.filePath) {
                    await writeFile(result.filePath, JSON.stringify(dump, null, 2));
                    shell.showItemInFolder(result.filePath);
                  }
                })();
              },
            },
            {
              label: 'Semantic Index Status...',
              click: () => {
                const focusedWindow = BrowserWindow.getFocusedWindow();
                if (focusedWindow) {
                  focusedWindow.webContents.send('menu:semanticIndexStatus');
                } else if (mainWindow) {
                  mainWindow.webContents.send('menu:semanticIndexStatus');
                }
              },
            },
            {
              label: 'Feature Flags...',
              click: () => {
                const focusedWindow = BrowserWindow.getFocusedWindow();
                if (focusedWindow) {
                  focusedWindow.webContents.send('menu:featureFlags');
                } else if (mainWindow) {
                  mainWindow.webContents.send('menu:featureFlags');
                }
              },
            },
            {
              label: 'Activity Log...',
              click: () => {
                const focusedWindow = BrowserWindow.getFocusedWindow();
                if (focusedWindow) {
                  focusedWindow.webContents.send('menu:viewActivityLog');
                } else if (mainWindow) {
                  mainWindow.webContents.send('menu:viewActivityLog');
                }
              },
            },
          ],
        },
        { type: 'separator' as const },
        {
          label: 'CLI',
          submenu: [
            {
              label: 'Install CLI...',
              click: () => {
                const focusedWindow = BrowserWindow.getFocusedWindow();
                if (focusedWindow) {
                  focusedWindow.webContents.send('menu:cliInstall');
                } else if (mainWindow) {
                  mainWindow.webContents.send('menu:cliInstall');
                }
              },
            },
            {
              label: 'Uninstall CLI...',
              click: () => {
                const focusedWindow = BrowserWindow.getFocusedWindow();
                if (focusedWindow) {
                  focusedWindow.webContents.send('menu:cliUninstall');
                } else if (mainWindow) {
                  mainWindow.webContents.send('menu:cliUninstall');
                }
              },
            },
            { type: 'separator' as const },
            {
              label: 'Reinstall CLI...',
              click: () => {
                const focusedWindow = BrowserWindow.getFocusedWindow();
                if (focusedWindow) {
                  focusedWindow.webContents.send('menu:cliReinstall');
                } else if (mainWindow) {
                  mainWindow.webContents.send('menu:cliReinstall');
                }
              },
            },
            { type: 'separator' as const },
            {
              label: 'CLI Status...',
              click: () => {
                const focusedWindow = BrowserWindow.getFocusedWindow();
                if (focusedWindow) {
                  focusedWindow.webContents.send('menu:cliStatus');
                } else if (mainWindow) {
                  mainWindow.webContents.send('menu:cliStatus');
                }
              },
            },
          ],
        },
        { type: 'separator' as const },
        {
          label: 'Headless',
          submenu: [
            {
              label: 'Install CLI on Remote Host...',
              click: () => {
                const focusedWindow = BrowserWindow.getFocusedWindow();
                if (focusedWindow) {
                  focusedWindow.webContents.send('menu:installCliOnRemoteHost');
                } else if (mainWindow) {
                  mainWindow.webContents.send('menu:installCliOnRemoteHost');
                }
              },
            },
            {
              label: 'Install Headless on Remote Host...',
              click: () => {
                const focusedWindow = BrowserWindow.getFocusedWindow();
                if (focusedWindow) {
                  focusedWindow.webContents.send('menu:installHeadlessOnRemoteHost');
                } else if (mainWindow) {
                  mainWindow.webContents.send('menu:installHeadlessOnRemoteHost');
                }
              },
            },
            { type: 'separator' as const },
            {
              label: 'Manage Remote Installs...',
              click: () => {
                const focusedWindow = BrowserWindow.getFocusedWindow();
                if (focusedWindow) {
                  focusedWindow.webContents.send('menu:manageRemoteInstalls');
                } else if (mainWindow) {
                  mainWindow.webContents.send('menu:manageRemoteInstalls');
                }
              },
            },
          ],
        },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        ...(isMac
          ? [{ type: 'separator' as const }, { role: 'front' as const }]
          : [{ role: 'close' as const }]),
        { type: 'separator' as const },
        {
          label: 'Switch Window...',
          accelerator: 'CmdOrCtrl+Shift+K',
          click: () => {
            const target = getSwitcherTarget(allWindows, BrowserWindow.getFocusedWindow());
            if (target) {
              target.webContents.send('menu:window-switcher');
            }
          },
        },
        // One item per open window (replaces the native macOS `window` role list, which
        // only shows raw titles and no window kinds). Rebuilt via createMenuRefresher.
        ...windowListItems(),
        ...(isMac
          ? [
              { type: 'separator' as const },
              {
                label: 'New Tab',
                accelerator: 'CmdOrCtrl+T',
                click: async () => {
                  // Electron never awaits/handles a rejection from a MenuItem's
                  // async click handler, so a thrown error here would otherwise
                  // vanish silently.
                  try {
                    const focusedWindow = BrowserWindow.getFocusedWindow();
                    if (focusedWindow) {
                      const newWin = createWindow({ standalone: false });
                      await addTabbedWindowWhenShown(focusedWindow, newWin);
                    } else {
                      createWindow({ standalone: false });
                    }
                  } catch (err) {
                    console.error('[Menu] Failed to open new tab:', err);
                  }
                },
              },
              { type: 'separator' as const },
              // Cmd+1..Cmd+8 jump to that tab position; Cmd+9 jumps to the last
              // tab (Safari/Chrome convention). Native macOS tabs only.
              ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
                label: `Tab ${n}`,
                accelerator: `Command+${n}`,
                click: () => switchToTabPosition(n),
              })),
              {
                label: 'Last Tab',
                accelerator: 'Command+9',
                click: () => switchToTabPosition(9),
              },
            ]
          : []),
        { type: 'separator' as const },
        {
          label: 'Start Fresh...',
          click: () => {
            // Clear saved window states and restart the app
            void (async () => {
              if (windowStateManager) {
                await windowStateManager.clearState();
                console.log('[WindowState] Cleared saved states for fresh start');
              }
              // Relaunch the app with --fresh flag to skip any residual state.
              // Clear ELECTRON_RENDERER_URL so the relaunched process uses loadFile
              // (the Vite dev server exits when this process does).
              process.env['ELECTRON_RENDERER_URL'] = '';
              app.relaunch({ args: [...process.argv.slice(1), '--fresh'] });
              app.quit();
            })();
          },
        },
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'Show Tip',
          click: () => {
            const focusedWindow = BrowserWindow.getFocusedWindow();
            if (focusedWindow) {
              focusedWindow.webContents.send('didjaKnow:showTip');
            } else if (mainWindow) {
              mainWindow.webContents.send('didjaKnow:showTip');
            }
          },
        },
        { type: 'separator' as const },
        {
          label: 'Keyboard Shortcuts',
          accelerator: isMac ? 'Cmd+Shift+/' : 'Ctrl+Shift+/',
          click: () => {
            const focusedWindow = BrowserWindow.getFocusedWindow();
            if (focusedWindow) {
              focusedWindow.webContents.send('menu:keyboardShortcuts');
            } else if (mainWindow) {
              mainWindow.webContents.send('menu:keyboardShortcuts');
            }
          },
        },
        { type: 'separator' as const },
        {
          label: 'Documentation',
          click: () => {
            void shell.openExternal('https://notecove.io/docs/tutorials/getting-started/');
          },
        },
        {
          label: 'Report Issue',
          click: () => {
            void shell.openExternal('https://github.com/notecove/notecove/issues/new');
          },
        },
        { type: 'separator' as const },
        {
          label: 'Write Sync Diagnostic',
          click: () => {
            if (!deps.writeSyncManifests) return;
            void deps
              .writeSyncManifests()
              .then((paths) => {
                void dialog.showMessageBox({
                  type: 'info',
                  title: 'Sync Diagnostic Written',
                  message: `Wrote ${paths.length} manifest${paths.length !== 1 ? 's' : ''}`,
                  detail: paths.join('\n'),
                });
              })
              .catch((err: unknown) => {
                void dialog.showErrorBox(
                  'Sync Diagnostic Failed',
                  err instanceof Error ? err.message : String(err)
                );
              });
          },
        },
        { type: 'separator' as const },
        {
          label: 'Terms of Service',
          click: () => {
            const urls = getLegalUrls();
            void shell.openExternal(urls.termsOfService);
          },
        },
        {
          label: 'Privacy Policy',
          click: () => {
            const urls = getLegalUrls();
            void shell.openExternal(urls.privacyPolicy);
          },
        },
        ...(!isMac
          ? [
              { type: 'separator' as const },
              {
                label: 'About NoteCove',
                click: () => {
                  createWindow({ about: true });
                },
              },
            ]
          : []),
        // On Windows/Linux, add Check for Updates to Help menu (macOS has it in app menu)
        ...(!isMac && autoUpdateService
          ? [
              { type: 'separator' as const },
              {
                label: 'Check for Updates...',
                click: () => {
                  void checkForUpdatesWithDialog(autoUpdateService);
                },
              },
            ]
          : []),
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}
