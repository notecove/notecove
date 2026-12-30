/**
 * Tests for useNavigationHistory hook.
 *
 * Covers: push/back/forward traversal, dedup, forward-stack clearing on
 * new push, max size cap, isEmpty flag, heading ID capture.
 */

import { renderHook, act } from '@testing-library/react';
import { useNavigationHistory, NavigationEntry } from '../useNavigationHistory';

describe('useNavigationHistory', () => {
  it('starts empty with no navigation possible', () => {
    const { result } = renderHook(() => useNavigationHistory());

    expect(result.current.canGoBack).toBe(false);
    expect(result.current.canGoForward).toBe(false);
    expect(result.current.isEmpty).toBe(true);
  });

  it('push makes isEmpty false', () => {
    const { result } = renderHook(() => useNavigationHistory());

    act(() => {
      result.current.push({ type: 'note', id: 'note-1' });
    });

    expect(result.current.isEmpty).toBe(false);
    expect(result.current.canGoBack).toBe(false); // at position 0, nothing before it
    expect(result.current.canGoForward).toBe(false);
  });

  it('two pushes enables canGoBack', () => {
    const { result } = renderHook(() => useNavigationHistory());

    act(() => {
      result.current.push({ type: 'note', id: 'note-1' });
      result.current.push({ type: 'note', id: 'note-2' });
    });

    expect(result.current.canGoBack).toBe(true);
    expect(result.current.canGoForward).toBe(false);
  });

  it('goBack returns previous entry and enables canGoForward', () => {
    const { result } = renderHook(() => useNavigationHistory());

    act(() => {
      result.current.push({ type: 'note', id: 'note-1' });
      result.current.push({ type: 'note', id: 'note-2' });
    });

    let entry: ReturnType<typeof result.current.goBack> = null;
    act(() => {
      entry = result.current.goBack();
    });

    expect(entry).toEqual({ type: 'note', id: 'note-1' });
    expect(result.current.canGoBack).toBe(false);
    expect(result.current.canGoForward).toBe(true);
  });

  it('goForward returns next entry', () => {
    const { result } = renderHook(() => useNavigationHistory());

    act(() => {
      result.current.push({ type: 'note', id: 'note-1' });
      result.current.push({ type: 'note', id: 'note-2' });
    });

    act(() => {
      result.current.goBack();
    });

    let entry: ReturnType<typeof result.current.goForward> = null;
    act(() => {
      entry = result.current.goForward();
    });

    expect(entry).toEqual({ type: 'note', id: 'note-2' });
    expect(result.current.canGoBack).toBe(true);
    expect(result.current.canGoForward).toBe(false);
  });

  it('goBack returns null when at start', () => {
    const { result } = renderHook(() => useNavigationHistory());

    act(() => {
      result.current.push({ type: 'note', id: 'note-1' });
    });

    let entry: ReturnType<typeof result.current.goBack> = null;
    act(() => {
      entry = result.current.goBack();
    });

    expect(entry).toBeNull();
  });

  it('goForward returns null when at end', () => {
    const { result } = renderHook(() => useNavigationHistory());

    act(() => {
      result.current.push({ type: 'note', id: 'note-1' });
      result.current.push({ type: 'note', id: 'note-2' });
    });

    let entry: ReturnType<typeof result.current.goForward> = null;
    act(() => {
      entry = result.current.goForward();
    });

    expect(entry).toBeNull();
  });

  it('multi-step back/forward traversal', () => {
    const { result } = renderHook(() => useNavigationHistory());

    act(() => {
      result.current.push({ type: 'note', id: 'note-1' });
      result.current.push({ type: 'note', id: 'note-2' });
      result.current.push({ type: 'task', id: 'task-3' });
    });

    // Go back twice
    let e1: ReturnType<typeof result.current.goBack> = null;
    let e2: ReturnType<typeof result.current.goBack> = null;
    act(() => {
      e1 = result.current.goBack();
      e2 = result.current.goBack();
    });

    expect(e1).toEqual({ type: 'note', id: 'note-2' });
    expect(e2).toEqual({ type: 'note', id: 'note-1' });
    expect(result.current.canGoBack).toBe(false);
    expect(result.current.canGoForward).toBe(true);

    // Go forward once
    let e3: ReturnType<typeof result.current.goForward> = null;
    act(() => {
      e3 = result.current.goForward();
    });
    expect(e3).toEqual({ type: 'note', id: 'note-2' });
    expect(result.current.canGoBack).toBe(true);
    expect(result.current.canGoForward).toBe(true);
  });

  it('new push while not at end clears forward portion of stack', () => {
    const { result } = renderHook(() => useNavigationHistory());

    act(() => {
      result.current.push({ type: 'note', id: 'note-1' });
      result.current.push({ type: 'note', id: 'note-2' });
      result.current.push({ type: 'note', id: 'note-3' });
    });

    // Go back to note-1
    act(() => {
      result.current.goBack();
      result.current.goBack();
    });

    // Push a new entry — forward stack (note-2, note-3) should be discarded
    act(() => {
      result.current.push({ type: 'task', id: 'task-new' });
    });

    expect(result.current.canGoBack).toBe(true);
    expect(result.current.canGoForward).toBe(false);

    // Going back should reach note-1, not note-2 or note-3
    let back: ReturnType<typeof result.current.goBack> = null;
    act(() => {
      back = result.current.goBack();
    });
    expect(back).toEqual({ type: 'note', id: 'note-1' });
  });

  it('dedup: pushing identical entry (same type, id) does not add to stack', () => {
    const { result } = renderHook(() => useNavigationHistory());

    act(() => {
      result.current.push({ type: 'note', id: 'note-1' });
      result.current.push({ type: 'note', id: 'note-1' }); // duplicate
    });

    // Still only one entry — can't go back
    expect(result.current.canGoBack).toBe(false);
  });

  it('dedup: same id with different headingId is NOT a duplicate', () => {
    const { result } = renderHook(() => useNavigationHistory());

    act(() => {
      result.current.push({ type: 'note', id: 'note-1', headingId: 'h1' });
      result.current.push({ type: 'note', id: 'note-1', headingId: 'h2' });
    });

    expect(result.current.canGoBack).toBe(true);
  });

  it('dedup: same id with headingId vs no headingId are different entries', () => {
    const { result } = renderHook(() => useNavigationHistory());

    act(() => {
      result.current.push({ type: 'note', id: 'note-1' });
      result.current.push({ type: 'note', id: 'note-1', headingId: 'h1' });
    });

    expect(result.current.canGoBack).toBe(true);
  });

  it('captures headingId in navigation entries', () => {
    const { result } = renderHook(() => useNavigationHistory());

    act(() => {
      result.current.push({ type: 'note', id: 'note-1' });
      result.current.push({ type: 'note', id: 'note-2', headingId: 'heading-abc' });
    });

    let entry: ReturnType<typeof result.current.goBack> = null;
    act(() => {
      entry = result.current.goBack();
    });

    expect(entry).toEqual({ type: 'note', id: 'note-1' });

    // Navigate forward to get back to note-2 with heading
    let forward: ReturnType<typeof result.current.goForward> = null;
    act(() => {
      forward = result.current.goForward();
    });
    expect(forward).toEqual({ type: 'note', id: 'note-2', headingId: 'heading-abc' });
  });

  it('max size: capped at 100 entries (oldest dropped)', () => {
    const { result } = renderHook(() => useNavigationHistory());

    // Push 101 distinct entries — note-0 through note-100
    act(() => {
      for (let i = 0; i < 101; i++) {
        result.current.push({ type: 'note', id: `note-${i}` });
      }
    });

    // Stack now has 100 entries: note-1 through note-100 (note-0 was dropped).
    // currentIndex = 99, so 99 back-steps are available.
    expect(result.current.canGoBack).toBe(true);
    expect(result.current.canGoForward).toBe(false);

    // Go back 99 steps — each in its own act() to flush re-renders.
    // Note: result.current.canGoBack is stale inside a single act(), so we use
    // a fixed loop count rather than a while loop.
    const entries: (NavigationEntry | null)[] = [];
    for (let i = 0; i < 99; i++) {
      let entry: NavigationEntry | null = null;
      act(() => {
        entry = result.current.goBack();
      });
      entries.push(entry);
    }

    // After 99 steps back we should be at the beginning (note-1, oldest remaining)
    expect(result.current.canGoBack).toBe(false);
    expect(entries).toHaveLength(99);
    // The 99th back-step lands on note-1 (note-0 was dropped)
    expect(entries[98]?.id).toBe('note-1');
  });

  it('tasks are tracked alongside notes', () => {
    const { result } = renderHook(() => useNavigationHistory());

    act(() => {
      result.current.push({ type: 'note', id: 'note-1' });
      result.current.push({ type: 'task', id: 'task-1' });
    });

    let entry: ReturnType<typeof result.current.goBack> = null;
    act(() => {
      entry = result.current.goBack();
    });

    expect(entry).toEqual({ type: 'note', id: 'note-1' });
  });

  it('chat channels are tracked alongside notes and tasks (gh#131 bug fix)', () => {
    const { result } = renderHook(() => useNavigationHistory());

    act(() => {
      result.current.push({ type: 'channel', id: 'channel-1' });
      result.current.push({ type: 'task', id: 'task-1' });
    });

    let entry: ReturnType<typeof result.current.goBack> = null;
    act(() => {
      entry = result.current.goBack();
    });

    expect(entry).toEqual({ type: 'channel', id: 'channel-1' });
  });

  describe('reset', () => {
    it('replaces the whole stack with a single entry', () => {
      const { result } = renderHook(() => useNavigationHistory());

      act(() => {
        result.current.push({ type: 'note', id: 'stale-1' });
        result.current.push({ type: 'note', id: 'stale-2' });
        result.current.reset({ type: 'note', id: 'fresh' });
      });

      expect(result.current.isEmpty).toBe(false);
      expect(result.current.canGoBack).toBe(false);
      expect(result.current.canGoForward).toBe(false);
    });

    it('discards forward entries', () => {
      const { result } = renderHook(() => useNavigationHistory());

      act(() => {
        result.current.push({ type: 'note', id: 'a' });
        result.current.push({ type: 'note', id: 'b' });
        result.current.goBack();
        result.current.reset({ type: 'note', id: 'c' });
      });

      expect(result.current.canGoForward).toBe(false);
      expect(result.current.canGoBack).toBe(false);
    });

    it('allows pushing after reset and going back to the reset entry', () => {
      const { result } = renderHook(() => useNavigationHistory());

      act(() => {
        result.current.push({ type: 'note', id: 'stale' });
        result.current.reset({ type: 'note', id: 'fresh' });
        result.current.push({ type: 'task', id: 'task-1' });
      });

      let entry: NavigationEntry | null = null;
      act(() => {
        entry = result.current.goBack();
      });

      expect(entry).toEqual({ type: 'note', id: 'fresh' });
      expect(result.current.canGoBack).toBe(false);
    });
  });
});
