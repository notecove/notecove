/**
 * Tests for useTheme hook
 */

import { renderHook, act } from '@testing-library/react';
import { useTheme } from '../useTheme';

// Mock the electronAPI
const mockAppStateGet = jest.fn();
const mockAppStateSet = jest.fn().mockResolvedValue(undefined);
const mockOnChanged = jest.fn().mockReturnValue(() => {});

const mockElectronAPI = {
  appState: {
    get: mockAppStateGet,
    set: mockAppStateSet,
  },
  theme: {
    onChanged: mockOnChanged,
  },
};

Object.defineProperty(window, 'electronAPI', {
  value: mockElectronAPI,
  writable: true,
});

describe('useTheme', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockOnChanged.mockReturnValue(() => {});
  });

  it('defaults to light preset when no state is saved', async () => {
    mockAppStateGet.mockResolvedValue(null);

    const { result } = renderHook(() => useTheme());

    await act(async () => {
      await Promise.resolve(); // flush async effects
    });

    expect(result.current.themePreset.id).toBe('light');
    expect(result.current.themeLoaded).toBe(true);
  });

  it('loads saved preset from AppStateKey.ThemePreset', async () => {
    mockAppStateGet.mockImplementation((key: string) => {
      if (key === 'themePreset') return Promise.resolve('github-dark');
      return Promise.resolve(null);
    });

    const { result } = renderHook(() => useTheme());

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.themePreset.id).toBe('github-dark');
  });

  it('migrates legacy themeMode=dark to vs-code-dark preset', async () => {
    mockAppStateGet.mockImplementation((key: string) => {
      if (key === 'themePreset') return Promise.resolve(null);
      if (key === 'themeMode') return Promise.resolve('dark');
      return Promise.resolve(null);
    });

    const { result } = renderHook(() => useTheme());

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.themePreset.id).toBe('vs-code-dark');
  });

  it('migrates legacy themeMode=light to light preset', async () => {
    mockAppStateGet.mockImplementation((key: string) => {
      if (key === 'themePreset') return Promise.resolve(null);
      if (key === 'themeMode') return Promise.resolve('light');
      return Promise.resolve(null);
    });

    const { result } = renderHook(() => useTheme());

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.themePreset.id).toBe('light');
  });

  it('updates preset when broadcast received', async () => {
    mockAppStateGet.mockResolvedValue(null);
    let broadcastCallback: ((presetId: string) => void) | null = null;
    mockOnChanged.mockImplementation((cb: (presetId: string) => void) => {
      broadcastCallback = cb;
      return () => {};
    });

    const { result } = renderHook(() => useTheme());

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.themePreset.id).toBe('light');

    act(() => {
      broadcastCallback?.('warm-dark');
    });

    expect(result.current.themePreset.id).toBe('warm-dark');
  });

  it('exposes setThemePreset function', async () => {
    mockAppStateGet.mockResolvedValue(null);

    const { result } = renderHook(() => useTheme());

    await act(async () => {
      await Promise.resolve();
    });

    expect(typeof result.current.setThemePreset).toBe('function');
  });
});
