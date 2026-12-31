/**
 * useLiveResource Hook
 *
 * Shared load/subscribe/cleanup skeleton behind useChatChannels,
 * useChatThreads, useChatChannel and useSmartFolders: fetch once, re-fetch
 * whenever a caller-supplied IPC event fires, guard state updates against a
 * stale/unmounted effect run, and expose loading/error/reload (gh#131 code
 * review Finding #10). useChatMessages is NOT built on this - its
 * openChannel flow also captures a read-state boundary and marks the
 * channel read before/around the load, which doesn't fit this hook's
 * "just reload" shape.
 */

import {
  useState,
  useEffect,
  useRef,
  useCallback,
  type Dispatch,
  type SetStateAction,
} from 'react';

export interface UseLiveResourceResult<T> {
  data: T;
  setData: Dispatch<SetStateAction<T>>;
  loading: boolean;
  error: Error | null;
  reload: () => Promise<void>;
}

/**
 * `enabled` gates the fetch (e.g. no sdId/channelId yet); when false the
 * hook resets to `emptyValue` instead of fetching.
 *
 * `subscribe` is called once per effect run with the hook's `reload`
 * function and its `setData` setter; it should wire up whatever IPC event
 * listeners this resource cares about (deciding for itself, by comparing
 * event payloads against the values captured in `deps`, whether a given
 * event should trigger a reload) and return their cleanup functions. Most
 * listeners just call `reload()`; `setData` is there for the rare listener
 * (e.g. useSmartFolders' onReordered) that applies a local update in place
 * instead of re-fetching.
 *
 * `fetchFn` and `subscribe` are read through refs that are refreshed every
 * render, so the effect itself only needs to depend on `enabled` and
 * `deps` - the same identifying values (sdId, channelId, profileId, ...)
 * each hook's own effect used to depend on directly.
 */
export function useLiveResource<T>(
  emptyValue: T,
  enabled: boolean,
  fetchFn: () => Promise<T>,
  subscribe: (reload: () => void, setData: Dispatch<SetStateAction<T>>) => Array<() => void>,
  deps: readonly unknown[]
): UseLiveResourceResult<T> {
  const [data, setData] = useState<T>(emptyValue);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const fetchRef = useRef(fetchFn);
  fetchRef.current = fetchFn;
  const subscribeRef = useRef(subscribe);
  subscribeRef.current = subscribe;

  const activeRef = useRef(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchRef.current();
      if (activeRef.current) setData(result);
    } catch (err) {
      if (activeRef.current) {
        setError(err instanceof Error ? err : new Error('Failed to load'));
      }
    } finally {
      if (activeRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    activeRef.current = true;

    if (!enabled) {
      setData(emptyValue);
      setLoading(false);
      setError(null);
      return;
    }

    void load();

    const guardedSetData: Dispatch<SetStateAction<T>> = (value) => {
      if (activeRef.current) setData(value);
    };

    const cleanups = subscribeRef.current(() => {
      if (activeRef.current) void load();
    }, guardedSetData);

    return () => {
      activeRef.current = false;
      cleanups.forEach((cleanup) => cleanup());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fetchFn/subscribe read via refs above; deps carries the real identity (sdId/channelId/etc.)
  }, [enabled, load, ...deps]);

  return { data, setData, loading, error, reload: load };
}
