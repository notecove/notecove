/**
 * Window State Manager
 *
 * Tracks window positions, sizes, and states for session restoration.
 * Saves state to database for persistence across app restarts.
 *
 * @see plans/retain-note-state/PLAN.md
 */

import type { BrowserWindow } from 'electron';
import {
  type WindowState,
  type EditorState,
  type PanelLayoutState,
  AppStateKey,
  serializeWindowStates,
  deserializeWindowStates,
} from '@notecove/shared';
import type { Database } from '@notecove/shared';
import { randomUUID } from 'crypto';
import { getMacTabsAddon } from './mac-tabs-loader';

/** Debounce delay for window position/size changes (milliseconds) */
const BOUNDS_DEBOUNCE_MS = 500;

/** Note reference with ID and SD */
interface NoteReference {
  noteId: string;
  sdId: string;
}

/** Task reference with ID and SD */
interface TaskReference {
  taskId: string;
  sdId: string;
}

/** Internal tracking data for a window */
interface TrackedWindow {
  windowId: string;
  window: BrowserWindow;
  type:
    | 'main'
    | 'minimal'
    | 'syncStatus'
    | 'noteInfo'
    | 'storageInspector'
    | 'sdPicker'
    | 'attachmentsBrowser'
    | 'about'
    | 'printPreview'
    | 'projectWindow'
    | 'presentation'
    | 'speakerNotes'
    | 'nearbySync';
  noteId?: string | undefined;
  taskId?: string | undefined;
  sdId?: string | undefined;
  projectId?: string | undefined;
  editorState?: EditorState | undefined;
  panelLayout?: PanelLayoutState | undefined;
  visibleNotes?: NoteReference[] | undefined;
  visibleTasks?: TaskReference[] | undefined;
  debounceTimer?: NodeJS.Timeout | undefined;
  moveHandler: () => void;
  resizeHandler: () => void;
  closedHandler: () => void;
}

/** A window's native macOS tab-group membership, as queried from the addon. */
interface TabMembership {
  tabGroupId: string;
  tabIndex: number;
  isSelectedTab: boolean;
}

/**
 * Queries native macOS tab groupings via the @notecove/mac-tabs addon and
 * returns each tabbed main window's group membership. Only called on darwin.
 * Windows whose native query fails, or that aren't part of a qualifying
 * main-window tab group, are simply absent from the result.
 */
function computeMacTabGroups(
  windows: Map<string, TrackedWindow>,
  handleToId: Map<string, string>
): Map<string, TabMembership> {
  const memberships = new Map<string, TabMembership>();
  const addon = getMacTabsAddon();
  if (addon === null) return memberships;

  const seen = new Set<string>();
  for (const [id, tracked] of windows.entries()) {
    if (tracked.window.isDestroyed() || seen.has(id) || tracked.type !== 'main') continue;

    const handle = tracked.window.getNativeWindowHandle();
    let groupHandles: Buffer[];
    try {
      groupHandles = addon.getTabbedWindowHandles(handle);
    } catch (error) {
      console.warn(`[WindowState] Failed to query tab group for window ${id}:`, error);
      seen.add(id);
      continue;
    }

    // Other window types (e.g. project windows) can be natively tabbed
    // with a main window for unrelated reasons — project-handlers.ts
    // calls addTabbedWindow() to attach an opened project window to its
    // opener. That pairing is out of scope for this feature (restoring
    // user-arranged main-window tab groups) and must not be captured as
    // a restorable group, or restore would force the project window to
    // share the main window's frame and lose its own saved bounds.
    const mainGroupHandles = groupHandles.filter((gh) => {
      const gid = handleToId.get(gh.toString('hex'));
      return gid !== undefined && windows.get(gid)?.type === 'main';
    });

    if (mainGroupHandles.length < 2) {
      // Untabbed, or tabbed only with non-main windows — no tab group.
      seen.add(id);
      continue;
    }

    let selectedNativeIndex = -1;
    try {
      selectedNativeIndex = addon.getSelectedTabIndex(handle);
    } catch (error) {
      console.warn(`[WindowState] Failed to query selected tab for window ${id}:`, error);
    }
    const selectedHandle: Buffer | undefined = groupHandles[selectedNativeIndex];
    const tabGroupId = randomUUID();

    mainGroupHandles.forEach((groupHandle, idx) => {
      const wid = handleToId.get(groupHandle.toString('hex'));
      if (!wid) return; // Not a window we're tracking (or destroyed).
      memberships.set(wid, {
        tabGroupId,
        tabIndex: idx,
        isSelectedTab: selectedHandle !== undefined && groupHandle.equals(selectedHandle),
      });
      seen.add(wid);
    });
  }

  return memberships;
}

