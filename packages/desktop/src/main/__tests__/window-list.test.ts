/**
 * Tests for window-list.ts (GH #41): the list of windows shown in the Window menu and the
 * Switch Window dialog, and raising a chosen window.
 */

import type { BrowserWindow } from 'electron';

// NODE_ENV=test (set by Jest) is itself a headless signal, so drive the decision explicitly.
// The helper's own env logic is covered in headless.test.ts.
let mockHeadless = false;
jest.mock('../headless', () => ({ isHeadlessTestRun: () => mockHeadless }));
import {
  classifyWindow,
  registerWindow,
  listWindows,
  raiseWindow,
  raiseWindowById,
  createMenuRefresher,
  getLastRaisedWindowIdForTest,
  noteWindowFocused,
  getSwitcherTarget,
  setProfileNameForTitles,
} from '../window-list';

interface FakeWindow {
  id: number;
  title: string;
  destroyed: boolean;
  minimized: boolean;
  isDestroyed: jest.Mock;
  isMinimized: jest.Mock;
  getTitle: jest.Mock;
  restore: jest.Mock;
  show: jest.Mock;
  focus: jest.Mock;
}

function fakeWindow(id: number, title: string, overrides: Partial<FakeWindow> = {}): FakeWindow {
  const w: FakeWindow = {
    id,
    title,
    destroyed: false,
    minimized: false,
    isDestroyed: jest.fn(() => w.destroyed),
    isMinimized: jest.fn(() => w.minimized),
    getTitle: jest.fn(() => w.title),
    restore: jest.fn(),
    show: jest.fn(),
    focus: jest.fn(),
    ...overrides,
  };
  return w;
}

const asBw = (w: FakeWindow): BrowserWindow => w as unknown as BrowserWindow;

describe('classifyWindow', () => {
  it('treats a default window as a main window', () => {
    expect(classifyWindow(undefined)).toBe('main');
    expect(classifyWindow({})).toBe('main');
  });

  it('treats minimal windows as note windows', () => {
    expect(classifyWindow({ minimal: true, noteId: 'n1' })).toBe('note');
  });

  it('treats project windows as project windows', () => {
    expect(classifyWindow({ projectWindow: 'p1' })).toBe('project');
  });

  it('treats the attachments browser as its own kind', () => {
    expect(classifyWindow({ attachmentsBrowser: true })).toBe('attachments');
  });

  it.each([
    ['syncStatus'],
    ['nearbySync'],
    ['noteInfo'],
    ['storageInspector'],
    ['sdPicker'],
    ['about'],
    ['printPreview'],
    ['presentation'],
    ['speakerNotes'],
  ])('does not list %s utility windows', (flag) => {
    expect(classifyWindow({ [flag]: true })).toBeNull();
  });
});

describe('listWindows', () => {
  it('lists registered live windows with kind, cleaned title and focus flag', () => {
    const a = fakeWindow(1, 'NoteCove - Groceries');
    const b = fakeWindow(2, 'Roadmap - NoteCove');
    const c = fakeWindow(3, 'NoteCove - Attachments Browser');
    registerWindow(asBw(a), {});
    registerWindow(asBw(b), { projectWindow: 'p1', projectName: 'Roadmap' });
    registerWindow(asBw(c), { attachmentsBrowser: true });

    expect(listWindows([asBw(a), asBw(b), asBw(c)], 2)).toEqual([
      { id: 1, title: 'Groceries', kind: 'main', focused: false },
      { id: 2, title: 'Roadmap', kind: 'project', focused: true },
      { id: 3, title: 'Attachments Browser', kind: 'attachments', focused: false },
    ]);
  });

  it('skips destroyed windows and windows that are not registered', () => {
    const live = fakeWindow(10, 'NoteCove - Live');
    const dead = fakeWindow(11, 'NoteCove - Dead', { destroyed: true });
    const utility = fakeWindow(12, 'About NoteCove');
    const unknown = fakeWindow(13, 'NoteCove - Unknown');
    registerWindow(asBw(live), {});
    registerWindow(asBw(dead), {});
    registerWindow(asBw(utility), { about: true });

    expect(
      listWindows([asBw(live), asBw(dead), asBw(utility), asBw(unknown)]).map((e) => e.id)
    ).toEqual([10]);
  });

  it('falls back to "Untitled" when a window has an empty title', () => {
    const w = fakeWindow(20, '');
    registerWindow(asBw(w), {});
    expect(listWindows([asBw(w)])[0]?.title).toBe('Untitled');
  });

  it('keeps titles that do not carry the NoteCove decoration', () => {
    const w = fakeWindow(21, 'Quarterly plan');
    registerWindow(asBw(w), {});
    expect(listWindows([asBw(w)])[0]?.title).toBe('Quarterly plan');
  });
});

