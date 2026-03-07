/**
 * Tests for getWindowBackgroundColor
 *
 * Verifies that BrowserWindow backgroundColor is set to match the user's
 * selected theme preset, with a system dark-mode fallback.
 */

/* eslint-disable @typescript-eslint/no-unsafe-argument */

import { getWindowBackgroundColor } from '../window-background-color';
import { AppStateKey } from '@notecove/shared';

// Mock electron nativeTheme
jest.mock('electron', () => ({
  nativeTheme: { shouldUseDarkColors: false },
}));

import { nativeTheme } from 'electron';
const mockNativeTheme = nativeTheme as { shouldUseDarkColors: boolean };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeDb(themePreset: string | null): any {
  return {
    getState: jest.fn().mockImplementation(async (key: string) => {
      if (key === AppStateKey.ThemePreset) return themePreset;
      return null;
    }),
  };
}

describe('getWindowBackgroundColor', () => {
  beforeEach(() => {
    mockNativeTheme.shouldUseDarkColors = false;
  });

  it('returns #FAFAFA for light theme', async () => {
    const color = await getWindowBackgroundColor(makeDb('light'));
    expect(color).toBe('#FAFAFA');
  });

  it('returns #1E1E1E for vs-code-dark theme', async () => {
    const color = await getWindowBackgroundColor(makeDb('vs-code-dark'));
    expect(color).toBe('#1E1E1E');
  });

  it('returns #0D1117 for github-dark theme', async () => {
    const color = await getWindowBackgroundColor(makeDb('github-dark'));
    expect(color).toBe('#0D1117');
  });

  it('returns #1C1814 for warm-dark theme', async () => {
    const color = await getWindowBackgroundColor(makeDb('warm-dark'));
    expect(color).toBe('#1C1814');
  });

  it('falls back to dark color when DB returns null and system is in dark mode', async () => {
    mockNativeTheme.shouldUseDarkColors = true;
    const color = await getWindowBackgroundColor(makeDb(null));
    expect(color).toBe('#1E1E1E');
  });

  it('falls back to light color when DB returns null and system is in light mode', async () => {
    mockNativeTheme.shouldUseDarkColors = false;
    const color = await getWindowBackgroundColor(makeDb(null));
    expect(color).toBe('#FAFAFA');
  });

  it('falls back to system dark mode when DB is null', async () => {
    mockNativeTheme.shouldUseDarkColors = true;
    const color = await getWindowBackgroundColor(null);
    expect(color).toBe('#1E1E1E');
  });

  it('falls back to light when DB throws', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const badDb: any = { getState: jest.fn().mockRejectedValue(new Error('db error')) };
    mockNativeTheme.shouldUseDarkColors = false;
    const color = await getWindowBackgroundColor(badDb);
    expect(color).toBe('#FAFAFA');
  });
});
