/**
 * Project Window Manager
 *
 * Manages dedicated windows for project views (Kanban/List).
 * Each project can have at most one window open at a time.
 *
 * @see plans/update-task-tracking-plan/PLAN.md Phase 2.1, 2.3
 */

import type { BrowserWindow } from 'electron';
import type { Database } from '@notecove/shared';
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
   * Get view mode preference for a project
   *
   * @param projectId - The project ID
   * @returns The view mode ('kanban' or 'list'), defaults to 'kanban'
   */
  async getViewMode(projectId: string): Promise<'kanban' | 'list'> {
    if (!this.database) {
      console.warn('[ProjectWindow] No database available for getViewMode');
      return 'kanban';
    }

    try {
      const json = await this.database.getState(AppStateKey.ProjectWindowStates);
      const states = deserializeProjectWindowStates(json);
      const viewMode = states[projectId]?.viewMode ?? 'kanban';
      console.log(`[ProjectWindow] Loaded view mode for ${projectId}: ${viewMode}`);
      return viewMode;
    } catch (error) {
      console.error(`[ProjectWindow] Failed to load view mode for ${projectId}:`, error);
      return 'kanban';
    }
  }

  /**
   * Set view mode preference for a project
   *
   * @param projectId - The project ID
   * @param viewMode - The view mode ('kanban' or 'list')
   */
  async setViewMode(projectId: string, viewMode: 'kanban' | 'list'): Promise<void> {
    if (!this.database) {
      console.warn('[ProjectWindow] No database available, cannot save view mode');
      return;
    }

    try {
      const json = await this.database.getState(AppStateKey.ProjectWindowStates);
      const states = deserializeProjectWindowStates(json);

      // Update or create project preferences
      states[projectId] = {
        ...states[projectId],
        viewMode,
      };

      await this.database.setState(
        AppStateKey.ProjectWindowStates,
        serializeProjectWindowStates(states)
      );
      console.log(`[ProjectWindow] Saved view mode for ${projectId}: ${viewMode}`);
    } catch (error) {
      console.error(`[ProjectWindow] Failed to save view mode for ${projectId}:`, error);
    }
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