/**
 * Manages window state tracking and persistence.
 *
 * Usage:
 * 1. Create manager with database reference
 * 2. Register windows as they're created
 * 3. Update noteId when user navigates
 * 4. Update editorState from renderer IPC
 * 5. Call saveState() on app quit
 */
export class WindowStateManager {
  private database: Database;
  private windows = new Map<string, TrackedWindow>();
  private disposed = false;
  private savingState: Promise<void> | null = null;

  constructor(database: Database) {
    this.database = database;
  }

  /**
   * Register a window for state tracking
   *
   * @param window - The BrowserWindow to track
   * @param type - Window type (main, minimal, syncStatus, projectWindow, etc.)
   * @param noteId - Optional note ID being displayed
   * @param sdId - Optional storage directory ID
   * @param savedWindowId - Optional windowId from previous session (for restoration)
   * @param projectId - Optional project ID for project windows
   * @returns The assigned window ID (use for IPC communication)
   */
  registerWindow(
    window: BrowserWindow,
    type:
      | 'main'
      | 'minimal'
      | 'syncStatus'
      | 'noteInfo'
      | 'storageInspector'
      | 'sdPicker'
      | 'attachmentsBrowser'
      | 'about'
      | 'printPreview'
      | 'projectWindow'
      | 'presentation'
      | 'speakerNotes'
      | 'nearbySync',
    noteId?: string,
    sdId?: string,
    savedWindowId?: string,
    projectId?: string
  ): string {
    // Use saved windowId if provided (for session restoration), otherwise generate new
    const windowId = savedWindowId ?? randomUUID();

    // Create handlers that capture the current state
    const moveHandler = this.createBoundsHandler(windowId);
    const resizeHandler = this.createBoundsHandler(windowId);
    const closedHandler = () => {
      this.unregisterWindow(windowId);
    };

    // Attach event listeners
    window.on('move', moveHandler);
    window.on('resize', resizeHandler);
    window.on('closed', closedHandler);

    const tracked: TrackedWindow = {
      windowId,
      window,
      type,
      noteId,
      sdId,
      projectId,
      moveHandler,
      resizeHandler,
      closedHandler,
    };

    this.windows.set(windowId, tracked);

    console.log(
      `[WindowState] Registered window ${windowId} (type=${type}, noteId=${noteId ?? 'none'}, projectId=${projectId ?? 'none'})`
    );

    return windowId;
  }

  /**
   * Get the BrowserWindow for a given window ID, or undefined if not found/destroyed.
   */
  getWindowById(windowId: string): BrowserWindow | undefined {
    const tracked = this.windows.get(windowId);
    if (!tracked || tracked.window.isDestroyed()) return undefined;
    return tracked.window;
  }

  /**
   * Check if a BrowserWindow is registered as a main-type window.
   */
  isMainWindow(win: BrowserWindow): boolean {
    for (const tracked of this.windows.values()) {
      if (tracked.window === win) {
        return tracked.type === 'main';
      }
    }
    return false;
  }

