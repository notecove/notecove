/**
 * Tests for menu.ts click handlers
 *
 * Verifies that menu click handlers (especially New Note and New Folder)
 * do not crash when mainWindow has been destroyed.
 *
 * Root cause: createMenu() captures mainWindow in a closure. If the window
 * is destroyed without createMenu() being re-called, handlers still hold a
 * stale reference. Pressing Cmd+N then throws "Object has been destroyed".
 */

import type { MenuItemConstructorOptions } from 'electron';

// Capture the template passed to Menu.buildFromTemplate
let capturedTemplate: MenuItemConstructorOptions[] = [];
let mockFocusedWindow: { webContents: { send: jest.Mock }; isDestroyed: jest.Mock } | null = null;

jest.mock('electron', () => {
  const mockMenu = {
    buildFromTemplate: jest.fn((template: MenuItemConstructorOptions[]) => {
      capturedTemplate = template;
      return {};
    }),
    setApplicationMenu: jest.fn(),
    getApplicationMenu: jest.fn(() => null),
  };

  return {
    app: { name: 'NoteCove', getVersion: jest.fn(() => '1.0.0'), getPath: jest.fn() },
    BrowserWindow: {
      getFocusedWindow: jest.fn(() => mockFocusedWindow),
      getAllWindows: jest.fn(() => []),
    },
    Menu: mockMenu,
    shell: { openExternal: jest.fn() },
    dialog: { showMessageBox: jest.fn(), showSaveDialog: jest.fn() },
    is: { dev: false },
  };
});

// Mock modules that menu.ts imports
jest.mock('@electron-toolkit/utils', () => ({ is: { dev: false } }));
jest.mock('@notecove/shared', () => ({ AppStateKey: { ThemePreset: 'themePreset' } }));
jest.mock('../profile-picker', () => ({ showProfilePicker: jest.fn() }));
jest.mock('../profile-launcher', () => ({
  launchProfileAlongside: jest.fn(),
  isProfileLocked: jest.fn(),
}));
jest.mock('../legal-config', () => ({ getLegalUrls: jest.fn(() => ({})) }));
jest.mock('../safe-broadcast', () => ({ safeBroadcast: jest.fn() }));
jest.mock('../auto-update-service', () => ({}));
jest.mock('../tabs/tab-switcher', () => ({ switchToTabPosition: jest.fn() }));

import { Menu } from 'electron';
import { createMenu } from '../menu';
import type { MenuDependencies } from '../menu';
import { switchToTabPosition } from '../tabs/tab-switcher';

const mockSwitchToTabPosition = switchToTabPosition as jest.Mock;

// Helper: find a menu item by label, searching recursively
function findMenuItem(
  items: MenuItemConstructorOptions[],
  label: string
): MenuItemConstructorOptions | undefined {
  for (const item of items) {
    if (item.label === label) return item;
    if (item.submenu && Array.isArray(item.submenu)) {
      const found = findMenuItem(item.submenu as unknown as MenuItemConstructorOptions[], label);
      if (found) return found;
    }
  }
  return undefined;
}

// Helper: find a menu item by role, searching recursively
function findMenuItemByRole(
  items: MenuItemConstructorOptions[],
  role: MenuItemConstructorOptions['role']
): MenuItemConstructorOptions | undefined {
  for (const item of items) {
    if (item.role === role) return item;
    if (item.submenu && Array.isArray(item.submenu)) {
      const found = findMenuItemByRole(
        item.submenu as unknown as MenuItemConstructorOptions[],
        role
      );
      if (found) return found;
    }
  }
  return undefined;
}

function makeDestroyedWindow(): {
  webContents: { send: jest.Mock };
  isDestroyed: jest.Mock;
} {
  return {
    webContents: { send: jest.fn() },
    isDestroyed: jest.fn(() => true),
  };
}

function makeAliveWindow(): {
  webContents: { send: jest.Mock };
  isDestroyed: jest.Mock;
} {
  return {
    webContents: { send: jest.fn() },
    isDestroyed: jest.fn(() => false),
  };
}

