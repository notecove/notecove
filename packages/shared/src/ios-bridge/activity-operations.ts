/**
 * iOS Bridge Activity Sync Operations
 *
 * Activity log processing for cross-device sync.
 */

import { parseActivityFilename as sharedParseActivityFilename } from '../storage/activity-sync.js';
import { compactActivityLogContent } from '../storage/activity-logger.js';
import { activityWatermarks } from './state.js';

/**
 * Process an activity file and return entries that need syncing.
 */
export function processActivityFile(
  filename: string,
  content: string,
  ownProfileId: string,
  ownInstanceId: string
): Array<{
  itemType: string;
  itemId: string;
  noteId: string; // backward compat alias for itemId
  profileId: string;
  sequence: number;
  instanceId: string;
}> {
  // Parse filename to get instanceId
  const parsed = sharedParseActivityFilename(filename);
  if (!parsed) {
    return [];
  }

  // Skip our own files
  if (parsed.profileId === ownProfileId || parsed.instanceId === ownInstanceId) {
    return [];
  }

  const otherInstanceId = parsed.instanceId;

  // Split content into lines, handling incomplete last line
  const allLines = content.split('\n');
  const hasTrailingNewline = content.endsWith('\n');
  const lines = hasTrailingNewline
    ? allLines.filter((l) => l.length > 0)
    : allLines.slice(0, -1).filter((l) => l.length > 0);

  if (lines.length === 0) {
    return [];
  }

  // CRITICAL: Track watermarks by FILENAME, not instanceId.
  // Activity log rollover creates multiple files for the same instance
  // (e.g., profile.instance.log + profile.instance.timestamp.log).
  // Using instanceId as key causes false compaction detection between files.
  let lastSeenCount = activityWatermarks.get(filename) ?? 0;

  // Gap detection: file was compacted/truncated - process from beginning
  // After compaction the file has fewer lines but they're all valid entries.
  // Reset watermark so all lines get processed (CRDT sync is idempotent).
  if (lines.length < lastSeenCount && lastSeenCount > 0) {
    console.log(
      `[ActivitySync] File compaction detected for ${filename} (${lines.length} < ${lastSeenCount}), processing from beginning`
    );
    lastSeenCount = 0;
  }

  // Process only new lines
  const newLines = lines.slice(lastSeenCount);
  const results: Array<{
    itemType: string;
    itemId: string;
    noteId: string;
    profileId: string;
    sequence: number;
    instanceId: string;
  }> = [];

  for (const line of newLines) {
    const parts = line.split('|');
    if (parts.length < 2) continue;

    // Parse activity log line
    // Phase 4 format: itemType|itemId|sequence (3 parts, itemType = 'note'|'task'|'folder'|'project'|'media-note'|'media-task')
    // Legacy format: noteId|profileId|sequence (3 parts, no itemType)
    // Legacy format: noteId|profileId_sequence (2 parts)

    let noteId: string;
    let sequence: number;
    let profileId: string;
    let itemType: string | null = null;

    if (parts.length >= 3) {
      const firstPart = parts[0];
      // Check if first part is an item type (Phase 4 format)
      if (
        firstPart === 'note' ||
        firstPart === 'task' ||
        firstPart === 'folder' ||
        firstPart === 'project' ||
        firstPart === 'media-note' ||
        firstPart === 'media-task'
      ) {
        // Phase 4 format: itemType|itemId|sequence (or itemType|itemId|attachmentId for media)
        itemType = firstPart;
        noteId = parts[1] ?? '';
        const thirdField = parts[2] ?? '0';
        const parsed = parseInt(thirdField);
        const isMedia = firstPart === 'media-note' || firstPart === 'media-task';
        // For media entries, third field may be a string attachmentId (per ADR)
        sequence = isNaN(parsed) && isMedia ? 0 : parsed;
        profileId = otherInstanceId; // Use instanceId from filename
      } else {
        // Legacy format: noteId|profileId|sequence
        noteId = firstPart ?? '';
        profileId = parts[1] ?? '';
        sequence = parseInt(parts[2] ?? '0');
      }
    } else {
      // Legacy 2-part format: noteId|profileId_sequence
      noteId = parts[0] ?? '';
      if (!noteId) continue;
      const profileSeq = parts[1] ?? '';
      const seqParts = profileSeq.split('_');
      sequence = parseInt(seqParts[seqParts.length - 1] ?? '0');
      profileId = seqParts.slice(0, -1).join('_');
    }

    if (!noteId) continue;

    // Determine the effective item type (legacy entries default to 'note')
    const effectiveItemType = itemType ?? 'note';

    results.push({
      itemType: effectiveItemType,
      itemId: noteId,
      noteId, // backward compat alias
      profileId,
      sequence,
      instanceId: otherInstanceId,
    });
  }

  // Update watermark and persist to DB (keyed by filename)
  if (lines.length > lastSeenCount) {
    activityWatermarks.set(filename, lines.length);
    _swiftSaveActivityWatermark(filename, lines.length);
  }

  return results;
}

/**
 * Reset all activity watermarks.
 */
export function resetActivityWatermarks(): void {
  activityWatermarks.clear();
  // Note: DB clearing is handled by Swift when switching SDs
  // via DatabaseManager.deleteActivityWatermarks()
}

/**
 * Initialize activity watermarks from Swift database.
 */
export function initActivityWatermarks(): void {
  // Load watermarks from DB via Swift callback
  try {
    const json = _swiftLoadActivityWatermarks();
    const data = JSON.parse(json) as Array<{ instanceId: string; lineCount: number }>;
    activityWatermarks.clear();
    for (const entry of data) {
      activityWatermarks.set(entry.instanceId, entry.lineCount);
    }
    if (data.length > 0) {
      console.log(`[ios-bridge] Loaded ${data.length} activity watermarks from DB`);
    }
  } catch (error) {
    console.log(`[ios-bridge] Failed to load activity watermarks: ${String(error)}`);
  }
}

/**
 * Get the activity watermark for a filename or instance ID.
 */
export function getActivityWatermark(filenameOrInstanceId: string): number {
  return activityWatermarks.get(filenameOrInstanceId) ?? 0;
}

/**
 * Compact an activity log content.
 */
export function compactActivityLog(
  content: string,
  maxEntries?: number
): { compacted: string; lineCount: number } | null {
  return compactActivityLogContent(content, maxEntries);
}

/**
 * Parse an activity filename.
 */
export function parseActivityFilename(
  filename: string
): { profileId: string | null; instanceId: string } | null {
  const parsed = sharedParseActivityFilename(filename);
  if (!parsed) return null;
  return {
    profileId: parsed.profileId,
    instanceId: parsed.instanceId,
  };
}

// Re-export the internal state for debugging
export { activityWatermarks as _activityWatermarks } from './state.js';
