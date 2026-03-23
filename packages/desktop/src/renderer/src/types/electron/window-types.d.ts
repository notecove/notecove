/**
 * Window and State Data Types
 *
 * Extracted from electron.d.ts for reuse across APIs.
 */

/**
 * App info
 */
export interface AppInfo {
  version: string;
  isDevBuild: boolean;
  profileId: string | null;
  profileName: string | null;
  instanceId: string;
  /** Git short SHA, present only on nightly/dev builds */
  commit?: string;
  /** Build date as YYYY-MM-DD, present only on nightly/dev builds */
  buildDate?: string;
}

/**
 * Editor state
 */
export interface EditorState {
  scrollTop: number;
  cursorPosition: number;
}

/**
 * Panel layout
 */
export interface PanelLayout {
  panelSizes?: number[];
  leftSidebarSizes?: number[];
  showFolderPanel?: boolean;
  showTagPanel?: boolean;
}

/**
 * Saved window state
 */
export interface SavedWindowState {
  noteId?: string;
  sdId?: string;
  editorState?: EditorState;
  panelLayout?: PanelLayout;
}

/**
 * Visible note entry
 */
export interface VisibleNoteEntry {
  noteId: string;
  sdId: string;
}

/**
 * Visible task entry
 */
export interface VisibleTaskEntry {
  taskId: string;
  sdId: string;
}

/**
 * Testing window options
 */
export interface TestingWindowOptions {
  noteId?: string;
  headingId?: string;
  minimal?: boolean;
}

/**
 * Testing note
 */
export interface TestingNote {
  id: string;
  title: string;
  sdId: string;
  folderId: string | null;
  created: number;
  modified: number;
  deleted: boolean;
  pinned: boolean;
}

/**
 * File watcher event
 */
export interface FileWatcherEvent {
  sdId: string;
  filename: string;
  type: string;
  gracePeriodActive: boolean;
}

/**
 * Activity sync complete event
 */
export interface ActivitySyncCompleteEvent {
  sdId: string;
  noteIds: string[];
}

/**
 * Activity watcher debug event
 */
export interface ActivityWatcherDebugEvent {
  sdId: string;
  filename: string;
  reason: string;
  instanceId?: string;
}

/**
 * Feature flag
 */
export type FeatureFlag = 'telemetry' | 'viewHistory' | 'webServer';

/**
 * Feature flag info
 */
export interface FeatureFlagInfo {
  flag: FeatureFlag;
  enabled: boolean;
  metadata: {
    name: string;
    description: string;
    requiresRestart: boolean;
  };
}

/**
 * Feature flag set result
 */
export interface FeatureFlagSetResult {
  success: boolean;
  requiresRestart: boolean;
}

/**
 * Font family
 */
export type FontFamily =
  | 'system'
  | 'helvetica'
  | 'verdana'
  | 'georgia'
  | 'times'
  | 'palatino'
  | 'monospace';

/**
 * Profile mode
 */
export type ProfileMode = 'local' | 'cloud' | 'paranoid' | 'custom';

/**
 * Tag info
 */
export interface TagInfo {
  id: string;
  name: string;
  count?: number;
}