function makeBaseDeps(overrides: Partial<MenuDependencies> = {}): MenuDependencies {
  return {
    mainWindow: null,
    syncStatusWindow: null,
    allWindows: [],
    ipcHandlers: null,
    database: null,
    windowStateManager: null,
    projectWindowManager: null,
    selectedProfileId: null,
    createWindow: jest.fn(),
    ...overrides,
  };
}

describe('menu click handlers — destroyed mainWindow', () => {
  beforeEach(() => {
    capturedTemplate = [];
    mockFocusedWindow = null;
    jest.clearAllMocks();
    (Menu.buildFromTemplate as jest.Mock).mockImplementation(
      (template: MenuItemConstructorOptions[]) => {
        capturedTemplate = template;
        return {};
      }
    );
  });

  describe('New Note (Cmd+N)', () => {
    it('does not throw when mainWindow is destroyed', () => {
      const destroyedWindow = makeDestroyedWindow();
      createMenu(makeBaseDeps({ mainWindow: destroyedWindow as never }));

      const item = findMenuItem(capturedTemplate, 'New Note');
      expect(item).toBeDefined();
      expect(() => (item!.click as () => void)()).not.toThrow();
    });

    it('does not send to a destroyed mainWindow', () => {
      const destroyedWindow = makeDestroyedWindow();
      createMenu(makeBaseDeps({ mainWindow: destroyedWindow as never }));

      const item = findMenuItem(capturedTemplate, 'New Note');
      (item!.click as () => void)();
      expect(destroyedWindow.webContents.send).not.toHaveBeenCalled();
    });

    it('sends to the focused window when one exists', () => {
      const focusedWindow = makeAliveWindow();
      mockFocusedWindow = focusedWindow;
      const destroyedWindow = makeDestroyedWindow();
      createMenu(makeBaseDeps({ mainWindow: destroyedWindow as never }));

      const item = findMenuItem(capturedTemplate, 'New Note');
      (item!.click as () => void)();
      expect(focusedWindow.webContents.send).toHaveBeenCalledWith('menu:new-note');
      expect(destroyedWindow.webContents.send).not.toHaveBeenCalled();
    });

    it('sends to mainWindow when no focused window and mainWindow is alive', () => {
      mockFocusedWindow = null;
      const aliveMain = makeAliveWindow();
      createMenu(makeBaseDeps({ mainWindow: aliveMain as never }));

      const item = findMenuItem(capturedTemplate, 'New Note');
      (item!.click as () => void)();
      expect(aliveMain.webContents.send).toHaveBeenCalledWith('menu:new-note');
    });
  });

  describe('New Folder', () => {
    it('does not throw when mainWindow is destroyed', () => {
      const destroyedWindow = makeDestroyedWindow();
      createMenu(makeBaseDeps({ mainWindow: destroyedWindow as never }));

      const item = findMenuItem(capturedTemplate, 'New Folder');
      expect(item).toBeDefined();
      expect(() => (item!.click as () => void)()).not.toThrow();
    });

    it('does not send to a destroyed mainWindow', () => {
      const destroyedWindow = makeDestroyedWindow();
      createMenu(makeBaseDeps({ mainWindow: destroyedWindow as never }));

      const item = findMenuItem(capturedTemplate, 'New Folder');
      (item!.click as () => void)();
      expect(destroyedWindow.webContents.send).not.toHaveBeenCalled();
    });

    it('sends to the focused window when one exists', () => {
      const focusedWindow = makeAliveWindow();
      mockFocusedWindow = focusedWindow;
      const destroyedWindow = makeDestroyedWindow();
      createMenu(makeBaseDeps({ mainWindow: destroyedWindow as never }));

      const item = findMenuItem(capturedTemplate, 'New Folder');
      (item!.click as () => void)();
      expect(focusedWindow.webContents.send).toHaveBeenCalledWith('menu:new-folder');
      expect(destroyedWindow.webContents.send).not.toHaveBeenCalled();
    });
  });
});

