/**
 * Task Hooks
 *
 * React hooks for fetching and managing task data.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import type {
  TaskCache,
  TaskFilter,
  StateConfig,
  TypeConfig,
  ProjectCache,
} from '../types/electron';
import { generateBase32Id } from '@shared/utils/id-generation';

/**
 * Hook to fetch a single task by ID
 */
export function useTask(taskId: string | null) {
  const [task, setTask] = useState<TaskCache | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!taskId) {
      setTask(null);
      setLoading(false);
      setError(null);
      return;
    }

    let isActive = true;

    const loadTask = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await window.electronAPI.task.get(taskId);
        if (isActive) {
          setTask(data);
        }
      } catch (err) {
        console.error(`[useTask] Failed to load task ${taskId}:`, err);
        if (isActive) {
          setError(err instanceof Error ? err : new Error('Failed to load task'));
        }
      } finally {
        if (isActive) {
          setLoading(false);
        }
      }
    };

    void loadTask();

    // Subscribe to task updates
    const cleanupUpdated = window.electronAPI.task.onUpdated((data) => {
      // Guard against undefined task data
      if (!data || !data.task || !data.task.id) {
        console.warn('[useTask] Received onUpdated event with invalid task data:', data);
        return;
      }
      console.log(
        `[useTask] Received task:updated for ${data.task.id.substring(0, 8)}..., watching ${taskId?.substring(0, 8)}..., match: ${data.task.id === taskId}, active: ${isActive}`
      );
      if (data.task.id === taskId && isActive) {
        console.log(`[useTask] Updating task ${taskId.substring(0, 8)}...`);
        setTask(data.task);
      }
    });

    // Subscribe to sync updates (task modified by remote device)
    const cleanupSynced = window.electronAPI.task.onSynced((data) => {
      if (data.task.id === taskId && isActive) {
        setTask(data.task);
      }
    });

    // Subscribe to task deletions
    const cleanupDeleted = window.electronAPI.task.onDeleted((data) => {
      if (data.taskId === taskId && isActive) {
        setTask(null);
      }
    });

    // Subscribe to pin changes
    const cleanupPinned = window.electronAPI.task.onPinned(
      (data: { taskId: string; pinned: boolean }) => {
        if (data.taskId === taskId && isActive) {
          setTask((prev: TaskCache | null) => (prev ? { ...prev, pinned: data.pinned } : prev));
        }
      }
    );

    return () => {
      isActive = false;
      cleanupUpdated();
      cleanupSynced();
      cleanupDeleted();
      cleanupPinned();
    };
  }, [taskId]);

  const refresh = useCallback(async () => {
    if (!taskId) return;
    try {
      const data = await window.electronAPI.task.get(taskId);
      setTask(data);
    } catch (err) {
      console.error(`[useTask] Failed to refresh task ${taskId}:`, err);
    }
  }, [taskId]);

  return { task, loading, error, refresh };
}

/**
 * Hook to fetch tasks in a folder
 */
export function useFolderTasks(
  folderId: string | null,
  tagFilter?: { includeTagIds?: string[]; excludeTagIds?: string[] }
) {
  const [tasks, setTasks] = useState<TaskCache[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [refreshCounter, setRefreshCounter] = useState(0);

  // Serialize tagFilter for dependency tracking
  const tagFilterKey = JSON.stringify(tagFilter ?? null);

  // Store current tagFilter in a ref for use in refresh callback
  const tagFilterRef = useRef(tagFilter);
  tagFilterRef.current = tagFilter;

  const refresh = useCallback(() => {
    setRefreshCounter((prev) => prev + 1);
  }, []);

  useEffect(() => {
    if (!folderId) {
      setTasks([]);
      setLoading(false);
      setError(null);
      return;
    }

    let isActive = true;

    const loadTasks = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await window.electronAPI.task.list({ folderId, tagFilter });
        if (isActive) {
          setTasks(data);
        }
      } catch (err) {
        console.error(`[useFolderTasks] Failed to load tasks for folder ${folderId}:`, err);
        if (isActive) {
          setError(err instanceof Error ? err : new Error('Failed to load tasks'));
        }
      } finally {
        if (isActive) {
          setLoading(false);
        }
      }
    };

    void loadTasks();

    // Subscribe to task events to keep list updated
    const cleanupCreated = window.electronAPI.task.onCreated((data) => {
      if (data.folderId === folderId && isActive && data.task) {
        setTasks((prev) => [...prev, data.task]);
      }
    });

    const cleanupUpdated = window.electronAPI.task.onUpdated((data) => {
      if (!isActive) return;
      // Guard against undefined task data
      if (!data || !data.task || !data.task.id) {
        console.warn('[useFolderTasks] Received onUpdated event with invalid task data:', data);
        return;
      }
      setTasks((prev) => {
        const index = prev.findIndex((t) => t && t.id === data.task.id);
        if (index >= 0) {
          // Task was in this folder
          if (data.task.folderId === folderId) {
            // Still in this folder - update it
            const newTasks = [...prev];
            newTasks[index] = data.task;
            return newTasks;
          } else {
            // Moved to different folder - remove it
            return prev.filter((t) => t && t.id !== data.task.id);
          }
        } else if (data.task.folderId === folderId) {
          // Task moved to this folder - add it
          return [...prev, data.task];
        }
        return prev;
      });
    });

    const cleanupSynced = window.electronAPI.task.onSynced((data) => {
      if (!isActive) return;
      setTasks((prev) => {
        const index = prev.findIndex((t) => t && t.id === data.task.id);
        if (index >= 0) {
          if (data.task.folderId === folderId) {
            const newTasks = [...prev];
            newTasks[index] = data.task;
            return newTasks;
          } else {
            return prev.filter((t) => t && t.id !== data.task.id);
          }
        } else if (data.task.folderId === folderId) {
          return [...prev, data.task];
        }
        return prev;
      });
    });

    const cleanupDeleted = window.electronAPI.task.onDeleted((data) => {
      if (isActive) {
        setTasks((prev) => prev.filter((t) => t.id !== data.taskId));
      }
    });

    const cleanupPermanentDeleted = window.electronAPI.task.onPermanentDeleted((taskId) => {
      if (isActive) {
        setTasks((prev) => prev.filter((t) => t.id !== taskId));
      }
    });

    const cleanupPinned = window.electronAPI.task.onPinned((data) => {
      if (!isActive) return;
      setTasks((prev) => {
        const updated = prev.map((t) => (t.id === data.taskId ? { ...t, pinned: data.pinned } : t));
        // Re-sort: pinned first, then by modified
        updated.sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return b.modified - a.modified;
        });
        return updated;
      });
    });

    const cleanupStateRemoved = window.electronAPI.project.onStateRemoved(() => {
      if (isActive) void loadTasks();
    });

    const cleanupTypeRemoved = window.electronAPI.project.onTypeRemoved(() => {
      if (isActive) void loadTasks();
    });

    return () => {
      isActive = false;
      cleanupCreated();
      cleanupUpdated();
      cleanupSynced();
      cleanupDeleted();
      cleanupPermanentDeleted();
      cleanupPinned();
      cleanupStateRemoved();
      cleanupTypeRemoved();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folderId, tagFilterKey, refreshCounter]);

  return { tasks, loading, error, refresh };
}