describe('raiseWindow', () => {
  beforeEach(() => {
    mockHeadless = false;
  });

  it('records the raise but does not show or focus the window in a headless test run', () => {
    mockHeadless = true;
    const w = fakeWindow(33, 'NoteCove - D');
    expect(raiseWindow(asBw(w))).toBe(true);
    expect(w.show).not.toHaveBeenCalled();
    expect(w.focus).not.toHaveBeenCalled();
    expect(getLastRaisedWindowIdForTest()).toBe(33);
  });

  it('does not un-minimize a minimized window in a headless test run', () => {
    mockHeadless = true;
    const w = fakeWindow(34, 'NoteCove - D', { minimized: true });
    raiseWindow(asBw(w));
    expect(w.restore).not.toHaveBeenCalled();
    expect(getLastRaisedWindowIdForTest()).toBe(34);
  });

  it('shows and focuses a window', () => {
    const w = fakeWindow(30, 'NoteCove - A');
    expect(raiseWindow(asBw(w))).toBe(true);
    expect(w.show).toHaveBeenCalled();
    expect(w.focus).toHaveBeenCalled();
    expect(w.restore).not.toHaveBeenCalled();
  });

  it('restores a minimized window first', () => {
    const w = fakeWindow(31, 'NoteCove - B', { minimized: true });
    raiseWindow(asBw(w));
    expect(w.restore).toHaveBeenCalled();
    expect(w.focus).toHaveBeenCalled();
  });

  it('does nothing for a destroyed window', () => {
    const w = fakeWindow(32, 'NoteCove - C', { destroyed: true });
    expect(raiseWindow(asBw(w))).toBe(false);
    expect(w.show).not.toHaveBeenCalled();
    expect(w.focus).not.toHaveBeenCalled();
  });
});

describe('raiseWindowById', () => {
  it('raises the listed window with that id', () => {
    const a = fakeWindow(40, 'NoteCove - A');
    const b = fakeWindow(41, 'NoteCove - B');
    registerWindow(asBw(a), {});
    registerWindow(asBw(b), {});
    expect(raiseWindowById([asBw(a), asBw(b)], 41)).toBe(true);
    expect(b.focus).toHaveBeenCalled();
    expect(a.focus).not.toHaveBeenCalled();
    expect(getLastRaisedWindowIdForTest()).toBe(41);
  });

  it('refuses ids that are not in the list', () => {
    const a = fakeWindow(42, 'NoteCove - A');
    registerWindow(asBw(a), {});
    expect(raiseWindowById([asBw(a)], 999)).toBe(false);
    expect(a.focus).not.toHaveBeenCalled();
  });

  it('refuses unlisted utility windows even if the id exists', () => {
    const about = fakeWindow(43, 'About NoteCove');
    registerWindow(asBw(about), { about: true });
    expect(raiseWindowById([asBw(about)], 43)).toBe(false);
  });
});

describe('createMenuRefresher', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('rebuilds once for a burst of changes', () => {
    const w = fakeWindow(50, 'NoteCove - A');
    registerWindow(asBw(w), {});
    const rebuild = jest.fn();
    const refresher = createMenuRefresher(
      () => [asBw(w)],
      () => 50,
      rebuild,
      100
    );

    w.title = 'NoteCove - B';
    refresher.schedule();
    refresher.schedule();
    refresher.schedule();
    expect(rebuild).not.toHaveBeenCalled();
    jest.advanceTimersByTime(100);
    expect(rebuild).toHaveBeenCalledTimes(1);
  });

  it('does not rebuild when the list and focus are unchanged', () => {
    const w = fakeWindow(51, 'NoteCove - A');
    registerWindow(asBw(w), {});
    const rebuild = jest.fn();
    const refresher = createMenuRefresher(
      () => [asBw(w)],
      () => 51,
      rebuild,
      100
    );

    refresher.schedule();
    jest.advanceTimersByTime(100);
    expect(rebuild).toHaveBeenCalledTimes(1);

    refresher.schedule();
    jest.advanceTimersByTime(100);
    expect(rebuild).toHaveBeenCalledTimes(1);
  });

  it('rebuilds when focus moves to another window', () => {
    const a = fakeWindow(52, 'NoteCove - A');
    const b = fakeWindow(53, 'NoteCove - B');
    registerWindow(asBw(a), {});
    registerWindow(asBw(b), {});
    let focused = 52;
    const rebuild = jest.fn();
    const refresher = createMenuRefresher(
      () => [asBw(a), asBw(b)],
      () => focused,
      rebuild,
      100
    );

    refresher.schedule();
    jest.advanceTimersByTime(100);
    focused = 53;
    refresher.schedule();
    jest.advanceTimersByTime(100);
    expect(rebuild).toHaveBeenCalledTimes(2);
  });
});

