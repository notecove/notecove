/**
 * Tests for useNow hook.
 *
 * useNow() returns the current time and re-renders its consumer on an
 * interval, so relative-time strings (e.g. "2m ago") don't go stale while
 * a component stays mounted with no other reason to re-render.
 */

import { renderHook, act } from '@testing-library/react';
import { useNow } from '../useNow';

describe('useNow', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2024-01-01T00:00:00.000Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns the current time on initial render', () => {
    const { result } = renderHook(() => useNow());
    expect(result.current).toBe(new Date('2024-01-01T00:00:00.000Z').getTime());
  });

  it('does not change before the interval elapses', () => {
    const { result } = renderHook(() => useNow(30000));
    const initial = result.current;

    act(() => {
      jest.advanceTimersByTime(29999);
    });

    expect(result.current).toBe(initial);
  });

  it('updates to the current time once the interval elapses', () => {
    const { result } = renderHook(() => useNow(30000));
    const initial = result.current;

    act(() => {
      jest.advanceTimersByTime(30000);
    });

    expect(result.current).not.toBe(initial);
    expect(result.current).toBe(new Date('2024-01-01T00:00:30.000Z').getTime());
  });

  it('defaults to a 30 second interval when none is given', () => {
    const { result } = renderHook(() => useNow());
    const initial = result.current;

    act(() => {
      jest.advanceTimersByTime(30000);
    });

    expect(result.current).not.toBe(initial);
  });

  it('clears the interval on unmount', () => {
    const clearIntervalSpy = jest.spyOn(global, 'clearInterval');
    const { unmount } = renderHook(() => useNow(30000));

    unmount();

    expect(clearIntervalSpy).toHaveBeenCalled();
    clearIntervalSpy.mockRestore();
  });
});