/**
 * Hook to fetch all tasks in a storage directory (for "All Notes/Tasks" view)
 */
export function useAllTasks(
  sdId: string | null,
  tagFilter?: { includeTagIds?: string[]; excludeTagIds?: string[] }
) {
  const [tasks, setTasks] = useState<TaskCache[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  // Serialize tagFilter for dependency tracking
  const tagFilterKey = JSON.stringify(tagFilter ?? null);

  useEffect(() => {
    if (!sdId) {
      setTasks([]);
      setLoading(false);
      setError(null);
      return;
    }

    let isActive = true;

    const loadTasks = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await window.electronAPI.task.list({ sdId, tagFilter });
        if (isActive) {
          setTasks(data);
        }
      } catch (err) {
        console.error(`[useAllTasks] Failed to load tasks for SD ${sdId}:`, err);
        if (isActive) {
          setError(err instanceof Error ? err : new Error('Failed to load tasks'));
        }
      } finally {
        if (isActive) {
          setLoading(false);
        }
      }
    };

    void loadTasks();

    // Subscribe to task events to keep list updated
    const cleanupCreated = window.electronAPI.task.onCreated((data) => {
      // For all tasks view, add any new task in this SD
      if (data.task && data.task.sdId === sdId && isActive) {
        setTasks((prev) => [...prev, data.task]);
      }
    });

    const cleanupUpdated = window.electronAPI.task.onUpdated((data) => {
      if (!isActive) return;
      // Guard against undefined task data (cross-instance sync issue)
      if (!data || !data.task || !data.task.id) {
        console.warn('[useAllTasks] Received onUpdated event with invalid task data:', data);
        return;
      }
      setTasks((prev) => {
        const index = prev.findIndex((t) => t && t.id === data.task.id);
        if (index >= 0) {
          // Update existing task
          const newTasks = [...prev];
          newTasks[index] = data.task;
          return newTasks;
        } else if (data.task.sdId === sdId) {
          // Task appeared in this SD - add it
          return [...prev, data.task];
        }
        return prev;
      });
    });

    const cleanupSynced = window.electronAPI.task.onSynced((data) => {
      if (!isActive) return;
      setTasks((prev) => {
        const index = prev.findIndex((t) => t && t.id === data.task.id);
        if (index >= 0) {
          const newTasks = [...prev];
          newTasks[index] = data.task;
          return newTasks;
        } else if (data.task.sdId === sdId) {
          return [...prev, data.task];
        }
        return prev;
      });
    });

    const cleanupDeleted = window.electronAPI.task.onDeleted((data) => {
      if (isActive) {
        setTasks((prev) => prev.filter((t) => t.id !== data.taskId));
      }
    });

    const cleanupPermanentDeleted = window.electronAPI.task.onPermanentDeleted((taskId) => {
      if (isActive) {
        setTasks((prev) => prev.filter((t) => t.id !== taskId));
      }
    });

    const cleanupPinned = window.electronAPI.task.onPinned((data) => {
      if (!isActive) return;
      setTasks((prev) => {
        const updated = prev.map((t) => (t.id === data.taskId ? { ...t, pinned: data.pinned } : t));
        updated.sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return b.modified - a.modified;
        });
        return updated;
      });
    });

    const cleanupStateRemoved = window.electronAPI.project.onStateRemoved(() => {
      if (isActive) void loadTasks();
    });

    const cleanupTypeRemoved = window.electronAPI.project.onTypeRemoved(() => {
      if (isActive) void loadTasks();
    });

    return () => {
      isActive = false;
      cleanupCreated();
      cleanupUpdated();
      cleanupSynced();
      cleanupDeleted();
      cleanupPermanentDeleted();
      cleanupPinned();
      cleanupStateRemoved();
      cleanupTypeRemoved();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sdId, tagFilterKey]);

  return { tasks, loading, error };
}

/**
 * Hook to fetch tasks in a project
 */
