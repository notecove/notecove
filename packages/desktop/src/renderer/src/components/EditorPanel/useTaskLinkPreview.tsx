/**
 * Task Link Preview Hook
 *
 * Manages the preview popup for task links.
 * Shows a preview card when clicking on a task link chip.
 */

import { useState, useRef, useEffect, useCallback } from 'react';
import { ThemeProvider, useTheme } from '@mui/material/styles';
import { createFloatingPopup, type FloatingPopup } from './extensions/utils/floating-popup';
import { TaskLinkPreviewCard } from './TaskLinkPreviewCard';
import type { TaskCache } from '../../types/electron';

/**
 * Event name for task link click
 */
const TASK_LINK_CLICK_EVENT = 'task-link-click';

/**
 * Custom event detail for task link click events
 */
interface TaskLinkClickEventDetail {
  /** The full task ID */
  taskId: string;
  /** The embedded title from the link syntax (fallback for deleted tasks) */
  embeddedTitle: string;
  /** The clicked element */
  element: HTMLElement;
  /** Cached task data if available */
  task: TaskCache | null;
}

/**
 * Dispatch a task link click event
 */
export function dispatchTaskLinkClick(detail: TaskLinkClickEventDetail): void {
  const event = new CustomEvent<TaskLinkClickEventDetail>(TASK_LINK_CLICK_EVENT, {
    detail,
    bubbles: true,
  });
  detail.element.dispatchEvent(event);
}

/**
 * State for the task link preview
 */
interface TaskLinkPreviewState {
  taskId: string;
  embeddedTitle: string;
  element: HTMLElement;
  task: TaskCache | null;
  isLoading: boolean;
}

interface UseTaskLinkPreviewOptions {
  /** Callback when "Open Task" is clicked */
  onOpenTask?: ((taskId: string) => void) | undefined;
}

/**
 * Hook to manage task link preview popups
 */
export function useTaskLinkPreview(options: UseTaskLinkPreviewOptions = {}): void {
  const { onOpenTask } = options;
  const theme = useTheme();
  const [previewState, setPreviewState] = useState<TaskLinkPreviewState | null>(null);
  const popupRef = useRef<FloatingPopup | null>(null);

  // Handle task link click
  const handleTaskLinkClick = useCallback(
    (event: Event) => {
      const customEvent = event as CustomEvent<TaskLinkClickEventDetail>;
      const { taskId, embeddedTitle, element, task } = customEvent.detail;

      // If clicking the same link, close it
      if (previewState?.taskId === taskId && popupRef.current) {
        popupRef.current.destroy();
        popupRef.current = null;
        setPreviewState(null);
        return;
      }

      // Close any existing popup
      if (popupRef.current) {
        popupRef.current.destroy();
        popupRef.current = null;
      }

      // Set initial state
      setPreviewState({
        taskId,
        embeddedTitle,
        element,
        task,
        isLoading: !task,
      });

      // If we don't have task data, fetch it
      if (!task) {
        void fetchTaskData(taskId);
      }
    },
    [previewState]
  );

  // Fetch task data if not cached
  const fetchTaskData = async (taskId: string): Promise<void> => {
    try {
      const task = await window.electronAPI.task.get(taskId);
      setPreviewState((prev) => {
        if (prev?.taskId !== taskId) return prev;
        return {
          ...prev,
          task: task ?? null,
          isLoading: false,
        };
      });
    } catch (error) {
      console.error('[TaskLinkPreview] Failed to fetch task:', error);
      setPreviewState((prev) => {
        if (prev?.taskId !== taskId) return prev;
        return {
          ...prev,
          task: null,
          isLoading: false,
        };
      });
    }
  };

  // Close popup
  const closePopup = useCallback(() => {
    if (popupRef.current) {
      popupRef.current.destroy();
      popupRef.current = null;
    }
    setPreviewState(null);
  }, []);

  // Handle open task
  const handleOpenTask = useCallback(
    async (taskId: string) => {
      closePopup();

      // If callback provided, use it
      if (onOpenTask) {
        onOpenTask(taskId);
        return;
      }

      // Otherwise, open the project window with this task selected
      const task = previewState?.task;
      if (task?.projectId) {
        try {
          await window.electronAPI.project.openWindowWithTask(task.projectId, taskId);
        } catch (error) {
          console.error('[TaskLinkPreview] Failed to open task in project window:', error);
        }
      }
    },
    [closePopup, onOpenTask, previewState?.task]
  );

  // Handle Escape key to close popup
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && popupRef.current) {
        closePopup();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [closePopup]);

  // Listen for task link click events
  useEffect(() => {
    document.addEventListener(TASK_LINK_CLICK_EVENT, handleTaskLinkClick);

    return () => {
      document.removeEventListener(TASK_LINK_CLICK_EVENT, handleTaskLinkClick);
      if (popupRef.current) {
        popupRef.current.destroy();
        popupRef.current = null;
      }
    };
  }, [handleTaskLinkClick]);

  // Manage the floating popup
  useEffect(() => {
    // Clean up existing popup
    if (popupRef.current) {
      popupRef.current.destroy();
      popupRef.current = null;
    }

    // If no preview state, nothing to show
    if (!previewState) {
      return;
    }

    const { element, task, isLoading } = previewState;

    // Build slug for display
    const slug = task
      ? (task.slug?.short ?? `${task.projectSlugPrefix}-${previewState.taskId.substring(0, 3)}`)
      : previewState.embeddedTitle;

    // Create a container for the React component
    const container = document.createElement('div');

    // Create the popup using Floating UI
    const popup = createFloatingPopup({
      getReferenceClientRect: () => element.getBoundingClientRect(),
      content: container,
      placement: 'bottom-start',
      offsetDistance: 4,
      onClickOutside: closePopup,
    });
    popupRef.current = popup;

    // Render the React component into the container
    void import('react-dom/client').then(({ createRoot }) => {
      const root = createRoot(container);

      root.render(
        <ThemeProvider theme={theme}>
          <TaskLinkPreviewCard
            slug={slug}
            task={task}
            isLoading={isLoading}
            onOpenTask={(taskId) => void handleOpenTask(taskId)}
            onClose={closePopup}
          />
        </ThemeProvider>
      );
    });

    // Cleanup on unmount
    return () => {
      if (popupRef.current) {
        popupRef.current.destroy();
        popupRef.current = null;
      }
    };
  }, [previewState, closePopup, handleOpenTask, theme]);
}
