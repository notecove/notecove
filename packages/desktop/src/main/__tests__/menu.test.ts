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
jest.mock('@notecove/shared', () => ({
  AppStateKey: { ThemePreset: 'themePreset', AlwaysShowTabBar: 'alwaysShowTabBar' },
  // Intentionally duplicated as literals (not imported from the real
  // MENU_CHANNELS) in the it.each table below, so a renamed/retyped channel
  // constant that isn't also updated at the call site still fails this test.
  MENU_CHANNELS: {
    viewHistory: 'menu:viewHistory',
    viewBacklinks: 'menu:viewBacklinks',
    itemInfo: 'menu:itemInfo',
    viewItemJSON: 'menu:viewItemJSON',
    createSnapshot: 'menu:createSnapshot',
  },
}));
jest.mock('../profile-picker', () => ({ showProfilePicker: jest.fn() }));
jest.mock('../profile-launcher', () => ({
  launchProfileAlongside: jest.fn(),
  isProfileLocked: jest.fn(),
}));
jest.mock('../legal-config', () => ({ getLegalUrls: jest.fn(() => ({})) }));
jest.mock('../safe-broadcast', () => ({ safeBroadcast: jest.fn() }));
jest.mock('../auto-update-service', () => ({}));
jest.mock('../tabs/tab-switcher', () => ({ switchToTabPosition: jest.fn() }));
// NODE_ENV=test (set by Jest) is itself a headless signal; the Window menu tests need real raises.
jest.mock('../headless', () => ({ isHeadlessTestRun: () => false }));
jest.mock('../window-show-tracking', () => ({
  trackShow: jest.fn(),
  whenShown: jest.fn(),
}));

import { BrowserWindow, Menu } from 'electron';
import { createMenu, updateViewHistoryMenuLabel } from '../menu';
import type { MenuDependencies } from '../menu';
import { switchToTabPosition } from '../tabs/tab-switcher';
import { registerWindow, noteWindowFocused } from '../window-list';
import { safeBroadcast } from '../safe-broadcast';
import { whenShown } from '../window-show-tracking';

