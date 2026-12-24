/**
 * useNotificationRules Hook
 *
 * Fetches notification rules for a project and subscribes to live updates.
 */

import { useState, useEffect, useCallback } from 'react';
import type { NotificationRule } from '../../../main/database/notification-rule-repository';

export function useNotificationRules(projectId: string | null) {
  const [rules, setRules] = useState<NotificationRule[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!projectId) {
      setRules([]);
      return;
    }
    setLoading(true);
    try {
      const data = await window.electronAPI.notificationRule.listByProject(projectId);
      setRules(data);
    } catch (err) {
      console.error('[useNotificationRules] Failed to load notification rules:', err);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void load();

    if (!projectId) {
      return;
    }
    const cleanup = window.electronAPI.notificationRule.onUpdated((data) => {
      if (data.projectId === projectId) {
        void load();
      }
    });

    return cleanup;
  }, [projectId, load]);

  return { rules, loading, refetch: load };
}