  /**
   * Unregister a window (called automatically on close)
   */
  unregisterWindow(windowId: string): void {
    const tracked = this.windows.get(windowId);
    if (!tracked) return;

    // Clear debounce timer
    if (tracked.debounceTimer) {
      clearTimeout(tracked.debounceTimer);
    }

    // Remove event listeners (if window not destroyed)
    if (!tracked.window.isDestroyed()) {
      tracked.window.removeListener('move', tracked.moveHandler);
      tracked.window.removeListener('resize', tracked.resizeHandler);
      tracked.window.removeListener('closed', tracked.closedHandler);
    }

    this.windows.delete(windowId);
    console.log(`[WindowState] Unregistered window ${windowId}`);
  }

  /**
   * Update the note being displayed in a window
   */
  updateNoteId(windowId: string, noteId: string, sdId?: string): void {
    const tracked = this.windows.get(windowId);
    if (tracked) {
      tracked.noteId = noteId;
      tracked.taskId = undefined; // note and task are mutually exclusive
      tracked.sdId = sdId;
      console.log(`[WindowState] Updated window ${windowId} noteId=${noteId}`);
    }
  }

  /**
   * Update the task being displayed in a window (clears noteId — mutually exclusive)
   */
  updateTaskId(windowId: string, taskId: string, sdId?: string): void {
    const tracked = this.windows.get(windowId);
    if (tracked) {
      tracked.taskId = taskId;
      tracked.noteId = undefined; // task and note are mutually exclusive
      tracked.sdId = sdId;
      console.log(`[WindowState] Updated window ${windowId} taskId=${taskId}`);
    }
  }

  /**
   * Update editor state (scroll/cursor) for a window
   */
  updateEditorState(windowId: string, editorState: EditorState): void {
    const tracked = this.windows.get(windowId);
    if (tracked) {
      tracked.editorState = editorState;
    }
  }

  /**
   * Update panel layout (sizes and visibility) for a window
   */
  updatePanelLayout(windowId: string, panelLayout: PanelLayoutState): void {
    const tracked = this.windows.get(windowId);
    if (tracked) {
      // Merge with existing layout to allow partial updates
      tracked.panelLayout = { ...tracked.panelLayout, ...panelLayout };
    }
  }

  /**
   * Get panel layout for a specific window
   */
  getPanelLayout(windowId: string): PanelLayoutState | undefined {
    const tracked = this.windows.get(windowId);
    return tracked?.panelLayout;
  }

  /**
   * Update visible notes for a window (notes shown in the notes list)
   */
  updateVisibleNotes(windowId: string, notes: NoteReference[]): void {
    const tracked = this.windows.get(windowId);
    if (tracked) {
      tracked.visibleNotes = notes;
    }
  }

  /**
   * Get all currently open notes across all windows (deduplicated)
   */
  getAllOpenNotes(): NoteReference[] {
    const noteMap = new Map<string, NoteReference>();

    for (const tracked of this.windows.values()) {
      if (tracked.noteId && tracked.sdId) {
        const key = `${tracked.noteId}:${tracked.sdId}`;
        if (!noteMap.has(key)) {
          noteMap.set(key, { noteId: tracked.noteId, sdId: tracked.sdId });
        }
      }
    }

    return Array.from(noteMap.values());
  }

  /**
   * Get all visible notes across all windows (deduplicated)
   */
  getAllVisibleNotes(): NoteReference[] {
    const noteMap = new Map<string, NoteReference>();

    for (const tracked of this.windows.values()) {
      if (tracked.visibleNotes) {
        for (const note of tracked.visibleNotes) {
          const key = `${note.noteId}:${note.sdId}`;
          if (!noteMap.has(key)) {
            noteMap.set(key, note);
          }
        }
      }
    }

    return Array.from(noteMap.values());
  }

  /**
   * Update visible tasks for a window (tasks shown in kanban board or task list)
   */
  updateVisibleTasks(windowId: string, tasks: TaskReference[]): void {
    const tracked = this.windows.get(windowId);
    if (tracked) {
      tracked.visibleTasks = tasks;
    }
  }