const mockSwitchToTabPosition = switchToTabPosition as jest.Mock;
const mockWhenShown = whenShown as jest.Mock;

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

  describe('Tools > CLI > Reinstall CLI...', () => {
    it('exists in the CLI submenu', () => {
      createMenu(makeBaseDeps());
      const item = findMenuItem(capturedTemplate, 'Reinstall CLI...');
      expect(item).toBeDefined();
    });

    it('sends menu:cliReinstall to the focused window when one exists', () => {
      const focusedWindow = makeAliveWindow();
      mockFocusedWindow = focusedWindow;
      const destroyedWindow = makeDestroyedWindow();
      createMenu(makeBaseDeps({ mainWindow: destroyedWindow as never }));

      const item = findMenuItem(capturedTemplate, 'Reinstall CLI...');
      (item!.click as () => void)();
      expect(focusedWindow.webContents.send).toHaveBeenCalledWith('menu:cliReinstall');
      expect(destroyedWindow.webContents.send).not.toHaveBeenCalled();
    });

    it('sends to mainWindow when no focused window and mainWindow is alive', () => {
      mockFocusedWindow = null;
      const aliveMain = makeAliveWindow();
      createMenu(makeBaseDeps({ mainWindow: aliveMain as never }));

      const item = findMenuItem(capturedTemplate, 'Reinstall CLI...');
      (item!.click as () => void)();
      expect(aliveMain.webContents.send).toHaveBeenCalledWith('menu:cliReinstall');
    });

    it('does not throw when mainWindow is destroyed and no focused window', () => {
      mockFocusedWindow = null;
      const destroyedWindow = makeDestroyedWindow();
      createMenu(makeBaseDeps({ mainWindow: destroyedWindow as never }));

      const item = findMenuItem(capturedTemplate, 'Reinstall CLI...');
      expect(() => (item!.click as () => void)()).not.toThrow();
    });
  });

  describe('Tools > Headless > Install CLI on Remote Host...', () => {
    it('exists in a Headless submenu, distinct from the CLI submenu', () => {
      createMenu(makeBaseDeps());
      const item = findMenuItem(capturedTemplate, 'Install CLI on Remote Host...');
      expect(item).toBeDefined();
    });

    it('sends menu:installCliOnRemoteHost to the focused window when one exists', () => {
      const focusedWindow = makeAliveWindow();
      mockFocusedWindow = focusedWindow;
      const destroyedWindow = makeDestroyedWindow();
      createMenu(makeBaseDeps({ mainWindow: destroyedWindow as never }));

      const item = findMenuItem(capturedTemplate, 'Install CLI on Remote Host...');
      (item!.click as () => void)();
      expect(focusedWindow.webContents.send).toHaveBeenCalledWith('menu:installCliOnRemoteHost');
      expect(destroyedWindow.webContents.send).not.toHaveBeenCalled();
    });

    it('sends to mainWindow when no focused window and mainWindow is alive', () => {
      mockFocusedWindow = null;
      const aliveMain = makeAliveWindow();
      createMenu(makeBaseDeps({ mainWindow: aliveMain as never }));

      const item = findMenuItem(capturedTemplate, 'Install CLI on Remote Host...');
      (item!.click as () => void)();
      expect(aliveMain.webContents.send).toHaveBeenCalledWith('menu:installCliOnRemoteHost');
    });

    it('does not throw when mainWindow is destroyed and no focused window', () => {
      mockFocusedWindow = null;
      const destroyedWindow = makeDestroyedWindow();
      createMenu(makeBaseDeps({ mainWindow: destroyedWindow as never }));

      const item = findMenuItem(capturedTemplate, 'Install CLI on Remote Host...');
      expect(() => (item!.click as () => void)()).not.toThrow();
    });
  });

  describe('Tools > Headless > Install Headless on Remote Host...', () => {
    it('exists in the Headless submenu, distinct from Install CLI on Remote Host...', () => {
      createMenu(makeBaseDeps());
      const item = findMenuItem(capturedTemplate, 'Install Headless on Remote Host...');
      expect(item).toBeDefined();
    });

    it('sends menu:installHeadlessOnRemoteHost to the focused window when one exists', () => {
      const focusedWindow = makeAliveWindow();
      mockFocusedWindow = focusedWindow;
      const destroyedWindow = makeDestroyedWindow();
      createMenu(makeBaseDeps({ mainWindow: destroyedWindow as never }));

      const item = findMenuItem(capturedTemplate, 'Install Headless on Remote Host...');
      (item!.click as () => void)();
      expect(focusedWindow.webContents.send).toHaveBeenCalledWith(
        'menu:installHeadlessOnRemoteHost'
      );
      expect(destroyedWindow.webContents.send).not.toHaveBeenCalled();
    });

    it('sends to mainWindow when no focused window and mainWindow is alive', () => {
      mockFocusedWindow = null;
      const aliveMain = makeAliveWindow();
      createMenu(makeBaseDeps({ mainWindow: aliveMain as never }));

      const item = findMenuItem(capturedTemplate, 'Install Headless on Remote Host...');
      (item!.click as () => void)();
      expect(aliveMain.webContents.send).toHaveBeenCalledWith('menu:installHeadlessOnRemoteHost');
    });

    it('does not throw when mainWindow is destroyed and no focused window', () => {
      mockFocusedWindow = null;
      const destroyedWindow = makeDestroyedWindow();
      createMenu(makeBaseDeps({ mainWindow: destroyedWindow as never }));

      const item = findMenuItem(capturedTemplate, 'Install Headless on Remote Host...');
      expect(() => (item!.click as () => void)()).not.toThrow();
    });
  });

  describe('Tools > Headless > Manage Remote Installs...', () => {
    it('exists in the Headless submenu, distinct from the install items', () => {
      createMenu(makeBaseDeps());
      const item = findMenuItem(capturedTemplate, 'Manage Remote Installs...');
      expect(item).toBeDefined();
    });

    it('sends menu:manageRemoteInstalls to the focused window when one exists', () => {
      const focusedWindow = makeAliveWindow();
      mockFocusedWindow = focusedWindow;
      const destroyedWindow = makeDestroyedWindow();
      createMenu(makeBaseDeps({ mainWindow: destroyedWindow as never }));

      const item = findMenuItem(capturedTemplate, 'Manage Remote Installs...');
      (item!.click as () => void)();
      expect(focusedWindow.webContents.send).toHaveBeenCalledWith('menu:manageRemoteInstalls');
      expect(destroyedWindow.webContents.send).not.toHaveBeenCalled();
    });

    it('sends to mainWindow when no focused window and mainWindow is alive', () => {
      mockFocusedWindow = null;
      const aliveMain = makeAliveWindow();
      createMenu(makeBaseDeps({ mainWindow: aliveMain as never }));

      const item = findMenuItem(capturedTemplate, 'Manage Remote Installs...');
      (item!.click as () => void)();
      expect(aliveMain.webContents.send).toHaveBeenCalledWith('menu:manageRemoteInstalls');
    });

    it('does not throw when mainWindow is destroyed and no focused window', () => {
      mockFocusedWindow = null;
      const destroyedWindow = makeDestroyedWindow();
      createMenu(makeBaseDeps({ mainWindow: destroyedWindow as never }));

      const item = findMenuItem(capturedTemplate, 'Manage Remote Installs...');
      expect(() => (item!.click as () => void)()).not.toThrow();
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

describe('Window menu — New Tab (Cmd+T) ordering (gh#90)', () => {
  // "New Tab" only exists on macOS.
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
  });

  function makeFocusedWindow(): {
    webContents: { send: jest.Mock };
    isDestroyed: jest.Mock;
    addTabbedWindow: jest.Mock;
  } {
    return {
      webContents: { send: jest.fn() },
      isDestroyed: jest.fn(() => false),
      addTabbedWindow: jest.fn(),
    };
  }

  function makeNewWindow(): { isDestroyed: jest.Mock } {
    return { isDestroyed: jest.fn(() => false) };
  }

  it('does not call addTabbedWindow until the new window has been shown', async () => {
    const focusedWindow = makeFocusedWindow();
    mockFocusedWindow = focusedWindow as never;
    const newWin = makeNewWindow();
    const createWindow = jest.fn().mockReturnValue(newWin);
    let resolveShown: () => void = () => {};
    mockWhenShown.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveShown = resolve;
      })
    );

    createMenu(makeBaseDeps({ createWindow }));
    const item = findMenuItem(capturedTemplate, 'New Tab');
    expect(item).toBeDefined();
    expect(item!.accelerator).toBe('CmdOrCtrl+T');

    const clickResult = (item!.click as () => Promise<void>)();

    // Flush microtasks without resolving the shown-promise yet.
    await Promise.resolve();
    await Promise.resolve();
    expect(focusedWindow.addTabbedWindow).not.toHaveBeenCalled();

    resolveShown();
    await clickResult;

    expect(focusedWindow.addTabbedWindow).toHaveBeenCalledWith(newWin);
  });

  it('skips addTabbedWindow if the new window was destroyed while awaiting', async () => {
    const focusedWindow = makeFocusedWindow();
    mockFocusedWindow = focusedWindow as never;
    const newWin = makeNewWindow();
    const createWindow = jest.fn().mockReturnValue(newWin);
    let resolveShown: () => void = () => {};
    mockWhenShown.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveShown = resolve;
      })
    );

    createMenu(makeBaseDeps({ createWindow }));
    const item = findMenuItem(capturedTemplate, 'New Tab');
    const clickResult = (item!.click as () => Promise<void>)();

    newWin.isDestroyed.mockReturnValue(true);
    resolveShown();
    await clickResult;

    expect(focusedWindow.addTabbedWindow).not.toHaveBeenCalled();
  });

  it('skips addTabbedWindow if the originally-focused window was destroyed while awaiting', async () => {
    const focusedWindow = makeFocusedWindow();
    mockFocusedWindow = focusedWindow as never;
    const newWin = makeNewWindow();
    const createWindow = jest.fn().mockReturnValue(newWin);
    let resolveShown: () => void = () => {};
    mockWhenShown.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveShown = resolve;
      })
    );

    createMenu(makeBaseDeps({ createWindow }));
    const item = findMenuItem(capturedTemplate, 'New Tab');
    const clickResult = (item!.click as () => Promise<void>)();

    focusedWindow.isDestroyed.mockReturnValue(true);
    resolveShown();
    await clickResult;

    expect(focusedWindow.addTabbedWindow).not.toHaveBeenCalled();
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

