/**
 * Hook for app metadata and window title management.
 *
 * Loads app info (dev prefix, profile suffix) on mount and manages
 * the selected note title for the window titlebar. Updates document.title
 * when note selection or project context changes.
 */

import { useState, useEffect } from 'react';
import { getEmojiRegistry, replaceEmojiShortcodes } from '@notecove/shared';
import { IS_PROJECT_WINDOW } from './useWindowMode';

interface AppMetadataState {
  appTitleInfo: { devPrefix: string; profileSuffix: string } | null;
  selectedNoteTitle: string | null;
  setSelectedNoteTitle: (title: string | null) => void;
  selectedNoteFolderId: string | null;
  setSelectedNoteFolderId: (folderId: string | null) => void;
  selectedNoteSdId: string | null | undefined;
  setSelectedNoteSdId: (sdId: string | null | undefined) => void;
}

export function useAppMetadata(
  selectedNoteId: string | null,
  projectWindowMode: boolean,
  projectWindowProjectName: string | undefined,
  attachmentsBrowserMode = false,
  selectedTaskId: string | null = null
): AppMetadataState {
  const [appTitleInfo, setAppTitleInfo] = useState<{
    devPrefix: string;
    profileSuffix: string;
  } | null>(null);
  const [selectedNoteTitle, setSelectedNoteTitle] = useState<string | null>(null);
  const [selectedNoteFolderId, setSelectedNoteFolderId] = useState<string | null>(null);
  const [selectedNoteSdId, setSelectedNoteSdId] = useState<string | null | undefined>(undefined);
  // The ticket tab's title, formatted as "<slug> <title>" (e.g. "proj-abc Fix the bug").
  const [selectedTaskTabTitle, setSelectedTaskTabTitle] = useState<string | null>(null);

  // Load app info for window title on mount
  useEffect(() => {
    const loadAppInfo = async (): Promise<void> => {
      try {
        const appInfo = await window.electronAPI.app.getInfo();
        setAppTitleInfo({
          devPrefix: appInfo.isDevBuild ? '[DEV] ' : '',
          profileSuffix: appInfo.profileName ? ` - ${appInfo.profileName}` : '',
        });
      } catch (error: unknown) {
        console.error(
          '[App] Failed to get app info for title:',
          error instanceof Error ? error.message : String(error)
        );
        setAppTitleInfo({ devPrefix: '', profileSuffix: '' });
      }
    };
    void loadAppInfo();
  }, []);

  // Update document title when app info or selected note title changes (not in project window mode)
  useEffect(() => {
    if (IS_PROJECT_WINDOW || projectWindowMode) return;
    if (!appTitleInfo) return;

    const { devPrefix, profileSuffix } = appTitleInfo;
    if (attachmentsBrowserMode) {
      document.title = `${devPrefix}Attachments Browser${profileSuffix}`;
    } else if (selectedTaskTabTitle) {
      document.title = `${devPrefix}NoteCove - ${selectedTaskTabTitle}${profileSuffix}`;
    } else if (selectedNoteTitle) {
      const displayTitle = replaceEmojiShortcodes(selectedNoteTitle, getEmojiRegistry());
      document.title = `${devPrefix}NoteCove - ${displayTitle}${profileSuffix}`;
    } else {
      document.title = `${devPrefix}NoteCove${profileSuffix}`;
    }
  }, [
    appTitleInfo,
    selectedNoteTitle,
    selectedTaskTabTitle,
    projectWindowMode,
    attachmentsBrowserMode,
  ]);

  // Update document title for project windows
  useEffect(() => {
    if (!IS_PROJECT_WINDOW && !projectWindowMode) return;
    if (!appTitleInfo) return;

    const { devPrefix, profileSuffix } = appTitleInfo;
    if (projectWindowProjectName) {
      document.title = `${devPrefix}NoteCove - ${projectWindowProjectName}${profileSuffix}`;
    } else {
      document.title = `${devPrefix}NoteCove${profileSuffix}`;
    }
  }, [appTitleInfo, projectWindowProjectName, projectWindowMode]);

  // Fetch note title when selected note changes
  useEffect(() => {
    if (!selectedNoteId) {
      setSelectedNoteTitle(null);
      return;
    }

    let isStale = false;
    const fetchNoteMetadata = async (): Promise<void> => {
      try {
        const metadata = await window.electronAPI.note.getMetadata(selectedNoteId);
        if (isStale) return;
        setSelectedNoteTitle(metadata.title || 'Untitled');
        setSelectedNoteFolderId(metadata.folderId);
        setSelectedNoteSdId(metadata.sdId);
      } catch (error: unknown) {
        if (isStale) return;
        console.error('[App] Failed to fetch note metadata:', error);
        setSelectedNoteTitle(null);
        setSelectedNoteFolderId(null);
        setSelectedNoteSdId(null);
      }
    };
    void fetchNoteMetadata();
    return () => {
      isStale = true;
    };
  }, [selectedNoteId]);

  // Listen for note title updates to keep titlebar in sync
  useEffect(() => {
    const unsubscribe = window.electronAPI.note.onTitleUpdated((data) => {
      // Defensive: ignore payloads that carry no title rather than showing 'Untitled'
      if (data.noteId === selectedNoteId && data.title !== undefined) {
        setSelectedNoteTitle(data.title || 'Untitled');
      }
    });

    return unsubscribe;
  }, [selectedNoteId]);

  // Fetch task slug + title (ticket tab title, gh#96) when selected task changes
  useEffect(() => {
    if (!selectedTaskId) {
      setSelectedTaskTabTitle(null);
      return;
    }

    let isStale = false;
    const fetchTask = async (): Promise<void> => {
      try {
        const task = await window.electronAPI.task.get(selectedTaskId);
        if (isStale) return;
        setSelectedTaskTabTitle(task ? `${task.slug.short} ${task.title}` : null);
      } catch (error: unknown) {
        if (isStale) return;
        console.error('[App] Failed to fetch task for tab title:', error);
        setSelectedTaskTabTitle(null);
      }
    };
    void fetchTask();
    return () => {
      isStale = true;
    };
  }, [selectedTaskId]);

  // Keep the ticket tab title in sync with task renames and project moves (which change the slug)
  useEffect(() => {
    const unsubscribeUpdated = window.electronAPI.task.onUpdated(({ task }) => {
      if (task.id === selectedTaskId) {
        setSelectedTaskTabTitle(`${task.slug.short} ${task.title}`);
      }
    });
    const unsubscribeMovedToProject = window.electronAPI.task.onMovedToProject(({ task }) => {
      if (task.id === selectedTaskId) {
        setSelectedTaskTabTitle(`${task.slug.short} ${task.title}`);
      }
    });

    return () => {
      unsubscribeUpdated();
      unsubscribeMovedToProject();
    };
  }, [selectedTaskId]);

  // Keep the breadcrumb's folder in sync when the selected note is moved
  // (context menu, drag/drop, CLI, or a move arriving via sync)
  useEffect(() => {
    const unsubscribe = window.electronAPI.note.onMoved((data) => {
      // Defensive: ignore payloads that carry no move fields
      if (data.noteId !== selectedNoteId || data.newFolderId === undefined) return;
      setSelectedNoteFolderId(data.newFolderId === '' ? null : data.newFolderId);
    });

    return unsubscribe;
  }, [selectedNoteId]);

  return {
    appTitleInfo,
    selectedNoteTitle,
    setSelectedNoteTitle,
    selectedNoteFolderId,
    setSelectedNoteFolderId,
    selectedNoteSdId,
    setSelectedNoteSdId,
  };
}