  /**
   * Get all visible tasks across all windows (deduplicated)
   */
  getAllVisibleTasks(): TaskReference[] {
    const taskMap = new Map<string, TaskReference>();

    for (const tracked of this.windows.values()) {
      if (tracked.visibleTasks) {
        for (const task of tracked.visibleTasks) {
          const key = `${task.taskId}:${task.sdId}`;
          if (!taskMap.has(key)) {
            taskMap.set(key, task);
          }
        }
      }
    }

    return Array.from(taskMap.values());
  }

  /**
   * Get all high-priority notes (union of open notes and visible notes, deduplicated)
   */
  getHighPriorityNotes(): NoteReference[] {
    const noteMap = new Map<string, NoteReference>();

    // Add open notes
    for (const note of this.getAllOpenNotes()) {
      const key = `${note.noteId}:${note.sdId}`;
      noteMap.set(key, note);
    }

    // Add visible notes
    for (const note of this.getAllVisibleNotes()) {
      const key = `${note.noteId}:${note.sdId}`;
      if (!noteMap.has(key)) {
        noteMap.set(key, note);
      }
    }

    return Array.from(noteMap.values());
  }

  /**
   * Window types that should NOT be persisted across sessions.
   * These are transient windows that should not be restored on app restart.
   */
  private static readonly TRANSIENT_WINDOW_TYPES = new Set([
    'printPreview',
    'about',
    'noteInfo',
    'sdPicker',
    'attachmentsBrowser',
    'storageInspector',
    // Presentation and speaker notes windows are ephemeral — they are launched
    // on demand and should not be restored on restart.
    'presentation',
    'speakerNotes',
    // Nearby sync window is ephemeral — opened on demand via Tools menu.
    'nearbySync',
  ]);

  /**
   * Get current state of all tracked windows.
   * On macOS, queries native tab groupings via the @notecove/mac-tabs addon so
   * that tab arrangements (and the selected tab) survive app restart regardless
   * of how the user rearranged tabs (including native drag-tear-off and
   * drag-merge operations). Electron's BrowserWindow has no public API for
   * this — see mac-tabs/src/mac_tabs.mm for why a native addon is needed.
   */
  getCurrentState(): WindowState[] {
    // Build a map from native window handle bytes → windowId for reverse lookup
    // of the addon's handle-based results.
    const handleToId = new Map<string, string>();
    for (const [id, tracked] of this.windows.entries()) {
      if (!tracked.window.isDestroyed()) {
        handleToId.set(tracked.window.getNativeWindowHandle().toString('hex'), id);
      }
    }

    // On macOS, compute tab group assignments by querying each window's tab
    // group via the native addon. Each group gets a shared UUID (tabGroupId),
    // tab order (tabIndex), and a record of which window is the selected tab.
    const tabMemberships: Map<string, TabMembership> =
      process.platform === 'darwin'
        ? computeMacTabGroups(this.windows, handleToId)
        : new Map<string, TabMembership>();

    const states: WindowState[] = [];

    for (const tracked of this.windows.values()) {
      // Skip destroyed windows
      if (tracked.window.isDestroyed()) {
        continue;
      }

      // Skip transient window types that shouldn't be persisted
      if (WindowStateManager.TRANSIENT_WINDOW_TYPES.has(tracked.type)) {
        continue;
      }

      const bounds = tracked.window.getBounds();
      const membership = tabMemberships.get(tracked.windowId);
      const state: WindowState = {
        id: tracked.windowId,
        type: tracked.type,
        noteId: tracked.noteId,
        taskId: tracked.taskId,
        sdId: tracked.sdId,
        projectId: tracked.projectId,
        bounds: {
          x: bounds.x,
          y: bounds.y,
          width: bounds.width,
          height: bounds.height,
        },
        isMaximized: tracked.window.isMaximized(),
        isFullScreen: tracked.window.isFullScreen(),
        editorState: tracked.editorState,
        panelLayout: tracked.panelLayout,
        tabGroupId: membership?.tabGroupId,
        tabIndex: membership?.tabIndex,
        isSelectedTab: membership?.isSelectedTab,
      };

      states.push(state);
    }

    return states;
  }

