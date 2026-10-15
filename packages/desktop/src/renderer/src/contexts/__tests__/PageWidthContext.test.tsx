/**
 * PageWidthContext tests: per-item wide page mode with a global default.
 */

import React from 'react';
import { renderHook, act, waitFor } from '@testing-library/react';
import { PageWidthProvider, usePageWidth } from '../PageWidthContext';

type ChangedPayload = { itemId: string | null; width: 'normal' | 'wide' };

describe('PageWidthContext', () => {
  let store: Record<string, string>;
  let changedListener: ((payload: ChangedPayload) => void) | null;
  let setItem: jest.Mock;
  let setDefault: jest.Mock;

  beforeEach(() => {
    store = {};
    changedListener = null;
    setItem = jest.fn().mockResolvedValue(undefined);
    setDefault = jest.fn().mockResolvedValue(undefined);
    (window as unknown as { electronAPI: unknown }).electronAPI = {
      appState: {
        get: jest.fn((key: string) => Promise.resolve(store[key] ?? null)),
      },
      pageWidth: {
        setItem,
        setDefault,
        onChanged: jest.fn((cb: (payload: ChangedPayload) => void) => {
          changedListener = cb;
          return () => {
            changedListener = null;
          };
        }),
      },
    };
  });

  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <PageWidthProvider>{children}</PageWidthProvider>
  );

  it('is normal width when nothing is stored', async () => {
    const { result } = renderHook(() => usePageWidth('note-1'), { wrapper });
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
    expect(result.current.isWide).toBe(false);
  });

  it('follows the default setting when there is no per-item override', async () => {
    store['pageWidthDefault'] = 'wide';
    const { result } = renderHook(() => usePageWidth('note-1'), { wrapper });
    await waitFor(() => {
      expect(result.current.isWide).toBe(true);
    });
  });

  it('per-item override beats the default', async () => {
    store['pageWidthDefault'] = 'wide';
    store['pageWidth:note-1'] = 'normal';
    const { result } = renderHook(() => usePageWidth('note-1'), { wrapper });
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
    expect(result.current.isWide).toBe(false);
  });

  it('toggle writes the opposite width for that item', async () => {
    const { result } = renderHook(() => usePageWidth('note-1'), { wrapper });
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    await act(async () => {
      await result.current.toggle();
    });

    expect(setItem).toHaveBeenCalledWith('note-1', 'wide');
    expect(result.current.isWide).toBe(true);
  });

  it('updates when another window changes this item', async () => {
    const { result } = renderHook(() => usePageWidth('note-1'), { wrapper });
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    act(() => {
      changedListener?.({ itemId: 'note-1', width: 'wide' });
    });
    expect(result.current.isWide).toBe(true);
  });

  it('ignores changes for other items', async () => {
    const { result } = renderHook(() => usePageWidth('note-1'), { wrapper });
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    act(() => {
      changedListener?.({ itemId: 'note-2', width: 'wide' });
    });
    expect(result.current.isWide).toBe(false);
  });

  it('updates items without an override when the default changes', async () => {
    const { result } = renderHook(() => usePageWidth('note-1'), { wrapper });
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    act(() => {
      changedListener?.({ itemId: null, width: 'wide' });
    });
    expect(result.current.isWide).toBe(true);
  });

  it('reloads when the item id changes', async () => {
    store['pageWidth:note-2'] = 'wide';
    const { result, rerender } = renderHook(({ id }) => usePageWidth(id), {
      wrapper,
      initialProps: { id: 'note-1' },
    });
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
    expect(result.current.isWide).toBe(false);

    rerender({ id: 'note-2' });
    await waitFor(() => {
      expect(result.current.isWide).toBe(true);
    });
  });
});