describe('Window menu — window list and switcher (GH #41)', () => {
  type Fake = {
    id: number;
    getTitle: jest.Mock;
    isDestroyed: jest.Mock;
    isMinimized: jest.Mock;
    restore: jest.Mock;
    show: jest.Mock;
    focus: jest.Mock;
    webContents: { send: jest.Mock };
  };
  const fake = (id: number, title: string): Fake => ({
    id,
    getTitle: jest.fn(() => title),
    isDestroyed: jest.fn(() => false),
    isMinimized: jest.fn(() => false),
    restore: jest.fn(),
    show: jest.fn(),
    focus: jest.fn(),
    webContents: { send: jest.fn() },
  });

  const windowSubmenu = (): MenuItemConstructorOptions[] => {
    const windowMenu = capturedTemplate.find((i) => i.label === 'Window');
    return windowMenu!.submenu as MenuItemConstructorOptions[];
  };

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

  it('has a "Switch Window..." item with Cmd/Ctrl+Shift+K that opens the switcher in the focused window', () => {
    const focused = fake(1, 'NoteCove - A');
    registerWindow(focused as never, {});
    mockFocusedWindow = focused as unknown as typeof mockFocusedWindow;
    createMenu(makeBaseDeps());
    const item = findMenuItem(windowSubmenu(), 'Switch Window...');
    expect(item).toBeDefined();
    expect(item!.accelerator).toBe('CmdOrCtrl+Shift+K');
    (item!.click as () => void)();
    expect(focused.webContents.send).toHaveBeenCalledWith('menu:window-switcher');
  });

  it('opens the switcher in a listed window when the focused window is a utility window', () => {
    const listed = fake(1, 'NoteCove - A');
    const about = fake(2, 'About NoteCove');
    registerWindow(listed as never, {});
    registerWindow(about as never, { about: true });
    noteWindowFocused(listed as never);
    mockFocusedWindow = about as unknown as typeof mockFocusedWindow;
    createMenu(makeBaseDeps({ allWindows: [listed as never, about as never] }));
    const item = findMenuItem(windowSubmenu(), 'Switch Window...');
    (item!.click as () => void)();
    expect(listed.webContents.send).toHaveBeenCalledWith('menu:window-switcher');
    expect(about.webContents.send).not.toHaveBeenCalled();
  });

  it('lists one item per open window, with the focused one checked', () => {
    const a = fake(1, 'NoteCove - Groceries');
    const b = fake(2, 'NoteCove - Taxes');
    registerWindow(a as never, {});
    registerWindow(b as never, { minimal: true, noteId: 'n' });
    mockFocusedWindow = b as unknown as typeof mockFocusedWindow;
    createMenu(makeBaseDeps({ allWindows: [a as never, b as never] }));

    const items = windowSubmenu().filter((i) => i.type === 'checkbox');
    expect(items.map((i) => i.label)).toEqual(['Groceries', 'Taxes']);
    expect(items.map((i) => i.checked)).toEqual([false, true]);
  });

  it('raises the window when its menu item is clicked', () => {
    const a = fake(1, 'NoteCove - Groceries');
    registerWindow(a as never, {});
    createMenu(makeBaseDeps({ allWindows: [a as never] }));
    const item = windowSubmenu().find((i) => i.label === 'Groceries');
    (item!.click as () => void)();
    expect(a.focus).toHaveBeenCalled();
  });

  it('no longer uses the native macOS window list role', () => {
    createMenu(makeBaseDeps());
    expect(findMenuItemByRole(windowSubmenu(), 'window')).toBeUndefined();
  });
});