describe('listWindows — duplicate titles (review 1)', () => {
  it('numbers windows that share a title', () => {
    const a = fakeWindow(60, 'NoteCove - Groceries');
    const b = fakeWindow(61, 'NoteCove - Groceries');
    const c = fakeWindow(62, 'NoteCove - Taxes');
    [a, b, c].forEach((w) => registerWindow(asBw(w), {}));
    expect(listWindows([asBw(a), asBw(b), asBw(c)]).map((e) => e.title)).toEqual([
      'Groceries',
      'Groceries (2)',
      'Taxes',
    ]);
  });
});

describe('displayTitle edge cases (review 6)', () => {
  it('keeps a note that is literally titled "NoteCove"', () => {
    const w = fakeWindow(70, 'NoteCove - NoteCove');
    registerWindow(asBw(w), {});
    expect(listWindows([asBw(w)])[0]?.title).toBe('NoteCove');
  });

  it('shows Untitled for the bare app title', () => {
    const w = fakeWindow(71, 'NoteCove');
    registerWindow(asBw(w), {});
    expect(listWindows([asBw(w)])[0]?.title).toBe('Untitled');
  });
});

describe('getSwitcherTarget (review 2)', () => {
  it('uses the focused window when it can host the switcher', () => {
    const a = fakeWindow(80, 'NoteCove - A');
    const b = fakeWindow(81, 'NoteCove - B');
    registerWindow(asBw(a), {});
    registerWindow(asBw(b), {});
    expect(getSwitcherTarget([asBw(a), asBw(b)], asBw(b))).toBe(asBw(b));
  });

  it('falls back to the last focused listed window when the focused one is a utility window', () => {
    const a = fakeWindow(82, 'NoteCove - A');
    const b = fakeWindow(83, 'NoteCove - B');
    const about = fakeWindow(84, 'About NoteCove');
    registerWindow(asBw(a), {});
    registerWindow(asBw(b), {});
    registerWindow(asBw(about), { about: true });
    noteWindowFocused(asBw(a));
    noteWindowFocused(asBw(b));
    expect(getSwitcherTarget([asBw(a), asBw(b), asBw(about)], asBw(about))).toBe(asBw(b));
  });

  it('falls back to the last focused listed window when nothing is focused', () => {
    const a = fakeWindow(85, 'NoteCove - A');
    registerWindow(asBw(a), {});
    noteWindowFocused(asBw(a));
    expect(getSwitcherTarget([asBw(a)], null)).toBe(asBw(a));
  });

  it('falls back to any listed window, and to null when there are none', () => {
    const a = fakeWindow(86, 'NoteCove - A');
    registerWindow(asBw(a), {});
    expect(getSwitcherTarget([asBw(a)], null)).toBe(asBw(a));
    expect(getSwitcherTarget([], null)).toBeNull();
  });
});

describe('profile name is not part of the listed title', () => {
  afterEach(() => setProfileNameForTitles(null));

  it.each([
    ['NoteCove - Groceries - Work', 'Groceries'],
    ['[DEV] NoteCove - Groceries - Work', 'Groceries'],
    ['Attachments Browser - Work', 'Attachments Browser'],
    ['[DEV] Attachments Browser - Work', 'Attachments Browser'],
    ['NoteCove - Work', 'Untitled'],
    ['NoteCove - Plans - Work - Work', 'Plans - Work'],
  ])('strips the profile from %s', (raw, expected) => {
    setProfileNameForTitles('Work');
    const w = fakeWindow(90, raw);
    registerWindow(asBw(w), {});
    expect(listWindows([asBw(w)])[0]?.title).toBe(expected);
  });

  it('leaves titles alone when there is no profile', () => {
    const w = fakeWindow(91, 'NoteCove - Groceries - Work');
    registerWindow(asBw(w), {});
    expect(listWindows([asBw(w)])[0]?.title).toBe('Groceries - Work');
  });
});
