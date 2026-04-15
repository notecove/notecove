/**
 * EntitlementsContext
 *
 * Renderer-side context for license entitlements. Loads license status from
 * the main process on mount, exposes `isEntitled(feature)`, and listens for
 * `license:changed` events to stay in sync.
 */

import React, { createContext, useContext, useEffect, useState } from 'react';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface LicenseStatus {
  active: boolean;
  email?: string;
  features?: string[];
  licenseType?: string;
  expiresAt?: number | null;
}

interface EntitlementsContextValue {
  loading: boolean;
  isEntitled: (feature: string) => boolean;
}

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

const EntitlementsContext = createContext<EntitlementsContextValue>({
  loading: true,
  isEntitled: () => false,
});

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

export function EntitlementsProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<LicenseStatus | null>(null);

  useEffect(() => {
    // Load initial status
    void window.electronAPI.license.getStatus().then((s) => {
      setStatus(s);
      setLoading(false);
    });

    // Subscribe to changes from main process
    const unsubscribe = window.electronAPI.license.onChanged((s: LicenseStatus) => {
      setStatus(s);
    });

    return unsubscribe;
  }, []);

  function isEntitled(feature: string): boolean {
    if (!status?.active) return false;
    return status.features?.includes(feature) ?? false;
  }

  return (
    <EntitlementsContext.Provider value={{ loading, isEntitled }}>
      {children}
    </EntitlementsContext.Provider>
  );
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useEntitlements(): EntitlementsContextValue {
  return useContext(EntitlementsContext);
}
