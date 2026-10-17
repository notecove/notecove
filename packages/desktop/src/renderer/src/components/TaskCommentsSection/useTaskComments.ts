/**
 * useTaskComments Hook
 *
 * Fetches and manages comments for a task.
 * Uses the existing comment API with taskId as the identifier.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import type { CommentThread, CommentReply, CommentReaction } from '@notecove/shared/comments';

export interface ThreadWithDetails extends CommentThread {
  replies: CommentReply[];
  reactions: CommentReaction[];
}

interface UserProfile {
  profileId: string;
  username: string;
  handle: string;
}

export function useTaskComments(taskId: string | null) {
  const [threads, setThreads] = useState<ThreadWithDetails[]>([]);
  const [loading, setLoading] = useState(false);
  const hasLoadedRef = useRef(false);
  const [error, setError] = useState<Error | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);

  // Fetch current user profile
  useEffect(() => {
    window.electronAPI.user
      .getCurrentProfile()
      .then((profile) => {
        setUserProfile(profile);
      })
      .catch((err) => {
        console.error('[useTaskComments] Failed to get user profile:', err);
        setUserProfile({
          profileId: 'unknown',
          username: 'Anonymous',
          handle: '@anonymous',
        });
      });

    const unsubscribe = window.electronAPI.user.onProfileChanged((profile) => {
      setUserProfile(profile);
    });

    return unsubscribe;
  }, []);

  // Load threads
  const loadThreads = useCallback(async () => {
    if (!taskId) {
      setThreads([]);
      setLoading(false);
      return;
    }

    try {
      // Spinner only for the first load: replacing the list with a spinner on a
      // refresh would unmount composers and lose in-progress drafts
      if (!hasLoadedRef.current) setLoading(true);
      setError(null);

      const fetchedThreads = await window.electronAPI.comment.getThreads(taskId);

      // Load replies and reactions for each thread
      const threadsWithDetails: ThreadWithDetails[] = await Promise.all(
        fetchedThreads.map(async (thread) => {
          const [replies, reactions] = await Promise.all([
            window.electronAPI.comment.getReplies(taskId, thread.id),
            window.electronAPI.comment.getReactions(taskId, thread.id),
          ]);
          return {
            ...thread,
            replies,
            reactions,
          };
        })
      );

      // Sort by creation time (newest first for task discussions)
      threadsWithDetails.sort((a, b) => b.created - a.created);

      setThreads(threadsWithDetails);
      hasLoadedRef.current = true;
    } catch (err) {
      console.error('[useTaskComments] Failed to load threads:', err);
      setError(err instanceof Error ? err : new Error('Failed to load comments'));
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  // Initial load and event subscriptions
  useEffect(() => {
    hasLoadedRef.current = false;
    void loadThreads();

    if (!taskId) return;

    // Subscribe to comment events
    const unsubscribeThreadAdded = window.electronAPI.comment.onThreadAdded((eventId) => {
      if (eventId === taskId) void loadThreads();
    });

    const unsubscribeThreadUpdated = window.electronAPI.comment.onThreadUpdated((eventId) => {
      if (eventId === taskId) void loadThreads();
    });

    const unsubscribeThreadDeleted = window.electronAPI.comment.onThreadDeleted((eventId) => {
      if (eventId === taskId) void loadThreads();
    });

    const unsubscribeReplyAdded = window.electronAPI.comment.onReplyAdded((eventId) => {
      if (eventId === taskId) void loadThreads();
    });

    const unsubscribeReplyUpdated = window.electronAPI.comment.onReplyUpdated((eventId) => {
      if (eventId === taskId) void loadThreads();
    });

    const unsubscribeReplyDeleted = window.electronAPI.comment.onReplyDeleted((eventId) => {
      if (eventId === taskId) void loadThreads();
    });

    const unsubscribeReactionAdded = window.electronAPI.comment.onReactionAdded((eventId) => {
      if (eventId === taskId) void loadThreads();
    });

    const unsubscribeReactionRemoved = window.electronAPI.comment.onReactionRemoved((eventId) => {
      if (eventId === taskId) void loadThreads();
    });

    return () => {
      unsubscribeThreadAdded();
      unsubscribeThreadUpdated();
      unsubscribeThreadDeleted();
      unsubscribeReplyAdded();
      unsubscribeReplyUpdated();
      unsubscribeReplyDeleted();
      unsubscribeReactionAdded();
      unsubscribeReactionRemoved();
    };
  }, [taskId, loadThreads]);

  // Add a new comment (document-level, no anchor)
  const addComment = useCallback(
    async (contentJson: string) => {
      if (!taskId || !userProfile || !contentJson) return;

      try {
        await window.electronAPI.comment.addThread(taskId, {
          noteId: taskId, // Using taskId as noteId
          anchorStart: new Uint8Array(0), // Document-level - no anchor
          anchorEnd: new Uint8Array(0),
          originalText: '', // No original text for document-level comments
          authorId: userProfile.profileId,
          authorName: userProfile.username || 'Anonymous',
          authorHandle: userProfile.handle || '@anonymous',
          // New comments are rich-only: readers use commentPlainText
          content: '',
          contentJson,
          created: Date.now(),
          modified: Date.now(),
          resolved: false,
        });
        void loadThreads();
      } catch (err) {
        console.error('[useTaskComments] Failed to add comment:', err);
        throw err;
      }
    },
    [taskId, userProfile, loadThreads]
  );

  // Add a reply to a thread
  const addReply = useCallback(
    async (threadId: string, contentJson: string) => {
      if (!taskId || !userProfile || !contentJson) return;

      try {
        await window.electronAPI.comment.addReply(taskId, threadId, {
          threadId,
          authorId: userProfile.profileId,
          authorName: userProfile.username || 'Anonymous',
          authorHandle: userProfile.handle || '@anonymous',
          content: '',
          contentJson,
          created: Date.now(),
          modified: Date.now(),
        });
        void loadThreads();
      } catch (err) {
        console.error('[useTaskComments] Failed to add reply:', err);
        throw err;
      }
    },
    [taskId, userProfile, loadThreads]
  );

  // Update a comment thread
  const updateComment = useCallback(
    async (threadId: string, contentJson: string) => {
      if (!taskId || !contentJson) return;

      try {
        await window.electronAPI.comment.updateThread(taskId, threadId, {
          // Editing converts a legacy comment to rich; contentJson becomes authoritative
          content: '',
          contentJson,
        });
        void loadThreads();
      } catch (err) {
        console.error('[useTaskComments] Failed to update comment:', err);
        throw err;
      }
    },
    [taskId, loadThreads]
  );

  // Delete a comment thread
  const deleteComment = useCallback(
    async (threadId: string) => {
      if (!taskId) return;

      try {
        await window.electronAPI.comment.deleteThread(taskId, threadId);
        void loadThreads();
      } catch (err) {
        console.error('[useTaskComments] Failed to delete comment:', err);
        throw err;
      }
    },
    [taskId, loadThreads]
  );

  // Resolve/unresolve a thread
  const resolveComment = useCallback(
    async (threadId: string, resolved: boolean) => {
      if (!taskId || !userProfile) return;

      try {
        const updates: { resolved: boolean; resolvedBy?: string; resolvedAt?: number } = {
          resolved,
        };
        if (resolved) {
          updates.resolvedBy = userProfile.profileId;
          updates.resolvedAt = Date.now();
        }
        await window.electronAPI.comment.updateThread(taskId, threadId, updates);
        void loadThreads();
      } catch (err) {
        console.error('[useTaskComments] Failed to resolve comment:', err);
        throw err;
      }
    },
    [taskId, userProfile, loadThreads]
  );

  return {
    threads,
    loading,
    error,
    userProfile,
    addComment,
    addReply,
    updateComment,
    deleteComment,
    resolveComment,
    refresh: loadThreads,
  };
}
