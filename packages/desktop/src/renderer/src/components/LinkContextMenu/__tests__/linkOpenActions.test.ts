/**
 * Tests for the link "Open / Open in new tab / Open in new window" actions
 * shared by every surface that renders note and task links (GH #43).
 */

let mockIsMac = true;
jest.mock('../../../utils/platform', () => ({
  ...jest.requireActual('../../../utils/platform'),
  get IS_MAC() {
    return mockIsMac;
  },
}));

import { getLinkOpenEntries, performLinkOpenAction } from '../linkOpenActions';

const windowApi = {
  openNoteInNewWindow: jest.fn().mockResolvedValue({ success: true }),
  openTaskInNewWindow: jest.fn().mockResolvedValue({ success: true }),
  openNoteInNewTab: jest.fn().mockResolvedValue({ success: true }),
  openTaskInNewTab: jest.fn().mockResolvedValue({ success: true }),
};

describe('getLinkOpenEntries', () => {
  beforeEach(() => {
    mockIsMac = true;
  });

  it('offers Open, tab and window on macOS when Open is possible', () => {
    expect(getLinkOpenEntries({ canOpen: true }).map((e) => e.action)).toEqual([
      'open',
      'tab',
      'window',
    ]);
  });

  it('omits Open in new tab off macOS', () => {
    mockIsMac = false;
    expect(getLinkOpenEntries({ canOpen: true }).map((e) => e.action)).toEqual(['open', 'window']);
  });

  it('omits Open when there is no handler for it', () => {
    expect(getLinkOpenEntries({ canOpen: false }).map((e) => e.action)).toEqual(['tab', 'window']);
  });

  it('labels the entries', () => {
    expect(getLinkOpenEntries({ canOpen: true }).map((e) => e.label)).toEqual([
      'Open',
      'Open in new tab',
      'Open in new window',
    ]);
  });
});

describe('performLinkOpenAction', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (window as unknown as { electronAPI: unknown }).electronAPI = { window: windowApi };
  });

  it('calls onOpen for "open" with the target (including heading)', async () => {
    const onOpen = jest.fn();
    await performLinkOpenAction({ kind: 'note', id: 'n1', headingId: 'h1' }, 'open', onOpen);
    expect(onOpen).toHaveBeenCalledWith({ kind: 'note', id: 'n1', headingId: 'h1' });
  });

  it.each([
    ['note', 'openNoteInNewTab', 'openNoteInNewWindow'],
    ['task', 'openTaskInNewTab', 'openTaskInNewWindow'],
  ] as const)('opens a %s in a minimal tab / window', async (kind, tabFn, windowFn) => {
    await performLinkOpenAction({ kind, id: 'x1' }, 'tab');
    expect(windowApi[tabFn]).toHaveBeenCalledWith('x1', true);
    await performLinkOpenAction({ kind, id: 'x1' }, 'window');
    expect(windowApi[windowFn]).toHaveBeenCalledWith('x1');
  });

  it('logs and does not throw when opening fails', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    windowApi.openNoteInNewWindow.mockResolvedValueOnce({ success: false, error: 'boom' });
    await expect(
      performLinkOpenAction({ kind: 'note', id: 'n1' }, 'window')
    ).resolves.toBeUndefined();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