  /**
   * Select the native tab at the given index within the macOS tab group that
   * the given window anchors. No-op (with a warning) if the window is gone,
   * the addon is unavailable, or the native call fails — restoration should
   * degrade to "first tab selected" rather than throwing.
   */
  selectTabForWindow(windowId: string, index: number): void {
    const win = this.getWindowById(windowId);
    if (!win) return;
    const addon = getMacTabsAddon();
    if (!addon) return;
    try {
      addon.selectTabAtIndex(win.getNativeWindowHandle(), index);
    } catch (selectError) {
      console.warn(`[WindowState] Failed to restore selected tab:`, selectError);
    }
  }

  /**
   * Save window state to database.
   *
   * If `precomputedStates` is omitted, captures the current state first. Pass
   * it explicitly when the caller already captured state for another reason
   * (e.g. logging) and shouldn't re-query native window state a second time.
   *
   * Concurrent calls (e.g. a debounced save racing with a quit-time save)
   * await the same in-flight write rather than issuing two overlapping
   * database writes.
   */
  async saveState(precomputedStates?: WindowState[]): Promise<void> {
    if (this.savingState) {
      await this.savingState;
      return;
    }
    this.savingState = this.writeState(precomputedStates);
    try {
      await this.savingState;
    } finally {
      this.savingState = null;
    }
  }

  private async writeState(precomputedStates?: WindowState[]): Promise<void> {
    const states = precomputedStates ?? this.getCurrentState();
    const json = serializeWindowStates(states);
    await this.database.setState(AppStateKey.WindowStates, json);
    console.log(`[WindowState] Saved ${states.length} window state(s) to database`);
  }

  /**
   * Load saved window state from database
   */
  async loadState(): Promise<WindowState[]> {
    const json = await this.database.getState(AppStateKey.WindowStates);
    const states = deserializeWindowStates(json);
    console.log(`[WindowState] Loaded ${states.length} window state(s) from database`);
    return states;
  }

  /**
   * Clear saved window state (for fresh start)
   */
  async clearState(): Promise<void> {
    await this.database.setState(AppStateKey.WindowStates, '[]');
    console.log('[WindowState] Cleared saved window states');
  }

  /**
   * Clean up all resources
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    // Clear all debounce timers
    for (const tracked of this.windows.values()) {
      if (tracked.debounceTimer) {
        clearTimeout(tracked.debounceTimer);
      }
    }

    this.windows.clear();
    console.log('[WindowState] Disposed');
  }

  /**
   * Check if a position is visible on any display
   *
   * @param position - Position to check (x, y)
   * @param displays - Array of available displays from screen.getAllDisplays()
   */
  isPositionVisible(
    position: { x: number; y: number },
    displays: { bounds: { x: number; y: number; width: number; height: number } }[]
  ): boolean {
    return displays.some(
      (d) =>
        position.x >= d.bounds.x &&
        position.x < d.bounds.x + d.bounds.width &&
        position.y >= d.bounds.y &&
        position.y < d.bounds.y + d.bounds.height
    );
  }

  /**
   * Validate and adjust window state for current display configuration
   *
   * If window position is off-screen (e.g., external monitor disconnected),
   * move it to the primary display.
   *
   * @param state - Window state to validate
   * @param displays - Available displays from screen.getAllDisplays()
   * @param primaryBounds - Bounds of primary display for fallback
   */
  validateWindowState(
    state: WindowState,
    displays: { bounds: { x: number; y: number; width: number; height: number } }[],
    primaryBounds: { x: number; y: number; width: number; height: number }
  ): WindowState {
    // Check if current position is visible
    if (this.isPositionVisible({ x: state.bounds.x, y: state.bounds.y }, displays)) {
      return state;
    }

    // Position is off-screen, move to primary monitor
    console.log(
      `[WindowState] Window ${state.id} position (${state.bounds.x}, ${state.bounds.y}) is off-screen, moving to primary`
    );

    // Calculate centered position on primary display, with some offset to avoid stacking
    const offsetX = Math.min(50, primaryBounds.width - state.bounds.width);
    const offsetY = Math.min(50, primaryBounds.height - state.bounds.height);

    return {
      ...state,
      bounds: {
        ...state.bounds,
        x: primaryBounds.x + Math.max(0, offsetX),
        y: primaryBounds.y + Math.max(0, offsetY),
      },
    };
  }