export function useProjectTasks(projectId: string | null, filter?: Partial<TaskFilter>) {
  const [tasks, setTasks] = useState<TaskCache[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!projectId) {
      setTasks([]);
      setLoading(false);
      setError(null);
      return;
    }

    let isActive = true;

    const loadTasks = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await window.electronAPI.task.listByProject(projectId, filter);
        if (isActive) {
          setTasks(data);
        }
      } catch (err) {
        console.error(`[useProjectTasks] Failed to load tasks for project ${projectId}:`, err);
        if (isActive) {
          setError(err instanceof Error ? err : new Error('Failed to load tasks'));
        }
      } finally {
        if (isActive) {
          setLoading(false);
        }
      }
    };

    void loadTasks();

    // Subscribe to task events
    const cleanupCreated = window.electronAPI.task.onCreated((data) => {
      if (data.projectId === projectId && isActive && data.task) {
        setTasks((prev) => [...prev, data.task]);
      }
    });

    const cleanupUpdated = window.electronAPI.task.onUpdated((data) => {
      console.log(
        `[useProjectTasks] Received task:updated for ${data?.task?.id?.substring(0, 8) ?? 'unknown'}, project ${projectId?.substring(0, 8)}..., active: ${isActive}`
      );
      if (!isActive) return;
      // Guard against undefined task data
      if (!data || !data.task || !data.task.id) {
        console.warn('[useProjectTasks] Received onUpdated event with invalid task data:', data);
        return;
      }
      console.log(
        `[useProjectTasks] Processing update for task ${data.task.id.substring(0, 8)}...`
      );
      setTasks((prev) => {
        const index = prev.findIndex((t) => t && t.id === data.task.id);
        if (index >= 0) {
          if (data.task.projectId === projectId) {
            console.log(
              `[useProjectTasks] Updating existing task ${data.task.id.substring(0, 8)}... in project, new listPosition: ${data.task.listPosition}, old listPosition: ${prev[index]?.listPosition}`
            );
            const newTasks = [...prev];
            newTasks[index] = data.task;
            return newTasks;
          } else {
            console.log(
              `[useProjectTasks] Removing task ${data.task.id.substring(0, 8)}... (moved to different project)`
            );
            return prev.filter((t) => t && t.id !== data.task.id);
          }
        } else if (data.task.projectId === projectId) {
          console.log(
            `[useProjectTasks] Adding new task ${data.task.id.substring(0, 8)}... to project`
          );
          return [...prev, data.task];
        }
        console.log(
          `[useProjectTasks] Task ${data.task.id.substring(0, 8)}... not in this project`
        );
        return prev;
      });
    });

    const cleanupSynced = window.electronAPI.task.onSynced((data) => {
      if (!isActive) return;
      setTasks((prev) => {
        const index = prev.findIndex((t) => t && t.id === data.task.id);
        if (index >= 0) {
          if (data.task.projectId === projectId) {
            const newTasks = [...prev];
            newTasks[index] = data.task;
            return newTasks;
          } else {
            return prev.filter((t) => t && t.id !== data.task.id);
          }
        } else if (data.task.projectId === projectId) {
          return [...prev, data.task];
        }
        return prev;
      });
    });

    const cleanupDeleted = window.electronAPI.task.onDeleted((data) => {
      if (isActive) {
        setTasks((prev) => prev.filter((t) => t.id !== data.taskId));
      }
    });

    const cleanupPermanentDeleted = window.electronAPI.task.onPermanentDeleted((taskId) => {
      if (isActive) {
        setTasks((prev) => prev.filter((t) => t.id !== taskId));
      }
    });

    const cleanupPinned = window.electronAPI.task.onPinned((data) => {
      if (!isActive) return;
      setTasks((prev) =>
        prev.map((t) => (t.id === data.taskId ? { ...t, pinned: data.pinned } : t))
      );
    });

    const cleanupStateRemoved = window.electronAPI.project.onStateRemoved((data) => {
      if (isActive && data.projectId === projectId) void loadTasks();
    });

    const cleanupTypeRemoved = window.electronAPI.project.onTypeRemoved((data) => {
      if (isActive && data.projectId === projectId) void loadTasks();
    });

    return () => {
      isActive = false;
      cleanupCreated();
      cleanupUpdated();
      cleanupSynced();
      cleanupDeleted();
      cleanupPermanentDeleted();
      cleanupPinned();
      cleanupStateRemoved();
      cleanupTypeRemoved();
    };
    // Intentionally listing specific filter properties to avoid unnecessary re-fetches
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, filter?.stateId, filter?.typeId, filter?.priority, filter?.deleted]);

  return { tasks, loading, error };
}

/**
 * Hook to search tasks
 */
export function useSearchTasks(query: string, filter?: Partial<TaskFilter>) {
  const [tasks, setTasks] = useState<TaskCache[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!query || query.trim().length < 2) {
      setTasks([]);
      setLoading(false);
      setError(null);
      return;
    }

    let isActive = true;
    let refreshTimeoutId: ReturnType<typeof setTimeout> | null = null;

    const searchTasks = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await window.electronAPI.task.search(query, filter);
        if (isActive) {
          setTasks(data);
        }
      } catch (err) {
        console.error(`[useSearchTasks] Failed to search tasks:`, err);
        if (isActive) {
          setError(err instanceof Error ? err : new Error('Failed to search tasks'));
        }
      } finally {
        if (isActive) {
          setLoading(false);
        }
      }
    };

    // Debounce initial search
    const timeoutId = setTimeout(() => {
      void searchTasks();
    }, 300);

    // Re-execute search when tasks change so results stay fresh.
    // Debounced to avoid a storm of re-searches during bulk sync.
    const debouncedRefresh = () => {
      if (!isActive) return;
      if (refreshTimeoutId !== null) {
        clearTimeout(refreshTimeoutId);
      }
      refreshTimeoutId = setTimeout(() => {
        refreshTimeoutId = null;
        if (isActive) {
          void searchTasks();
        }
      }, 500);
    };

    const cleanupCreated = window.electronAPI.task.onCreated(debouncedRefresh);
    const cleanupUpdated = window.electronAPI.task.onUpdated(debouncedRefresh);
    const cleanupSynced = window.electronAPI.task.onSynced(debouncedRefresh);
    const cleanupDeleted = window.electronAPI.task.onDeleted(debouncedRefresh);
    const cleanupPermanentDeleted = window.electronAPI.task.onPermanentDeleted(debouncedRefresh);
    const cleanupPinned = window.electronAPI.task.onPinned(debouncedRefresh);
    const cleanupStateRemoved = window.electronAPI.project.onStateRemoved(debouncedRefresh);
    const cleanupTypeRemoved = window.electronAPI.project.onTypeRemoved(debouncedRefresh);

    return () => {
      isActive = false;
      clearTimeout(timeoutId);
      if (refreshTimeoutId !== null) {
        clearTimeout(refreshTimeoutId);
      }
      cleanupCreated();
      cleanupUpdated();
      cleanupSynced();
      cleanupDeleted();
      cleanupPermanentDeleted();
      cleanupPinned();
      cleanupStateRemoved();
      cleanupTypeRemoved();
    };
    // Intentionally listing specific filter properties to avoid unnecessary re-fetches
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, filter?.projectId, filter?.stateId, filter?.typeId, filter?.priority]);

  return { tasks, loading, error };
}

/**
 * Hook to get child tasks of a parent task
 */
