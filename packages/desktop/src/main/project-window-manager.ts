/**
 * Project Window Manager
 *
 * Manages dedicated windows for project views (Kanban/List).
 * Each project can have at most one window open at a time.
 *
 * @see plans/update-task-tracking-plan/PLAN.md Phase 2.1, 2.3
 */

import type { BrowserWindow } from 'electron';
import type { Database, EntityId, ProjectWindowPreferences } from '@notecove/shared';
import {
  AppStateKey,
  serializeProjectWindowStates,
  deserializeProjectWindowStates,
} from '@notecove/shared';
import { isHeadlessTestRun } from './headless';

/**
 * Manages project windows lifecycle and state.
 *
 * Usage:
 * 1. Create manager instance with database reference
 * 2. Call openProjectWindow(projectId, window) to register/focus
 * 3. Call closeProjectWindow(projectId) to cleanup
 * 4. Call setViewMode/getViewMode for per-project preferences
 * 5. Windows automatically cleanup when closed
 */
export class ProjectWindowManager {
  private projectWindows = new Map<string, BrowserWindow>();
  private database: Database | null = null;

  /**
   * Open a project window (or focus if already open)
   *
   * @param projectId - The project ID
   * @param window - The BrowserWindow instance
   * @returns The window (existing or new)
   */
  openProjectWindow(projectId: string, window: BrowserWindow): BrowserWindow {
    // Check if project already has a window
    const existingWindow = this.projectWindows.get(projectId);
    if (existingWindow) {
      // Focus existing window instead of creating duplicate
      if (!existingWindow.isDestroyed()) {
        if (!isHeadlessTestRun()) existingWindow.focus();
        console.log(`[ProjectWindow] Focused existing window for project ${projectId}`);
      } else {
        // Window was destroyed but not cleaned up - replace it
        this.projectWindows.set(projectId, window);
        this.attachCloseHandler(projectId, window);
        console.log(`[ProjectWindow] Replaced destroyed window for project ${projectId}`);
      }
      return existingWindow;
    }

    // Register new window
    this.projectWindows.set(projectId, window);
    this.attachCloseHandler(projectId, window);
    console.log(`[ProjectWindow] Opened window for project ${projectId}`);

    return window;
  }

  /**
   * Close a project window
   *
   * @param projectId - The project ID
   */
  closeProjectWindow(projectId: string): void {
    const window = this.projectWindows.get(projectId);
    if (!window) {
      return;
    }

    this.projectWindows.delete(projectId);
    console.log(`[ProjectWindow] Closed window for project ${projectId}`);
  }

  /**
   * Get the window for a project
   *
   * @param projectId - The project ID
   * @returns The window, or undefined if not open
   */
  getProjectWindow(projectId: string): BrowserWindow | undefined {
    return this.projectWindows.get(projectId);
  }

  /**
   * Check if a project has an open window
   *
   * @param projectId - The project ID
   * @returns True if project has a window
   */
  hasProjectWindow(projectId: string): boolean {
    return this.projectWindows.has(projectId);
  }

  /**
   * Update the window title for a project
   *
   * @param projectId - The project ID
   * @param projectName - The new project name
   */
  updateProjectWindowTitle(projectId: string, projectName: string): void {
    const window = this.projectWindows.get(projectId);
    if (!window || window.isDestroyed()) {
      return;
    }

    window.setTitle(`${projectName} - NoteCove`);
    console.log(`[ProjectWindow] Updated window title for project ${projectId}: ${projectName}`);
  }

  /**
   * Close all project windows for projects in a specific storage directory
   *
   * @param sdId - The storage directory ID
   * @param projects - List of projects in the SD (to avoid extra DB queries)
   */
  closeProjectWindowsForSD(sdId: string, projects: { id: string; name: string }[]): void {
    let closedCount = 0;

    for (const project of projects) {
      const window = this.projectWindows.get(project.id);
      if (window && !window.isDestroyed()) {
        console.log(
          `[ProjectWindow] Closing window for project ${project.name} (SD ${sdId} removed)`
        );
        window.close();
        closedCount++;
      }
      this.projectWindows.delete(project.id);
    }

    if (closedCount > 0) {
      console.log(`[ProjectWindow] Closed ${closedCount} window(s) for SD ${sdId}`);
    }
  }