describe('View menu — reload shortcut roles', () => {
  beforeEach(() => {
    capturedTemplate = [];
    mockFocusedWindow = null;
    jest.clearAllMocks();
    (Menu.buildFromTemplate as jest.Mock).mockImplementation(
      (template: MenuItemConstructorOptions[]) => {
        capturedTemplate = template;
        return {};
      }
    );
    createMenu(makeBaseDeps());
  });

  it('does NOT include the reload role (Cmd+R must not trigger a page reload)', () => {
    expect(findMenuItemByRole(capturedTemplate, 'reload')).toBeUndefined();
  });

  it('does NOT include the forceReload role (Shift+Cmd+R must not trigger a page reload)', () => {
    expect(findMenuItemByRole(capturedTemplate, 'forceReload')).toBeUndefined();
  });

  it('still includes the toggleDevTools role', () => {
    expect(findMenuItemByRole(capturedTemplate, 'toggleDevTools')).toBeDefined();
  });
});

describe('Window menu — tab switching (Cmd+1..9)', () => {
  // The tab items only exist on macOS, so build the menu as macOS on any host.
  const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  beforeAll(() => {
    Object.defineProperty(process, 'platform', { ...realPlatform, value: 'darwin' });
  });
  afterAll(() => {
    Object.defineProperty(process, 'platform', realPlatform);
  });

  beforeEach(() => {
    capturedTemplate = [];
    mockFocusedWindow = null;
    jest.clearAllMocks();
    (Menu.buildFromTemplate as jest.Mock).mockImplementation(
      (template: MenuItemConstructorOptions[]) => {
        capturedTemplate = template;
        return {};
      }
    );
    createMenu(makeBaseDeps());
  });

  // Positions 1..8 → "Tab N" with accelerator Command+N → switchToTabPosition(N)
  for (let n = 1; n <= 8; n++) {
    it(`has a "Tab ${n}" item with accelerator Command+${n} that switches to position ${n}`, () => {
      const item = findMenuItem(capturedTemplate, `Tab ${n}`);
      expect(item).toBeDefined();
      expect(item!.accelerator).toBe(`Command+${n}`);
      (item!.click as () => void)();
      expect(mockSwitchToTabPosition).toHaveBeenCalledWith(n);
    });
  }

  it('has a "Last Tab" item with accelerator Command+9 that switches to position 9', () => {
    const item = findMenuItem(capturedTemplate, 'Last Tab');
    expect(item).toBeDefined();
    expect(item!.accelerator).toBe('Command+9');
    (item!.click as () => void)();
    expect(mockSwitchToTabPosition).toHaveBeenCalledWith(9);
  });

  it('places the tab-switch items under the Tools submenu', () => {
    const windowMenu = capturedTemplate.find((i) => i.label === 'Window');
    expect(windowMenu).toBeDefined();
    const submenu = windowMenu!.submenu as MenuItemConstructorOptions[];
    const labels = submenu.map((i) => i.label);
    expect(labels).toEqual(expect.arrayContaining(['Tab 1', 'Tab 8', 'Last Tab']));
  });
});

describe('Tools menu — Attachments Browser', () => {
  beforeEach(() => {
    capturedTemplate = [];
    mockFocusedWindow = null;
    jest.clearAllMocks();
    (Menu.buildFromTemplate as jest.Mock).mockImplementation(
      (template: MenuItemConstructorOptions[]) => {
        capturedTemplate = template;
        return {};
      }
    );
  });

  it('has an "Attachments Browser" item under the Tools submenu with no accelerator', () => {
    createMenu(makeBaseDeps());
    const toolsMenu = capturedTemplate.find((i) => i.label === 'Tools');
    const submenu = toolsMenu!.submenu as MenuItemConstructorOptions[];
    const item = submenu.find((i) => i.label === 'Attachments Browser');
    expect(item).toBeDefined();
    expect(item!.accelerator).toBeUndefined();
  });

  it('opens an attachmentsBrowser window when clicked', () => {
    const createWindow = jest.fn();
    createMenu(makeBaseDeps({ createWindow }));
    const item = findMenuItem(capturedTemplate, 'Attachments Browser');
    (item!.click as () => void)();
    expect(createWindow).toHaveBeenCalledWith({ attachmentsBrowser: true });
  });
});