  /**
   * Validate note exists and is not deleted for window restoration
   *
   * If the specified note is deleted or doesn't exist, falls back to the
   * top note in the SD's note list.
   *
   * @param noteId - The note ID to validate (may be undefined)
   * @param sdId - The storage directory ID
   * @param fullDatabase - Database with getNote/getNotesBySd access
   * @returns Object with validated noteId and sdId
   */
  async validateNoteForRestore(
    noteId: string | undefined,
    sdId: string | undefined,
    fullDatabase: {
      getNote(noteId: string): Promise<{ id: string; deleted: boolean; sdId: string } | null>;
      getNotesBySd(sdId: string): Promise<{ id: string; deleted: boolean }[]>;
    }
  ): Promise<{ noteId: string | undefined; sdId: string | undefined }> {
    // If no noteId specified, nothing to validate
    if (!noteId || !sdId) {
      return { noteId, sdId };
    }

    // Check if note exists and is not deleted
    const note = await fullDatabase.getNote(noteId);
    if (note && !note.deleted && note.sdId === sdId) {
      return { noteId, sdId };
    }

    // Note is deleted or doesn't exist - fall back to top note in SD
    console.log(
      `[WindowState] Note ${noteId} not found or deleted, falling back to top note in SD ${sdId}`
    );

    const notes = await fullDatabase.getNotesBySd(sdId);
    const firstNote = notes.find((n) => !n.deleted);

    if (firstNote) {
      console.log(`[WindowState] Using fallback note: ${firstNote.id}`);
      return { noteId: firstNote.id, sdId };
    }

    // No non-deleted notes in SD
    console.log(`[WindowState] No non-deleted notes in SD ${sdId}`);
    return { noteId: undefined, sdId };
  }

  /**
   * Validate storage directory exists and is accessible
   *
   * @param sdId - The storage directory ID to validate (may be undefined)
   * @param fullDatabase - Database with getStorageDir access
   * @param fsAccess - Function to check file system access (fs.access)
   * @returns true if SD is valid and accessible, false otherwise
   */
  async validateSDForRestore(
    sdId: string | undefined,
    fullDatabase: {
      getStorageDir(id: string): Promise<{ id: string; path: string; name: string } | null>;
    },
    fsAccess: (path: string) => Promise<void>
  ): Promise<boolean> {
    // If no sdId, it's likely a syncStatus window - always valid
    if (!sdId) {
      return true;
    }

    // Check if SD exists in database
    const sd = await fullDatabase.getStorageDir(sdId);
    if (!sd) {
      console.log(`[WindowState] SD ${sdId} not found in database, skipping window`);
      return false;
    }

    // Check if SD path is accessible
    try {
      await fsAccess(sd.path);
      return true;
    } catch {
      console.log(`[WindowState] SD ${sdId} path ${sd.path} is not accessible, skipping window`);
      return false;
    }
  }

  /**
   * Create a debounced handler for bounds changes
   */
  private createBoundsHandler(windowId: string): () => void {
    return () => {
      const tracked = this.windows.get(windowId);
      if (!tracked || tracked.window.isDestroyed()) return;

      // Clear existing timer
      if (tracked.debounceTimer) {
        clearTimeout(tracked.debounceTimer);
      }

      // Set new timer
      tracked.debounceTimer = setTimeout(() => {
        // Capture bounds after debounce
        if (!tracked.window.isDestroyed()) {
          // The state will be captured in getCurrentState()
          // Just log for debugging
          const bounds = tracked.window.getBounds();
          console.log(
            `[WindowState] Window ${windowId} bounds: ${bounds.x},${bounds.y} ${bounds.width}x${bounds.height}`
          );
        }
      }, BOUNDS_DEBOUNCE_MS);
    };
  }
}
