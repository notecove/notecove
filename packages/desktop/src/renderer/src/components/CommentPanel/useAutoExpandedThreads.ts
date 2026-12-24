/**
 * useAutoExpandedThreads Hook
 *
 * Tracks which comment threads have their replies expanded. A thread expands
 * whenever its reply count rises above what we last saw for it — on first load
 * (existing replies), after the user replies, or when a reply arrives via sync
 * or CLI — so new content never looks like it vanished. Users can still collapse
 * a thread manually; it stays collapsed until another reply arrives.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

interface ThreadWithReplies {
  id: string;
  replies: readonly unknown[];
}

export function useAutoExpandedThreads(threads: readonly ThreadWithReplies[]) {
  const [expandedThreads, setExpandedThreads] = useState<Set<string>>(new Set());
  const seenReplyCounts = useRef(new Map<string, number>());

  useEffect(() => {
    const grown = threads.filter(
      (t) => t.replies.length > (seenReplyCounts.current.get(t.id) ?? 0)
    );
    for (const t of threads) {
      seenReplyCounts.current.set(t.id, t.replies.length);
    }
    if (grown.length > 0) {
      setExpandedThreads((prev) => new Set([...prev, ...grown.map((t) => t.id)]));
    }
  }, [threads]);

  const toggleExpanded = useCallback((threadId: string) => {
    setExpandedThreads((prev) => {
      const next = new Set(prev);
      if (next.has(threadId)) {
        next.delete(threadId);
      } else {
        next.add(threadId);
      }
      return next;
    });
  }, []);

  return { expandedThreads, toggleExpanded };
}
