/**
 * Application Menu Module
 *
 * Handles creation and management of the application menu.
 * Extracted from main/index.ts to improve modularity.
 */

import { app, BrowserWindow, dialog, Menu, shell, clipboard } from 'electron';
import { is } from '@electron-toolkit/utils';
import { AppStateKey, type Database, type FeatureFlagConfig } from '@notecove/shared';
import type { IPCHandlers } from './ipc';
import type { WebServerManager } from './web-server/manager';
import type { WindowStateManager } from './window-state-manager';
import type { ProjectWindowManager } from './project-window-manager';
import type { AutoUpdateService } from './auto-update-service';
import { showProfilePicker } from './profile-picker';
import { launchProfileAlongside, isProfileLocked } from './profile-launcher';
import { getLegalUrls } from './legal-config';
import { safeBroadcast } from './safe-broadcast';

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
  /** Web server manager */
  webServerManager: WebServerManager | null;
  /** Window state manager */
  windowStateManager: WindowStateManager | null;
  /** Project window manager */
  projectWindowManager: ProjectWindowManager | null;
  /** Currently selected profile ID */
  selectedProfileId: string | null;
  /** Feature flags configuration (loaded at startup) */
  featureFlags?: FeatureFlagConfig;
  /** Auto-update service (null in dev mode) */
  autoUpdateService?: AutoUpdateService | null;
  /** Function to create new windows */
  createWindow: (options?: {
    noteId?: string;
    minimal?: boolean;
    syncStatus?: boolean;
    noteInfo?: boolean;
    storageInspector?: boolean;
    sdPicker?: boolean;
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
  }) => BrowserWindow;
  /** Called after theme preset is saved and broadcast, so main process can update cached window background color */
  onThemeChanged?: (presetId: string) => void;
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
    webServerManager,
    windowStateManager,
    selectedProfileId,
    createWindow,
    featureFlags,
    autoUpdateService,
    onThemeChanged,
  } = deps;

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
                enabled: !!autoUpdateService,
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
            // TODO: Create new note
            if (mainWindow) {
              mainWindow.webContents.send('menu:new-note');
            }
          },
        },
        {
          label: 'New Folder',
          click: () => {
            // TODO: Create new folder
            if (mainWindow) {
              mainWindow.webContents.send('menu:new-folder');
            }
          },
        },
        {
          label: 'New Window',
          accelerator: isMac ? 'Cmd+Shift+W' : 'Ctrl+Shift+W',
          click: () => {
            createWindow();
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
          accelerator: 'CmdOrCtrl+Shift+I',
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
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
      ],
    },
    {
      label: 'Tools',
      submenu: [
        {
          label: 'Advanced',
          submenu: [
            {
              label: 'Item Info',
              // No accelerator - conflicts with Import Markdown (Cmd+Shift+I)
              click: () => {
                // Send to focused window, not mainWindow, so the correct note/task context is used
                const focusedWindow = BrowserWindow.getFocusedWindow();
                if (focusedWindow) {
                  focusedWindow.webContents.send('menu:itemInfo');
                } else if (mainWindow) {
                  // Fallback to mainWindow if no focused window
                  mainWindow.webContents.send('menu:itemInfo');
                }
              },
            },
            {
              label: 'View Item JSON',
              click: () => {
                const focusedWindow = BrowserWindow.getFocusedWindow();
                if (focusedWindow) {
                  focusedWindow.webContents.send('menu:viewItemJSON');
                } else if (mainWindow) {
                  mainWindow.webContents.send('menu:viewItemJSON');
                }
              },
            },
            { type: 'separator' as const },
            {
              label: 'Create Snapshot',
              click: () => {
                const focusedWindow = BrowserWindow.getFocusedWindow();
                if (focusedWindow) {
                  focusedWindow.webContents.send('menu:createSnapshot');
                } else if (mainWindow) {
                  mainWindow.webContents.send('menu:createSnapshot');
                }
              },
            },
            {
              id: 'view-history',
              label: 'View History',
              accelerator: 'CmdOrCtrl+Alt+H',
              click: () => {
                const focusedWindow = BrowserWindow.getFocusedWindow();
                if (focusedWindow) {
                  focusedWindow.webContents.send('menu:viewHistory');
                } else if (mainWindow) {
                  mainWindow.webContents.send('menu:viewHistory');
                }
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
            // Web Server - only shown when webServer feature flag is enabled
            ...(featureFlags?.webServer
              ? [
                  { type: 'separator' as const },
                  {
                    label: 'Web Server',
                    submenu: [
                      {
                        id: 'web-server-toggle',
                        label: webServerManager?.isRunning() ? 'Stop Server' : 'Start Server',
                        click: () => {
                          void (async () => {
                            if (!webServerManager) return;
                            if (webServerManager.isRunning()) {
                              await webServerManager.stop();
                              console.log('[Menu] Web server stopped');
                            } else {
                              const status = await webServerManager.start();
                              console.log(`[Menu] Web server started at ${status.url}`);
                              // Copy connection info to clipboard
                              if (mainWindow && status.url && status.token) {
                                const connectionUrl = `${status.url}?token=${status.token}`;
                                clipboard.writeText(connectionUrl);
                                mainWindow.webContents.send('notification:show', {
                                  title: 'Web Server Started',
                                  body: `URL copied to clipboard: ${status.url}`,
                                });
                              }
                            }
                            // Refresh menu to update label
                            createMenu(deps);
                          })();
                        },
                      },
                      { type: 'separator' as const },
                      {
                        label: 'Show Connection Info',
                        enabled: webServerManager?.isRunning() ?? false,
                        click: () => {
                          if (mainWindow && webServerManager?.isRunning()) {
                            const status = webServerManager.getStatus();
                            mainWindow.webContents.send('menu:webServerInfo', status);
                          }
                        },
                      },
                      {
                        label: 'Copy Connection URL',
                        enabled: webServerManager?.isRunning() ?? false,
                        click: () => {
                          if (webServerManager?.isRunning()) {
                            const status = webServerManager.getStatus();
                            const connectionUrl = `${status.url}?token=${status.token}`;
                            clipboard.writeText(connectionUrl);
                            if (mainWindow) {
                              mainWindow.webContents.send('notification:show', {
                                title: 'Connection URL Copied',
                                body: 'URL with token copied to clipboard',
                              });
                            }
                          }
                        },
                      },
                      { type: 'separator' as const },
                      {
                        label: 'Regenerate Token',
                        enabled: webServerManager !== null,
                        click: () => {
                          void (async () => {
                            if (webServerManager) {
                              await webServerManager.regenerateToken();
                              if (mainWindow) {
                                mainWindow.webContents.send('notification:show', {
                                  title: 'Token Regenerated',
                                  body: 'A new access token has been generated. All connected clients will need to reconnect.',
                                });
                              }
                            }
                          })();
                        },
                      },
                    ],
                  },
                ]
              : []),
            { type: 'separator' as const },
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
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        ...(isMac
          ? [
              { type: 'separator' as const },
              { role: 'front' as const },
              { type: 'separator' as const },
              { role: 'window' as const },
            ]
          : [{ role: 'close' as const }]),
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
          label: 'Documentation',
          click: () => {
            void shell.openExternal('https://notecove.io/docs/guide/getting-started/');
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
