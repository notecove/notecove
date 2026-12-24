/**
 * Tests for useSystemTheme hook
 *
 * Tests OS-level prefers-color-scheme detection.
 */

import { renderHook, act } from '@testing-library/react';
import { useSystemTheme } from '../useSystemTheme';

// Track event listeners added to the media query list
type ChangeHandler = (event: { matches: boolean }) => void;
let mediaQueryListeners: ChangeHandler[] = [];
let currentMatches = false;

const createMockMediaQueryList = (matches: boolean) => ({
  matches,
  media: '(prefers-color-scheme: dark)',
  onchange: null,
  addListener: jest.fn(),
  removeListener: jest.fn(),
  addEventListener: jest.fn().mockImplementation((_event: string, handler: ChangeHandler) => {
    mediaQueryListeners.push(handler);
  }),
  removeEventListener: jest.fn(),
  dispatchEvent: jest.fn(),
});

beforeEach(() => {
  mediaQueryListeners = [];
  currentMatches = false;

  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: jest.fn().mockImplementation((query: string) => {
      if (query === '(prefers-color-scheme: dark)') {
        return createMockMediaQueryList(currentMatches);
      }
      return createMockMediaQueryList(false);
    }),
  });
});

afterEach(() => {
  jest.clearAllMocks();
});

describe('useSystemTheme', () => {
  it('returns "light" when prefers-color-scheme: dark does not match', () => {
    currentMatches = false;

    const { result } = renderHook(() => useSystemTheme());

    expect(result.current).toBe('light');
  });

  it('returns "dark" when prefers-color-scheme: dark matches', () => {
    currentMatches = true;

    const { result } = renderHook(() => useSystemTheme());

    expect(result.current).toBe('dark');
  });

  it('subscribes to change events via addEventListener', () => {
    currentMatches = false;

    renderHook(() => useSystemTheme());

    expect(window.matchMedia).toHaveBeenCalledWith('(prefers-color-scheme: dark)');
    // The mock captures addEventListener calls in mediaQueryListeners
    expect(mediaQueryListeners.length).toBeGreaterThan(0);
  });

  it('updates from light to dark when OS preference changes', () => {
    currentMatches = false;

    const { result } = renderHook(() => useSystemTheme());

    expect(result.current).toBe('light');

    act(() => {
      mediaQueryListeners.forEach((handler) => handler({ matches: true }));
    });

    expect(result.current).toBe('dark');
  });

  it('updates from dark to light when OS preference changes', () => {
    currentMatches = true;

    const { result } = renderHook(() => useSystemTheme());

    expect(result.current).toBe('dark');

    act(() => {
      mediaQueryListeners.forEach((handler) => handler({ matches: false }));
    });

    expect(result.current).toBe('light');
  });
});
