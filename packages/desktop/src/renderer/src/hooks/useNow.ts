/**
 * Returns the current time, re-rendering the consumer every `intervalMs`.
 *
 * Relative-time strings (e.g. "2m ago") are normally computed only when a
 * component re-renders for some other reason, so they go stale while a
 * component stays mounted with no new data. Consuming this hook gives such
 * a component a reason to re-render on a clock tick, keeping the string
 * fresh without a remount.
 */

import { useEffect, useState } from 'react';

export function useNow(intervalMs = 30000): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const interval = setInterval(() => {
      setNow(Date.now());
    }, intervalMs);
    return () => clearInterval(interval);
  }, [intervalMs]);

  return now;
}