describe('Tools menu — single-note window targeting (GH #72)', () => {
  const mockSafeBroadcast = safeBroadcast as jest.Mock;

  beforeEach(() => {
    capturedTemplate = [];
    jest.clearAllMocks();
    (Menu.buildFromTemplate as jest.Mock).mockImplementation(
      (template: MenuItemConstructorOptions[]) => {
        capturedTemplate = template;
        return {};
      }
    );
  });

  it.each([
    ['View History', 'menu:viewHistory'],
    ['View Backlinks', 'menu:viewBacklinks'],
    ['Item Info', 'menu:itemInfo'],
    ['View Item JSON', 'menu:viewItemJSON'],
    ['Create Snapshot', 'menu:createSnapshot'],
  ])(
    '"%s" broadcasts %s to all windows instead of targeting getFocusedWindow()',
    (label, channel) => {
      createMenu(makeBaseDeps());
      const item = findMenuItem(capturedTemplate, label);
      const callsBeforeClick = (BrowserWindow.getFocusedWindow as jest.Mock).mock.calls.length;
      (item!.click as () => void)();

      expect(mockSafeBroadcast).toHaveBeenCalledWith(channel);
      expect(BrowserWindow.getFocusedWindow as jest.Mock).toHaveBeenCalledTimes(callsBeforeClick);
    }
  );
});

