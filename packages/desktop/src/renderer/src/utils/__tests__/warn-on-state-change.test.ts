/**
 * Tests for shouldWarnOnStateChangeWithUnsavedComment — whether changing a
 * task's state while a comment draft is unsaved should prompt a warning.
 *
 * Default is true (warn) unless the user has explicitly turned it off.
 */

import { AppStateKey } from '@notecove/shared';

jest.mock('../platform', () => ({
  ...jest.requireActual('../platform'),
  isElectron: jest.fn(() => true),
}));

import { isElectron } from '../platform';
import { shouldWarnOnStateChangeWithUnsavedComment } from '../warn-on-state-change';

const appStateGet = jest.fn();

describe('shouldWarnOnStateChangeWithUnsavedComment', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (isElectron as jest.Mock).mockReturnValue(true);
    (window as unknown as { electronAPI: unknown }).electronAPI = {
      appState: { get: appStateGet },
    };
  });

  it('warns by default when the preference is unset', async () => {
    appStateGet.mockResolvedValue(null);
    await expect(shouldWarnOnStateChangeWithUnsavedComment()).resolves.toBe(true);
    expect(appStateGet).toHaveBeenCalledWith(AppStateKey.WarnOnTaskStateChangeWithUnsavedComment);
  });

  it('does not warn when the preference is explicitly "false"', async () => {
    appStateGet.mockResolvedValue('false');
    await expect(shouldWarnOnStateChangeWithUnsavedComment()).resolves.toBe(false);
  });

  it('warns when the preference is explicitly "true"', async () => {
    appStateGet.mockResolvedValue('true');
    await expect(shouldWarnOnStateChangeWithUnsavedComment()).resolves.toBe(true);
  });

  it('warns (default) outside Electron without reading the preference', async () => {
    (isElectron as jest.Mock).mockReturnValue(false);
    await expect(shouldWarnOnStateChangeWithUnsavedComment()).resolves.toBe(true);
    expect(appStateGet).not.toHaveBeenCalled();
  });
});
