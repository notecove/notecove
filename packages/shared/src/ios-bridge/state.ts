/**
 * iOS Bridge Shared State
 *
 * Module-level Maps and state shared across all bridge operations.
 * This allows operation modules to access open documents without circular imports.
 */

import { FolderTreeDoc, NoteDoc, ProjectsDoc, SmartFolderDoc } from '../crdt/index.js';
import { PollingGroup, mergePollingSettings } from '../storage/polling-group.js';
import type { VectorClock } from './types.js';

// Storage for open documents
// NoteDoc wraps Y.Doc and provides .metadata, .content getters
export const openNotes = new Map<string, NoteDoc>();
export const openFolderTrees = new Map<string, FolderTreeDoc>();
export const openProjectsDocs = new Map<string, ProjectsDoc>();
export const activityWatermarks = new Map<string, number>(); // filename -> line count processed

// Reference counting for open notes (prevents "already open" errors)
export const noteRefCounts = new Map<string, number>();

// Vector clock tracking for incremental note loading
// Maps noteId -> VectorClock
export const noteVectorClocks = new Map<string, VectorClock>();

// Vector clock tracking for folder tree documents (singleton per SD)
// Maps sdId -> VectorClock
export const folderVectorClocks = new Map<string, VectorClock>();

// Vector clock tracking for projects documents (singleton per SD)
// Maps sdId -> VectorClock
export const projectsVectorClocks = new Map<string, VectorClock>();

// Storage for open smart folder documents (singleton per SD)
export const openSmartFolderDocs = new Map<string, SmartFolderDoc>();

// Vector clock tracking for smart folder documents (singleton per SD)
// Maps sdId -> VectorClock
export const smartFolderVectorClocks = new Map<string, VectorClock>();

// Polling group instance with iOS-tuned settings
// - Lower poll rate (iOS has 3s tick vs desktop 500ms)
// - Lower burst cap for battery conservation
export const pollingGroup = new PollingGroup(
  mergePollingSettings({
    pollRatePerMinute: 40,
    maxBurstPerSecond: 5,
  })
);

// Declare global Swift functions for activity watermark persistence
declare global {
  function _swiftSaveActivityWatermark(instanceId: string, lineCount: number): boolean;
  function _swiftLoadActivityWatermarks(): string; // JSON array of {instanceId, lineCount}
}
