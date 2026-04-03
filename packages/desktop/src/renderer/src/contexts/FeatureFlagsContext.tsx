/**
 * Feature Flags Context
 *
 * Provides feature flag state to React components.
 * Loads flags on mount and subscribes to changes.
 */

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

interface FeatureFlagsState {
  flags: Record<string, boolean>;
  loading: boolean;
}

interface FeatureFlagsContextValue {
  loading: boolean;
  /** Check if a specific feature flag is enabled */
  isEnabled: (flag: string) => boolean;
  /** Refresh flags from the backend */
  refresh: () => Promise<void>;
}

const defaultState: FeatureFlagsState = {
  flags: {},
  loading: true,
};

const FeatureFlagsContext = createContext<FeatureFlagsContextValue>({
  loading: true,
  isEnabled: () => false,
  refresh: () => Promise.resolve(),
});

export function FeatureFlagsProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<FeatureFlagsState>(defaultState);

  const loadFlags = useCallback(async () => {
    try {
      const allFlags = await window.electronAPI.featureFlags.getAll();
      const flags: Record<string, boolean> = {};
      for (const { flag, enabled } of allFlags) {
        flags[flag] = enabled;
      }
      setState({ flags, loading: false });
    } catch (error) {
      console.error('[FeatureFlags] Failed to load flags:', error);
      setState((prev) => ({ ...prev, loading: false }));
    }
  }, []);

  // Load flags on mount
  useEffect(() => {
    void loadFlags();
  }, [loadFlags]);

  // Subscribe to flag changes
  useEffect(() => {
    const unsubscribe = window.electronAPI.featureFlags.onChange(({ flag, enabled }) => {
      setState((prev) => ({
        ...prev,
        flags: { ...prev.flags, [flag]: enabled },
      }));
    });

    return unsubscribe;
  }, []);

  const isEnabled = useCallback(
    (flag: string): boolean => {
      return state.flags[flag] ?? false;
    },
    [state.flags]
  );

  const value: FeatureFlagsContextValue = {
    loading: state.loading,
    isEnabled,
    refresh: loadFlags,
  };

  return <FeatureFlagsContext.Provider value={value}>{children}</FeatureFlagsContext.Provider>;
}

/**
 * Hook to access feature flags
 */
export function useFeatureFlags(): FeatureFlagsContextValue {
  return useContext(FeatureFlagsContext);
}
