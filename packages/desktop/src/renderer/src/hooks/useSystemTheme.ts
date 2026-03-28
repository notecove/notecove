/**
 * Hook for detecting OS-level color scheme preference.
 *
 * Reads `prefers-color-scheme` media query and listens for changes,
 * enabling the app to respond to OS accessibility settings automatically.
 */

import { useState, useEffect } from 'react';

/**
 * Returns the current OS color scheme preference.
 * Subscribes to changes so the return value updates reactively.
 */
export function useSystemTheme(): 'dark' | 'light' {
  const [systemTheme, setSystemTheme] = useState<'dark' | 'light'>(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    return mediaQuery.matches ? 'dark' : 'light';
  });

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

    const handleChange = (event: MediaQueryListEvent | { matches: boolean }): void => {
      setSystemTheme(event.matches ? 'dark' : 'light');
    };

    mediaQuery.addEventListener('change', handleChange);

    return () => {
      mediaQuery.removeEventListener('change', handleChange);
    };
  }, []);

  return systemTheme;
}
