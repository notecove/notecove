/**
 * useAllTagNames Hook
 *
 * Loads the names of every hashtag (via tag:getAll) while `enabled` is true.
 * Used by the filter editors, which offer tags as checkboxes.
 */

import { useEffect, useState } from 'react';

export function useAllTagNames(enabled: boolean): string[] {
  const [tags, setTags] = useState<string[]>([]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const load = async (): Promise<void> => {
      try {
        const all = await window.electronAPI.tag.getAll();
        if (active) setTags(all.map((t) => t.name));
      } catch {
        // Tags are optional in the filter editors
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [enabled]);

  return tags;
}
