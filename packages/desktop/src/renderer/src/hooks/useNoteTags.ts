/**
 * useNoteTags Hook
 *
 * Bulk-fetches tags for a set of note/task IDs via the tag:getForNotes IPC call.
 * Re-fetches when noteIds change or when notes are updated (tags change via content edits).
 */

import { useState, useEffect, useRef, useCallback } from 'react';

interface Tag {
  id: string;
  name: string;
}

/**
 * Fetches tags for the given note IDs and returns a map of noteId → Tag[].
 * Automatically refreshes when note:updated or note:title-updated events fire.
 */
export function useNoteTags(noteIds: string[]): Record<string, Tag[]> {
  const [tagsMap, setTagsMap] = useState<Record<string, Tag[]>>({});
  const prevIdsRef = useRef<string>('');

  const fetchTags = useCallback(async (ids: string[]) => {
    if (ids.length === 0) {
      setTagsMap({});
      return;
    }
    try {
      const result = await window.electronAPI.tag.getForNotes(ids);
      setTagsMap(result);
    } catch (err) {
      console.error('[useNoteTags] Failed to fetch tags:', err);
    }
  }, []);

  // Fetch when noteIds change (compare serialized to avoid reference issues)
  useEffect(() => {
    const key = noteIds.join(',');
    if (key === prevIdsRef.current) return;
    prevIdsRef.current = key;
    void fetchTags(noteIds);
  }, [noteIds, fetchTags]);

  // Re-fetch on note updates (tags change when content is edited)
  useEffect(() => {
    const unsubUpdated = window.electronAPI.note.onUpdated(() => {
      if (prevIdsRef.current) {
        void fetchTags(prevIdsRef.current.split(','));
      }
    });
    const unsubTitleUpdated = window.electronAPI.note.onTitleUpdated(() => {
      if (prevIdsRef.current) {
        void fetchTags(prevIdsRef.current.split(','));
      }
    });
    const unsubExternal = window.electronAPI.note.onExternalUpdate(() => {
      if (prevIdsRef.current) {
        void fetchTags(prevIdsRef.current.split(','));
      }
    });

    return () => {
      unsubUpdated();
      unsubTitleUpdated();
      unsubExternal();
    };
  }, [fetchTags]);

  return tagsMap;
}