export function useChildTasks(parentTaskId: string | null) {
  const [children, setChildren] = useState<TaskCache[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!parentTaskId) {
      setChildren([]);
      setLoading(false);
      setError(null);
      return;
    }

    let isActive = true;

    const loadChildren = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await window.electronAPI.task.getChildren(parentTaskId);
        if (isActive) {
          setChildren(data);
        }
      } catch (err) {
        console.error(`[useChildTasks] Failed to load children for ${parentTaskId}:`, err);
        if (isActive) {
          setError(err instanceof Error ? err : new Error('Failed to load children'));
        }
      } finally {
        if (isActive) {
          setLoading(false);
        }
      }
    };

    void loadChildren();

    // Subscribe to updates
    const cleanupCreated = window.electronAPI.task.onCreated((data) => {
      if (!isActive) return;
      if (data.task.parentTaskId === parentTaskId) {
        setChildren((prev) => {
          if (prev.some((t) => t.id === data.task.id)) return prev;
          return [...prev, data.task];
        });
      }
    });

    const cleanupUpdated = window.electronAPI.task.onUpdated((data) => {
      if (!isActive) return;
      setChildren((prev) => {
        const index = prev.findIndex((t) => t.id === data.task.id);
        if (index >= 0) {
          if (data.task.parentTaskId === parentTaskId) {
            const newChildren = [...prev];
            newChildren[index] = data.task;
            return newChildren;
          } else {
            return prev.filter((t) => t.id !== data.task.id);
          }
        } else if (data.task.parentTaskId === parentTaskId) {
          return [...prev, data.task];
        }
        return prev;
      });
    });

    const cleanupSynced = window.electronAPI.task.onSynced((data) => {
      if (!isActive) return;
      setChildren((prev) => {
        const index = prev.findIndex((t) => t.id === data.task.id);
        if (index >= 0) {
          if (data.task.parentTaskId === parentTaskId) {
            const newChildren = [...prev];
            newChildren[index] = data.task;
            return newChildren;
          } else {
            return prev.filter((t) => t.id !== data.task.id);
          }
        } else if (data.task.parentTaskId === parentTaskId) {
          return [...prev, data.task];
        }
        return prev;
      });
    });

    const cleanupStateChanged = window.electronAPI.task.onStateChanged((data) => {
      if (!isActive) return;
      setChildren((prev) => {
        const index = prev.findIndex((t) => t.id === data.task.id);
        if (index >= 0 && data.task.parentTaskId === parentTaskId) {
          const newChildren = [...prev];
          newChildren[index] = data.task;
          return newChildren;
        }
        return prev;
      });
    });

    const cleanupDeleted = window.electronAPI.task.onDeleted((data) => {
      if (isActive) {
        setChildren((prev) => prev.filter((t) => t.id !== data.taskId));
      }
    });

    return () => {
      isActive = false;
      cleanupCreated();
      cleanupUpdated();
      cleanupSynced();
      cleanupStateChanged();
      cleanupDeleted();
    };
  }, [parentTaskId]);

  return { children, loading, error };
}

/**
 * Hook to get blocking tasks (tasks that block this one)
 */
