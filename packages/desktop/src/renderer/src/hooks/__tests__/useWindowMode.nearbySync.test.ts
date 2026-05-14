/**
 * Tests for useWindowMode — nearbySync window mode detection.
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
  Object.defineProperty(window, 'location', {
    writable: true,
    value: new URL(url.toString()),
  });
}

function clearUrlParams(): void {
  Object.defineProperty(window, 'location', {
    writable: true,
    value: new URL('http://localhost/'),
  });
}

describe('useWindowMode — nearbySync URL param', () => {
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

  it('enables nearbySyncMode when nearbySync=true is set', () => {
    setUrlParams({ nearbySync: 'true' });

    const { result } = renderHook(() => useWindowMode());

    expect(result.current.nearbySyncMode).toBe(true);
  });

  it('returns false nearbySyncMode by default', () => {
    const { result } = renderHook(() => useWindowMode());

    expect(result.current.nearbySyncMode).toBe(false);
  });

  it('sets nearbySyncMode from window:configure IPC event', () => {
    const { result } = renderHook(() => useWindowMode());

    act(() => {
      windowConfigureListener?.({ nearbySync: true }, jest.fn());
    });

    expect(result.current.nearbySyncMode).toBe(true);
  });
});