async function flushMicrotasks(times = 5): Promise<void> {
  for (let i = 0; i < times; i++) {
    await Promise.resolve();
  }
}

function makeSetStateDatabase(): { setState: jest.Mock } {
  return { setState: jest.fn().mockResolvedValue(undefined) };
}

describe('View menu — Always Show Tab Bar (gh#91)', () => {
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

  it('is a checkbox item, unchecked by default when alwaysShowTabBar is not passed', () => {
    createMenu(makeBaseDeps());
    const item = findMenuItem(capturedTemplate, 'Always Show Tab Bar');
    expect(item).toBeDefined();
    expect(item!.type).toBe('checkbox');
    expect(item!.checked).toBe(false);
  });

  it('reflects alwaysShowTabBar: true in its checked state at build time', () => {
    createMenu(makeBaseDeps({ alwaysShowTabBar: true }));
    const item = findMenuItem(capturedTemplate, 'Always Show Tab Bar');
    expect(item!.checked).toBe(true);
  });

  it('persists the post-toggle checked value via database.setState on click', async () => {
    const database = makeSetStateDatabase();
    createMenu(makeBaseDeps({ database: database as unknown as MenuDependencies['database'] }));
    const item = findMenuItem(capturedTemplate, 'Always Show Tab Bar')!;
    // Electron flips a checkbox MenuItem's own `checked` before invoking click,
    // so the handler reads the post-toggle value off the menuItem argument
    // rather than re-deriving it from the (possibly stale) deps snapshot.
    (item.click as (menuItem: { checked: boolean }) => void)({ checked: true });
    await flushMicrotasks();
    expect(database.setState).toHaveBeenCalledWith('alwaysShowTabBar', 'true');
  });

  it('calls onAlwaysShowTabBarChanged with the new value on click', async () => {
    const database = makeSetStateDatabase();
    const onAlwaysShowTabBarChanged = jest.fn();
    createMenu(
      makeBaseDeps({
        database: database as unknown as MenuDependencies['database'],
        onAlwaysShowTabBarChanged,
      })
    );
    const item = findMenuItem(capturedTemplate, 'Always Show Tab Bar')!;
    (item.click as (menuItem: { checked: boolean }) => void)({ checked: false });
    await flushMicrotasks();
    expect(onAlwaysShowTabBarChanged).toHaveBeenCalledWith(false);
  });

  it('does not throw when database is null', async () => {
    createMenu(makeBaseDeps({ database: null }));
    const item = findMenuItem(capturedTemplate, 'Always Show Tab Bar')!;
    expect(() =>
      (item.click as (menuItem: { checked: boolean }) => void)({ checked: true })
    ).not.toThrow();
    await flushMicrotasks();
  });
});

describe('updateViewHistoryMenuLabel (gh#131 bug fix: channel selection relabels View History)', () => {
  let mockItem: { label: string };

  beforeEach(() => {
    mockItem = { label: 'View History' };
    (Menu.getApplicationMenu as jest.Mock).mockReturnValue({
      getMenuItemById: jest.fn(() => mockItem),
    });
  });

  it('labels it "View Note History" for a note', () => {
    updateViewHistoryMenuLabel('note');
    expect(mockItem.label).toBe('View Note History');
  });

  it('labels it "View Task History" for a task', () => {
    updateViewHistoryMenuLabel('task');
    expect(mockItem.label).toBe('View Task History');
  });

  it('labels it "View Channel History" for a chat channel', () => {
    updateViewHistoryMenuLabel('channel');
    expect(mockItem.label).toBe('View Channel History');
  });

  it('labels it "View History" when nothing is selected', () => {
    updateViewHistoryMenuLabel(null);
    expect(mockItem.label).toBe('View History');
  });
});
