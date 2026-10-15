/**
 * Page Width Context
 *
 * Wide page mode: each note/task can be shown at the normal capped width or
 * at full pane width. Items without a stored choice follow the default page
 * width setting. Everything is local-only (app_state), not synced.
 */

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { isElectron } from '../utils/platform';
import {
  type PageWidth,
  DEFAULT_PAGE_WIDTH,
  isValidPageWidth,
  pageWidthStateKey,
  resolvePageWidth,
} from '@notecove/shared';

/** itemId → stored override (null = loaded, no override). Absent key = not loaded yet. */
type OverrideMap = Record<string, PageWidth | null>;

interface PageWidthContextValue {
  defaultWidth: PageWidth;
  defaultLoading: boolean;
  setDefaultWidth: (width: PageWidth) => Promise<void>;
  overrides: OverrideMap;
  loadItem: (itemId: string) => Promise<void>;
  setItemWidth: (itemId: string, width: PageWidth) => Promise<void>;
}

const PageWidthContext = createContext<PageWidthContextValue>({
  defaultWidth: DEFAULT_PAGE_WIDTH,
  defaultLoading: true,
  setDefaultWidth: async () => {},
  overrides: {},
  loadItem: async () => {},
  setItemWidth: async () => {},
});

export const PageWidthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [defaultWidth, setDefaultWidthState] = useState<PageWidth>(DEFAULT_PAGE_WIDTH);
  const [defaultLoading, setDefaultLoading] = useState(true);
  const [overrides, setOverrides] = useState<OverrideMap>({});

  useEffect(() => {
    if (!isElectron()) {
      setDefaultLoading(false);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const stored = await window.electronAPI.appState.get('pageWidthDefault');
        if (!cancelled && isValidPageWidth(stored)) {
          setDefaultWidthState(stored);
        }
      } catch (err) {
        console.error('Failed to load default page width:', err);
      } finally {
        if (!cancelled) setDefaultLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Listen for broadcasts (this window and others)
  useEffect(() => {
    if (!isElectron()) return;
    return window.electronAPI.pageWidth.onChanged(({ itemId, width }) => {
      if (!isValidPageWidth(width)) return;
      if (itemId === null) {
        setDefaultWidthState(width);
      } else {
        setOverrides((prev) => ({ ...prev, [itemId]: width }));
      }
    });
  }, []);

  const loadItem = useCallback(async (itemId: string): Promise<void> => {
    let stored: string | null = null;
    if (isElectron()) {
      try {
        stored = await window.electronAPI.appState.get(pageWidthStateKey(itemId));
      } catch (err) {
        console.error('Failed to load page width:', err);
      }
    }
    // A broadcast may have landed while loading; don't clobber it
    setOverrides((prev) =>
      itemId in prev ? prev : { ...prev, [itemId]: isValidPageWidth(stored) ? stored : null }
    );
  }, []);

  const setItemWidth = useCallback(async (itemId: string, width: PageWidth): Promise<void> => {
    setOverrides((prev) => ({ ...prev, [itemId]: width }));
    if (!isElectron()) return;
    try {
      await window.electronAPI.pageWidth.setItem(itemId, width);
    } catch (err) {
      console.error('Failed to save page width:', err);
    }
  }, []);

  const setDefaultWidth = useCallback(async (width: PageWidth): Promise<void> => {
    setDefaultWidthState(width);
    if (!isElectron()) return;
    try {
      await window.electronAPI.pageWidth.setDefault(width);
    } catch (err) {
      console.error('Failed to save default page width:', err);
    }
  }, []);

  const value = useMemo(
    () => ({ defaultWidth, defaultLoading, setDefaultWidth, overrides, loadItem, setItemWidth }),
    [defaultWidth, defaultLoading, setDefaultWidth, overrides, loadItem, setItemWidth]
  );

  return <PageWidthContext.Provider value={value}>{children}</PageWidthContext.Provider>;
};

/** Access the default page width setting (used by Settings → Appearance). */
export function useDefaultPageWidth(): {
  defaultWidth: PageWidth;
  setDefaultWidth: (width: PageWidth) => Promise<void>;
  isLoading: boolean;
} {
  const { defaultWidth, setDefaultWidth, defaultLoading } = useContext(PageWidthContext);
  return { defaultWidth, setDefaultWidth, isLoading: defaultLoading };
}

/** Page width state for one note or task. A null id follows the default width. */
export function usePageWidth(itemId: string | null): {
  isWide: boolean;
  isLoading: boolean;
  toggle: () => Promise<void>;
} {
  const { defaultWidth, defaultLoading, overrides, loadItem, setItemWidth } =
    useContext(PageWidthContext);

  const loaded = itemId === null || itemId in overrides;
  useEffect(() => {
    if (itemId !== null && !loaded) void loadItem(itemId);
  }, [itemId, loaded, loadItem]);

  const override = itemId === null ? null : overrides[itemId];
  const isWide = resolvePageWidth(override, defaultWidth) === 'wide';

  const toggle = useCallback(async (): Promise<void> => {
    if (itemId === null) return;
    await setItemWidth(itemId, isWide ? 'normal' : 'wide');
  }, [itemId, isWide, setItemWidth]);

  return { isWide, isLoading: !loaded || defaultLoading, toggle };
}