export function useBlockingTasks(taskId: string | null) {
  const [blockers, setBlockers] = useState<TaskCache[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const loadBlockers = useCallback(async () => {
    if (!taskId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await window.electronAPI.task.getBlockers(taskId);
      setBlockers(data);
    } catch (err) {
      console.error(`[useBlockingTasks] Failed to load blockers for ${taskId}:`, err);
      setError(err instanceof Error ? err : new Error('Failed to load blockers'));
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  useEffect(() => {
    if (!taskId) {
      setBlockers([]);
      setLoading(false);
      setError(null);
      return;
    }

    let isActive = true;

    void loadBlockers();

    // Refresh on blocker added/removed
    const cleanupBlockerAdded = window.electronAPI.task.onBlockerAdded((data) => {
      if (data.taskId === taskId && isActive) {
        void loadBlockers();
      }
    });

    const cleanupBlockerRemoved = window.electronAPI.task.onBlockerRemoved((data) => {
      if (data.taskId === taskId && isActive) {
        void loadBlockers();
      }
    });

    // Refresh on task:updated (e.g. sync from another instance updated relationships)
    const cleanupUpdated = window.electronAPI.task.onUpdated((data) => {
      if (data.task.id === taskId && isActive) {
        void loadBlockers();
      }
    });

    return () => {
      isActive = false;
      cleanupBlockerAdded();
      cleanupBlockerRemoved();
      cleanupUpdated();
    };
  }, [taskId, loadBlockers]);

  const addBlocker = useCallback(
    async (blockerTaskId: string) => {
      if (!taskId) return;
      await window.electronAPI.task.addBlocker(taskId, blockerTaskId);
      // Event listener will trigger refresh
    },
    [taskId]
  );

  const removeBlocker = useCallback(
    async (blockerTaskId: string) => {
      if (!taskId) return;
      await window.electronAPI.task.removeBlocker(taskId, blockerTaskId);
      // Event listener will trigger refresh
    },
    [taskId]
  );

  return { blockers, loading, error, addBlocker, removeBlocker };
}

/**
 * Hook to get tasks blocked by this task
 */
export function useBlockedByTasks(taskId: string | null) {
  const [blockedTasks, setBlockedTasks] = useState<TaskCache[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const loadBlockedTasks = useCallback(async () => {
    if (!taskId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await window.electronAPI.task.getBlockedBy(taskId);
      setBlockedTasks(data);
    } catch (err) {
      console.error(`[useBlockedByTasks] Failed to load blocked tasks for ${taskId}:`, err);
      setError(err instanceof Error ? err : new Error('Failed to load blocked tasks'));
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  useEffect(() => {
    if (!taskId) {
      setBlockedTasks([]);
      setLoading(false);
      setError(null);
      return;
    }

    let isActive = true;

    void loadBlockedTasks();

    // Refresh on blocker added/removed (could affect this task's blocked-by list)
    const cleanupBlockerAdded = window.electronAPI.task.onBlockerAdded((data) => {
      if (data.blockerTaskId === taskId && isActive) {
        void loadBlockedTasks();
      }
    });

    const cleanupBlockerRemoved = window.electronAPI.task.onBlockerRemoved((data) => {
      if (data.blockerTaskId === taskId && isActive) {
        void loadBlockedTasks();
      }
    });

    // Refresh on task:updated (e.g. sync from another instance updated relationships)
    const cleanupUpdated = window.electronAPI.task.onUpdated((data) => {
      if (data.task.id === taskId && isActive) {
        void loadBlockedTasks();
      }
    });

    return () => {
      isActive = false;
      cleanupBlockerAdded();
      cleanupBlockerRemoved();
      cleanupUpdated();
    };
  }, [taskId, loadBlockedTasks]);

  // Adding: this task now blocks newTaskId (newTaskId is blocked by taskId)
  const addBlockedBy = useCallback(
    async (newTaskId: string) => {
      if (!taskId) return;
      await window.electronAPI.task.addBlocker(newTaskId, taskId);
      await loadBlockedTasks();
    },
    [taskId, loadBlockedTasks]
  );

  // Removing: this task no longer blocks blockedTaskId
  const removeBlockedBy = useCallback(
    async (blockedTaskId: string) => {
      if (!taskId) return;
      await window.electronAPI.task.removeBlocker(blockedTaskId, taskId);
      await loadBlockedTasks();
    },
    [taskId, loadBlockedTasks]
  );

  return { blockedTasks, loading, error, addBlockedBy, removeBlockedBy };
}

/**
 * Hook to get the parent task of a task
 */
export function useParentTask(taskId: string | null) {
  const [parent, setParent] = useState<TaskCache | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const loadParent = useCallback(async () => {
    if (!taskId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await window.electronAPI.task.getParent(taskId);
      setParent(data);
    } catch (err) {
      console.error(`[useParentTask] Failed to load parent for ${taskId}:`, err);
      setError(err instanceof Error ? err : new Error('Failed to load parent task'));
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  useEffect(() => {
    if (!taskId) {
      setParent(null);
      setLoading(false);
      setError(null);
      return;
    }

    let isActive = true;

    const load = async () => {
      await loadParent();
      if (!isActive) return;
    };

    void load();

    // Refresh on task updated (parent might change)
    const cleanupUpdated = window.electronAPI.task.onUpdated((data) => {
      if (data.task.id === taskId && isActive) {
        void loadParent();
      }
    });

    return () => {
      isActive = false;
      cleanupUpdated();
    };
  }, [taskId, loadParent]);

  return { parent, loading, error };
}

/**
 * Hook to get discovered-from tasks
 */
export function useDiscoveredFromTasks(taskId: string | null) {
  const [discoveredFrom, setDiscoveredFrom] = useState<TaskCache[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const loadDiscoveredFrom = useCallback(async () => {
    if (!taskId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await window.electronAPI.task.getDiscoveredFrom(taskId);
      setDiscoveredFrom(data);
    } catch (err) {
      console.error(`[useDiscoveredFromTasks] Failed to load discovered-from for ${taskId}:`, err);
      setError(err instanceof Error ? err : new Error('Failed to load discovered-from tasks'));
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  useEffect(() => {
    if (!taskId) {
      setDiscoveredFrom([]);
      setLoading(false);
      setError(null);
      return;
    }

    let isActive = true;

    void loadDiscoveredFrom();

    // Refresh when a discovered-from relationship is added to this task
    const cleanupAdded = window.electronAPI.task.onDiscoveredFromAdded((data) => {
      if (data.taskId === taskId && isActive) {
        void loadDiscoveredFrom();
      }
    });

    // Refresh when a discovered-from relationship is removed from this task
    const cleanupRemoved = window.electronAPI.task.onDiscoveredFromRemoved((data) => {
      if (data.taskId === taskId && isActive) {
        void loadDiscoveredFrom();
      }
    });

    // Refresh on task:updated (e.g. sync from another instance updated relationships)
    const cleanupUpdated = window.electronAPI.task.onUpdated((data) => {
      if (data.task.id === taskId && isActive) {
        void loadDiscoveredFrom();
      }
    });

    return () => {
      isActive = false;
      cleanupAdded();
      cleanupRemoved();
      cleanupUpdated();
    };
  }, [taskId, loadDiscoveredFrom]);

  const addDiscoveredFrom = useCallback(
    async (sourceTaskId: string) => {
      if (!taskId) return;
      await window.electronAPI.task.addDiscoveredFrom(taskId, sourceTaskId);
      await loadDiscoveredFrom();
    },
    [taskId, loadDiscoveredFrom]
  );

  const removeDiscoveredFrom = useCallback(
    async (sourceTaskId: string) => {
      if (!taskId) return;
      await window.electronAPI.task.removeDiscoveredFrom(taskId, sourceTaskId);
      await loadDiscoveredFrom();
    },
    [taskId, loadDiscoveredFrom]
  );

  return { discoveredFrom, loading, error, addDiscoveredFrom, removeDiscoveredFrom };
}

/**
 * Hook to get tasks that were discovered from a given task (inverse of useDiscoveredFromTasks).
 * Supports adding/removing from this side of the relationship.
 */
export function useExposedTasks(taskId: string | null) {
  const [exposedTasks, setExposedTasks] = useState<TaskCache[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const loadExposed = useCallback(async () => {
    if (!taskId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await window.electronAPI.task.getExposed(taskId);
      setExposedTasks(data);
    } catch (err) {
      console.error(`[useExposedTasks] Failed to load exposed tasks for ${taskId}:`, err);
      setError(err instanceof Error ? err : new Error('Failed to load exposed tasks'));
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  useEffect(() => {
    if (!taskId) {
      setExposedTasks([]);
      setLoading(false);
      setError(null);
      return;
    }

    let isActive = true;

    void loadExposed();

    // Refresh when a task is marked as discovered-from this task (we are the source)
    const cleanupAdded = window.electronAPI.task.onDiscoveredFromAdded((data) => {
      if (data.sourceTaskId === taskId && isActive) {
        void loadExposed();
      }
    });

    // Refresh when a task is no longer discovered from this task
    const cleanupRemoved = window.electronAPI.task.onDiscoveredFromRemoved((data) => {
      if (data.sourceTaskId === taskId && isActive) {
        void loadExposed();
      }
    });

    // Refresh on task:updated (e.g. sync from another instance updated relationships)
    const cleanupUpdated = window.electronAPI.task.onUpdated((data) => {
      if (data.task.id === taskId && isActive) {
        void loadExposed();
      }
    });

    return () => {
      isActive = false;
      cleanupAdded();
      cleanupRemoved();
      cleanupUpdated();
    };
  }, [taskId, loadExposed]);

  // Adding: mark newTaskId as discovered from this task
  const addExposed = useCallback(
    async (newTaskId: string) => {
      if (!taskId) return;
      await window.electronAPI.task.addDiscoveredFrom(newTaskId, taskId);
      await loadExposed();
    },
    [taskId, loadExposed]
  );

  // Removing: newTaskId is no longer discovered from this task
  const removeExposed = useCallback(
    async (exposedTaskId: string) => {
      if (!taskId) return;
      await window.electronAPI.task.removeDiscoveredFrom(exposedTaskId, taskId);
      await loadExposed();
    },
    [taskId, loadExposed]
  );

  return { exposedTasks, loading, error, addExposed, removeExposed };
}

/**
 * Hook to fetch a single project by ID
 */
export function useProject(projectId: string | null) {
  const [project, setProject] = useState<ProjectCache | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!projectId) {
      setProject(null);
      setLoading(false);
      setError(null);
      return;
    }

    let isActive = true;

    const loadProject = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await window.electronAPI.project.get(projectId);
        if (isActive) {
          setProject(data);
        }
      } catch (err) {
        console.error(`[useProject] Failed to load project ${projectId}:`, err);
        if (isActive) {
          setError(err instanceof Error ? err : new Error('Failed to load project'));
        }
      } finally {
        if (isActive) {
          setLoading(false);
        }
      }
    };

    void loadProject();

    // Subscribe to project updates
    const cleanupUpdated = window.electronAPI.project.onUpdated((data) => {
      // Guard against invalid project data (e.g., sync events that only include sdId)
      if (!data.project || !data.project.id) {
        // If we get a sync event without project data, reload the project
        if (isActive) {
          void loadProject();
        }
        return;
      }

      if (data.project.id === projectId && isActive) {
        setProject(data.project);
      }
    });

    return () => {
      isActive = false;
      cleanupUpdated();
    };
  }, [projectId]);

  return { project, loading, error };
}

/**
 * Hook to fetch all projects
 */
export function useProjects(includeDeleted = false) {
  const [projects, setProjects] = useState<ProjectCache[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let isActive = true;

    const loadProjects = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await window.electronAPI.project.list(includeDeleted);
        if (isActive) {
          setProjects(data);
        }
      } catch (err) {
        console.error(`[useProjects] Failed to load projects:`, err);
        if (isActive) {
          setError(err instanceof Error ? err : new Error('Failed to load projects'));
        }
      } finally {
        if (isActive) {
          setLoading(false);
        }
      }
    };

    void loadProjects();

    // Subscribe to project events
    const cleanupCreated = window.electronAPI.project.onCreated((data) => {
      if (isActive) {
        setProjects((prev) => [...prev, data.project]);
      }
    });

    const cleanupUpdated = window.electronAPI.project.onUpdated((data) => {
      if (!isActive) return;

      // Guard against invalid project data (e.g., sync events that only include sdId)
      if (!data.project || !data.project.id) {
        // If we get a sync event without project data, reload all projects
        void loadProjects();
        return;
      }

      setProjects((prev) => {
        const index = prev.findIndex((p) => p.id === data.project.id);
        if (index >= 0) {
          if (!data.project.deleted || includeDeleted) {
            const newProjects = [...prev];
            newProjects[index] = data.project;
            return newProjects;
          } else {
            return prev.filter((p) => p.id !== data.project.id);
          }
        } else if (!data.project.deleted || includeDeleted) {
          return [...prev, data.project];
        }
        return prev;
      });
    });

    const cleanupDeleted = window.electronAPI.project.onDeleted((data) => {
      if (isActive && !includeDeleted) {
        setProjects((prev) => prev.filter((p) => p.id !== data.projectId));
      }
    });

    const cleanupPurged = window.electronAPI.project.onPurged?.((data) => {
      if (isActive) {
        setProjects((prev) => prev.filter((p) => p.id !== data.projectId));
      }
    });

    const cleanupReordered = window.electronAPI.project.onReordered?.((data) => {
      if (isActive) {
        setProjects((prev) => {
          const orderMap = new Map(data.projectIds.map((id, i) => [id, i]));
          return [...prev].sort((a, b) => {
            const aOrder = orderMap.has(a.id) ? (orderMap.get(a.id) as number) : prev.length;
            const bOrder = orderMap.has(b.id) ? (orderMap.get(b.id) as number) : prev.length;
            return aOrder - bOrder;
          });
        });
      }
    });

    // Re-fetch projects when an SD is added or removed, since its projects
    // are synced to the DB cache without individual project:created events
    const cleanupSdUpdated = window.electronAPI.sd.onUpdated((data) => {
      if (isActive && (data.operation === 'create' || data.operation === 'delete')) {
        void loadProjects();
      }
    });

    return () => {
      isActive = false;
      cleanupCreated();
      cleanupUpdated();
      cleanupDeleted();
      cleanupPurged?.();
      cleanupReordered?.();
      cleanupSdUpdated();
    };
  }, [includeDeleted]);

  return { projects, loading, error };
}

/**
 * Hook to fetch states for a project
 */
export function useProjectStates(projectId: string | null) {
  const [states, setStates] = useState<StateConfig[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const loadStates = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await window.electronAPI.project.getStates(projectId);
      setStates(data);
    } catch (err) {
      console.error(`[useProjectStates] Failed to load states for ${projectId}:`, err);
      setError(err instanceof Error ? err : new Error('Failed to load states'));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (!projectId) {
      setStates([]);
      setLoading(false);
      setError(null);
      return;
    }

    let isActive = true;

    void loadStates();

    // Refresh when states change
    const cleanupStateAdded = window.electronAPI.project.onStateAdded((data) => {
      if (data.projectId === projectId && isActive) {
        void loadStates();
      }
    });

    const cleanupStateUpdated = window.electronAPI.project.onStateUpdated((data) => {
      if (data.projectId === projectId && isActive) {
        void loadStates();
      }
    });

    const cleanupStateRemoved = window.electronAPI.project.onStateRemoved((data) => {
      if (data.projectId === projectId && isActive) {
        void loadStates();
      }
    });

    const cleanupStatesReordered = window.electronAPI.project.onStatesReordered((data) => {
      if (data.projectId === projectId && isActive) {
        void loadStates();
      }
    });

    // CLI-server and remote-sync changes arrive as project.modified, not the specific events
    const cleanupModified = window.electronAPI.project.onUpdated((data) => {
      if ((!data.project || data.project.id === projectId) && isActive) {
        void loadStates();
      }
    });

    return () => {
      isActive = false;
      cleanupModified();
      cleanupStateAdded();
      cleanupStateUpdated();
      cleanupStateRemoved();
      cleanupStatesReordered();
    };
  }, [projectId, loadStates]);

  const addState = useCallback(
    async (config: { name: string; color: string; isTerminal: boolean }) => {
      if (!projectId) return;
      const id = generateBase32Id();
      await window.electronAPI.project.addState(projectId, { id, ...config });
    },
    [projectId]
  );

  const updateState = useCallback(
    async (
      stateId: string,
      updates: Partial<Pick<StateConfig, 'name' | 'color' | 'isTerminal'>>
    ) => {
      if (!projectId) return;
      await window.electronAPI.project.updateState(projectId, stateId, updates);
    },
    [projectId]
  );

  const removeState = useCallback(
    async (stateId: string) => {
      if (!projectId) return;
      await window.electronAPI.project.removeState(projectId, stateId);
    },
    [projectId]
  );

  const reorderStates = useCallback(
    async (stateIds: string[]) => {
      if (!projectId) return;
      await window.electronAPI.project.reorderStates(projectId, stateIds);
    },
    [projectId]
  );

  return { states, loading, error, addState, updateState, removeState, reorderStates };
}

/**
 * Hook to fetch types for a project
 */
export function useProjectTypes(projectId: string | null) {
  const [types, setTypes] = useState<TypeConfig[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const loadTypes = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await window.electronAPI.project.getTypes(projectId);
      setTypes(data);
    } catch (err) {
      console.error(`[useProjectTypes] Failed to load types for ${projectId}:`, err);
      setError(err instanceof Error ? err : new Error('Failed to load types'));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (!projectId) {
      setTypes([]);
      setLoading(false);
      setError(null);
      return;
    }

    let isActive = true;

    void loadTypes();

    // Refresh when types change
    const cleanupTypeAdded = window.electronAPI.project.onTypeAdded((data) => {
      if (data.projectId === projectId && isActive) {
        void loadTypes();
      }
    });

    const cleanupTypeUpdated = window.electronAPI.project.onTypeUpdated((data) => {
      if (data.projectId === projectId && isActive) {
        void loadTypes();
      }
    });

    const cleanupTypeRemoved = window.electronAPI.project.onTypeRemoved((data) => {
      if (data.projectId === projectId && isActive) {
        void loadTypes();
      }
    });

    const cleanupTypesReordered = window.electronAPI.project.onTypesReordered((data) => {
      if (data.projectId === projectId && isActive) {
        void loadTypes();
      }
    });

    // CLI-server and remote-sync changes arrive as project.modified, not the specific events
    const cleanupModified = window.electronAPI.project.onUpdated((data) => {
      if ((!data.project || data.project.id === projectId) && isActive) {
        void loadTypes();
      }
    });

    return () => {
      isActive = false;
      cleanupModified();
      cleanupTypeAdded();
      cleanupTypeUpdated();
      cleanupTypeRemoved();
      cleanupTypesReordered();
    };
  }, [projectId, loadTypes]);

  const addType = useCallback(
    async (config: { name: string; icon?: string }) => {
      if (!projectId) return;
      const id = generateBase32Id();
      await window.electronAPI.project.addType(projectId, { id, ...config });
    },
    [projectId]
  );

  const updateType = useCallback(
    async (typeId: string, updates: Partial<Pick<TypeConfig, 'name' | 'icon'>>) => {
      if (!projectId) return;
      await window.electronAPI.project.updateType(projectId, typeId, updates);
    },
    [projectId]
  );

  const removeType = useCallback(
    async (typeId: string) => {
      if (!projectId) return;
      await window.electronAPI.project.removeType(projectId, typeId);
    },
    [projectId]
  );

  const reorderTypes = useCallback(
    async (typeIds: string[]) => {
      if (!projectId) return;
      await window.electronAPI.project.reorderTypes(projectId, typeIds);
    },
    [projectId]
  );

  return { types, loading, error, addType, updateType, removeType, reorderTypes };
}

/**
 * Hook to fetch Kanban boards for a project
 */
export function useProjectBoards(projectId: string | null) {
  const [boards, setBoards] = useState<
    Array<{
      id: string;
      name: string;
      boardType: 'state-based' | 'custom';
      columns: Array<{
        id: string;
        name: string;
        stateId?: string;
        filter?: string;
        color?: string;
        order: number;
      }>;
    }>
  >([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const loadBoards = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await window.electronAPI.project.getBoards(projectId);
      setBoards(data);
    } catch (err) {
      console.error(`[useProjectBoards] Failed to load boards for ${projectId}:`, err);
      setError(err instanceof Error ? err : new Error('Failed to load boards'));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (!projectId) {
      setBoards([]);
      setLoading(false);
      setError(null);
      return;
    }

    let isActive = true;

    void loadBoards();

    // Refresh when boards change
    const cleanupBoardAdded = window.electronAPI.project.onBoardAdded((data) => {
      if (data.projectId === projectId && isActive) {
        void loadBoards();
      }
    });

    const cleanupBoardUpdated = window.electronAPI.project.onBoardUpdated((data) => {
      if (data.projectId === projectId && isActive) {
        void loadBoards();
      }
    });

    const cleanupBoardDeleted = window.electronAPI.project.onBoardDeleted((data) => {
      if (data.projectId === projectId && isActive) {
        void loadBoards();
      }
    });

    return () => {
      isActive = false;
      cleanupBoardAdded();
      cleanupBoardUpdated();
      cleanupBoardDeleted();
    };
  }, [projectId, loadBoards]);

  const addBoard = useCallback(
    async (config: {
      name: string;
      boardType: 'state-based' | 'custom';
      columns: Array<{
        id: string;
        name: string;
        stateId?: string;
        filter?: string;
        color?: string;
        order: number;
      }>;
    }) => {
      if (!projectId) return;
      const id = generateBase32Id();
      await window.electronAPI.project.addBoard(projectId, { id, ...config });
    },
    [projectId]
  );

  const updateBoard = useCallback(
    async (
      boardId: string,
      updates: Partial<{
        name: string;
        boardType: 'state-based' | 'custom';
        columns: Array<{
          id: string;
          name: string;
          stateId?: string;
          filter?: string;
          color?: string;
          order: number;
        }>;
      }>
    ) => {
      if (!projectId) return;
      await window.electronAPI.project.updateBoard(projectId, boardId, updates);
      // Optimistically update local state so callers see changes immediately
      setBoards((prev) => prev.map((b) => (b.id === boardId ? { ...b, ...updates } : b)));
    },
    [projectId]
  );

  const deleteBoard = useCallback(
    async (boardId: string) => {
      if (!projectId) return;
      await window.electronAPI.project.deleteBoard(projectId, boardId);
    },
    [projectId]
  );

  return { boards, loading, error, addBoard, updateBoard, deleteBoard, refresh: loadBoards };
}

/**
 * Hook to fetch deleted tasks in a storage directory (for "Recently Deleted" view)
 */
export function useDeletedTasks(
  sdId: string | null,
  tagFilter?: { includeTagIds?: string[]; excludeTagIds?: string[] }
) {
  const [tasks, setTasks] = useState<TaskCache[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  // Serialize tagFilter for dependency tracking
  const tagFilterKey = JSON.stringify(tagFilter ?? null);

  useEffect(() => {
    if (!sdId) {
      setTasks([]);
      setLoading(false);
      setError(null);
      return;
    }

    let isActive = true;

    const loadTasks = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await window.electronAPI.task.list({ sdId, deleted: true, tagFilter });
        if (isActive) {
          setTasks(data);
        }
      } catch (err) {
        console.error(`[useDeletedTasks] Failed to load deleted tasks for SD ${sdId}:`, err);
        if (isActive) {
          setError(err instanceof Error ? err : new Error('Failed to load deleted tasks'));
        }
      } finally {
        if (isActive) {
          setLoading(false);
        }
      }
    };

    void loadTasks();

    // Subscribe to task events to keep list updated
    // When a task is deleted, add it to the deleted tasks list
    const cleanupDeleted = window.electronAPI.task.onDeleted(() => {
      // Note: onDeleted fires for soft delete, so we need to fetch the task to add it
      if (isActive) {
        void window.electronAPI.task
          .list({ sdId, deleted: true, tagFilter })
          .then((deletedTasks) => {
            if (isActive) {
              setTasks(deletedTasks);
            }
          });
      }
    });

    // When a task is permanently deleted, remove it from the list
    const cleanupPermanentDeleted = window.electronAPI.task.onPermanentDeleted((taskId) => {
      if (isActive) {
        setTasks((prev) => prev.filter((t) => t.id !== taskId));
      }
    });

    // When a task is updated (restored), remove it from deleted list
    const cleanupUpdated = window.electronAPI.task.onUpdated((data) => {
      if (!isActive) return;
      // Guard against undefined task data
      if (!data || !data.task || !data.task.id) {
        console.warn('[useDeletedTasks] Received onUpdated event with invalid task data:', data);
        return;
      }
      // If task was restored (deleted = false), remove from deleted list
      if (!data.task.deleted) {
        setTasks((prev) => prev.filter((t) => t.id !== data.task.id));
      }
    });

    return () => {
      isActive = false;
      cleanupDeleted();
      cleanupPermanentDeleted();
      cleanupUpdated();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sdId, tagFilterKey]);

  return { tasks, loading, error };
}

// =============================================================================
// Field Visibility Hook
// =============================================================================

import type { TaskFieldVisibilityConfig } from '../types/electron';
import { DEFAULT_TASK_FIELD_VISIBILITY } from '@notecove/shared';

/**
 * Hook for reading and writing per-project field visibility config.
 * Reacts to both local IPC changes and remote CRDT reloads (project:updated).
 */
export function useProjectFieldVisibility(projectId: string | null) {
  const [fieldVisibility, setFieldVisibility] = useState<Required<TaskFieldVisibilityConfig>>({
    ...DEFAULT_TASK_FIELD_VISIBILITY,
  });
  const [loading, setLoading] = useState(false);

  const loadVisibility = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const data = await window.electronAPI.project.getFieldVisibility(projectId);
      setFieldVisibility(data);
    } catch (err) {
      console.error(`[useProjectFieldVisibility] Failed to load for ${projectId}:`, err);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (!projectId) {
      setFieldVisibility({ ...DEFAULT_TASK_FIELD_VISIBILITY });
      setLoading(false);
      return;
    }

    let isActive = true;

    void loadVisibility();

    // Local changes (this instance changed a field)
    const cleanupLocal = window.electronAPI.project.onFieldVisibilityChanged((data) => {
      if (data.projectId === projectId && isActive) {
        setFieldVisibility(data.fieldVisibility);
      }
    });

    // CLI-server change or remote CRDT reload; sync events carry no project object
    const cleanupRemote = window.electronAPI.project.onUpdated((data) => {
      if ((!data.project || data.project.id === projectId) && isActive) {
        void loadVisibility();
      }
    });

    return () => {
      isActive = false;
      cleanupLocal();
      cleanupRemote();
    };
  }, [projectId, loadVisibility]);

  const setField = useCallback(
    async (field: keyof TaskFieldVisibilityConfig, visible: boolean) => {
      if (!projectId) return;
      try {
        const updated = await window.electronAPI.project.setFieldVisibility(
          projectId,
          field,
          visible
        );
        setFieldVisibility(updated);
      } catch (err) {
        console.error(`[useProjectFieldVisibility] Failed to set ${String(field)}:`, err);
        throw err;
      }
    },
    [projectId]
  );

  return { fieldVisibility, loading, setField };
}