  /**
   * Get all project windows
   *
   * @returns Map of projectId -> BrowserWindow
   */
  getAllProjectWindows(): Map<string, BrowserWindow> {
    return new Map(this.projectWindows);
  }

  /**
   * Set the database reference for state persistence
   *
   * @param database - The database instance
   */
  setDatabase(database: Database): void {
    this.database = database;
  }

  /**
   * Serializes all reads/writes of ProjectWindowStates. Without this, two
   * concurrent preference updates (e.g. setViewMode and setSelectedBoardId
   * firing back-to-back) can each read the same pre-update state and then
   * write it back, silently losing whichever wrote second (gh#115).
   */
  private stateQueue: Promise<void> = Promise.resolve();

  private withStateLock<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.stateQueue.then(fn, fn);
    // Keep the queue alive even if this operation failed, so a later one
    // isn't blocked by it, while still letting the caller observe the error.
    this.stateQueue = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  }

  /**
   * Get a per-project window preference, serialized against concurrent reads/writes.
   * Returns `undefined` only when no database is attached yet; a real read failure
   * propagates so callers (and the IPC layer) see it rather than silently losing it.
   */
  private async getPreference<K extends keyof ProjectWindowPreferences>(
    projectId: EntityId,
    key: K
  ): Promise<ProjectWindowPreferences[K] | undefined> {
    if (!this.database) {
      return undefined;
    }
    return this.withStateLock(async () => {
      const json = await this.database!.getState(AppStateKey.ProjectWindowStates);
      const states = deserializeProjectWindowStates(json);
      return states[projectId]?.[key];
    });
  }

  /**
   * Set a per-project window preference, serialized against concurrent reads/writes.
   * No-ops only when no database is attached yet; a real write failure propagates.
   */
  private async setPreference<K extends keyof ProjectWindowPreferences>(
    projectId: EntityId,
    key: K,
    value: ProjectWindowPreferences[K]
  ): Promise<void> {
    if (!this.database) {
      return;
    }
    await this.withStateLock(async () => {
      const json = await this.database!.getState(AppStateKey.ProjectWindowStates);
      const states = deserializeProjectWindowStates(json);
      states[projectId] = {
        viewMode: 'kanban',
        ...states[projectId],
        [key]: value,
      };
      await this.database!.setState(
        AppStateKey.ProjectWindowStates,
        serializeProjectWindowStates(states)
      );
    });
  }

  /**
   * Get view mode preference for a project
   *
   * @param projectId - The project ID
   * @returns The view mode ('kanban' or 'list'), defaults to 'kanban'
   */
  async getViewMode(projectId: EntityId): Promise<'kanban' | 'list'> {
    return (await this.getPreference(projectId, 'viewMode')) ?? 'kanban';
  }

  /**
   * Set view mode preference for a project
   *
   * @param projectId - The project ID
   * @param viewMode - The view mode ('kanban' or 'list')
   */
  async setViewMode(projectId: EntityId, viewMode: 'kanban' | 'list'): Promise<void> {
    await this.setPreference(projectId, 'viewMode', viewMode);
  }

  /**
   * Get selected board id for a project (Kanban board switcher selection).
   * Not validated against the project's current boards here — a stale id left
   * over from a deleted board is the caller's (renderer's) responsibility to
   * fall back from, same as it already does when no board is selected at all.
   *
   * @param projectId - The project ID
   * @returns The selected board id, or undefined if none saved
   */
  async getSelectedBoardId(projectId: EntityId): Promise<EntityId | undefined> {
    return this.getPreference(projectId, 'selectedBoardId');
  }

  /**
   * Set selected board id for a project (Kanban board switcher selection)
   *
   * @param projectId - The project ID
   * @param boardId - The selected board id
   */
  async setSelectedBoardId(projectId: EntityId, boardId: EntityId): Promise<void> {
    await this.setPreference(projectId, 'selectedBoardId', boardId);
  }

  /**
   * Attach 'closed' event handler to automatically cleanup
   */
  private attachCloseHandler(projectId: string, window: BrowserWindow): void {
    window.on('closed', () => {
      this.closeProjectWindow(projectId);
    });
  }
}
