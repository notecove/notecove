/**
 * Tests for useWindowMode — attachmentsBrowser window mode detection.
 */

import { renderHook, act } from '@testing-library/react';
import { useWindowMode } from '../useWindowMode';

let windowConfigureListener: ((config: Record<string, unknown>, ack: () => void) => void) | null =
  null;

const mockOnWindowConfigure = jest.fn().mockImplementation((cb) => {
  windowConfigureListener = cb;
  return () => {
    windowConfigureListener = null;
  };
});

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    window: {
      onWindowConfigure: mockOnWindowConfigure,
    },
  },
});

function setUrlParams(params: Record<string, string>): void {
  const url = new URL('http://localhost/');
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  window.history.pushState(null, '', url.search || '/');
}

function clearUrlParams(): void {
  window.history.pushState(null, '', '/');
}

describe('useWindowMode — attachmentsBrowser URL param', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearUrlParams();
    windowConfigureListener = null;
    mockOnWindowConfigure.mockImplementation((cb) => {
      windowConfigureListener = cb;
      return () => {
        windowConfigureListener = null;
      };
    });
  });

  it('enables attachmentsBrowserMode when attachmentsBrowser=true is set', () => {
    setUrlParams({ attachmentsBrowser: 'true' });

    const { result } = renderHook(() => useWindowMode());

    expect(result.current.attachmentsBrowserMode).toBe(true);
  });

  it('returns false attachmentsBrowserMode by default', () => {
    const { result } = renderHook(() => useWindowMode());

    expect(result.current.attachmentsBrowserMode).toBe(false);
  });

  it('sets attachmentsBrowserMode from window:configure IPC event', () => {
    const { result } = renderHook(() => useWindowMode());

    act(() => {
      windowConfigureListener?.({ attachmentsBrowser: true }, jest.fn());
    });

    expect(result.current.attachmentsBrowserMode).toBe(true);
  });
});
