/**
 * useChatChannels Hook
 *
 * Fetches chat channels for the current SD and subscribes to live updates
 * (gh#131 Phase 4). Modeled on useSmartFolders.ts.
 */

import { useState, useEffect } from 'react';
import type { ChatChannelResponse } from '../types/electron';

export function useChatChannels(sdId: string | null | undefined) {
  const [channels, setChannels] = useState<ChatChannelResponse[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!sdId) {
      setChannels([]);
      setLoading(false);
      setError(null);
      return;
    }

    let isActive = true;

    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await window.electronAPI.chatChannel.list(sdId);
        if (isActive) {
          const active = data
            .filter((c) => !c.deleted)
            .sort((a, b) => a.name.localeCompare(b.name));
          setChannels(active);
        }
      } catch (err) {
        console.error('[useChatChannels] Failed to load chat channels:', err);
        if (isActive) {
          setError(err instanceof Error ? err : new Error('Failed to load chat channels'));
        }
      } finally {
        if (isActive) {
          setLoading(false);
        }
      }
    };

    void load();

    const cleanupCreated = window.electronAPI.chatChannel.onCreated((_channelId, createdSdId) => {
      if (isActive && createdSdId === sdId) void load();
    });
    const cleanupPermanentDeleted = window.electronAPI.chatChannel.onPermanentDeleted(() => {
      if (isActive) void load();
    });

    return () => {
      isActive = false;
      cleanupCreated();
      cleanupPermanentDeleted();
    };
  }, [sdId]);

  return { channels, loading, error };
}
