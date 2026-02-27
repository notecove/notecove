/**
 * iOS Bridge Note Operations
 *
 * Note CRDT operations for the iOS bridge.
 */

import * as Y from 'yjs';
import { NoteDoc, extractTitleFromFragment } from '../crdt/index.js';
import { parseLogFile } from '../storage/binary-format.js';
import { extractHeadingsFromFragment, type HeadingInfo } from '../utils/heading-extractor.js';
import type { NoteInfo, ImageReference, VectorClock } from './types.js';
import { base64ToUint8Array, uint8ArrayToBase64 } from './utils.js';
import { parseLogFilenameHelper } from './file-utils.js';
import { openNotes, noteRefCounts, noteVectorClocks } from './state.js';

/**
 * Create a new note document.
 */
export function createNote(noteId: string): void {
  // Reference counting: if already open, just increment ref count
  if (openNotes.has(noteId)) {
    const count = noteRefCounts.get(noteId) ?? 1;
    noteRefCounts.set(noteId, count + 1);
    return; // Already open, no need to create again
  }

  const noteDoc = new NoteDoc(noteId);
  // Note: We don't call initializeNote() here because we don't have metadata yet
  // The note structure will be initialized when first edited

  openNotes.set(noteId, noteDoc);
  noteRefCounts.set(noteId, 1);
}

/**
 * Apply a single update to a note.
 */
export function applyUpdate(noteId: string, updateBase64: string): void {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  const updateBytes = base64ToUint8Array(updateBase64);
  Y.applyUpdate(noteDoc.doc, updateBytes);
}

/**
 * Apply a log file to a note.
 */
export function applyLogFile(noteId: string, logFileBase64: string): number {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  const fileBytes = base64ToUint8Array(logFileBase64);
  const parsed = parseLogFile(fileBytes);

  let applied = 0;
  for (const record of parsed.records) {
    Y.applyUpdate(noteDoc.doc, record.data);
    applied++;
  }

  return applied;
}

/**
 * Apply a log file and track it in the vector clock.
 */
export function applyLogFileWithTracking(
  noteId: string,
  logFileBase64: string,
  filename: string
): number {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  // Parse filename to get instanceId
  const parsedFilename = parseLogFilenameHelper(filename);
  if (!parsedFilename) {
    // Invalid filename format, apply anyway but don't track
    const fileBytes = base64ToUint8Array(logFileBase64);
    const parsed = parseLogFile(fileBytes);
    for (const record of parsed.records) {
      Y.applyUpdate(noteDoc.doc, record.data);
    }
    return parsed.records.length;
  }

  const { instanceId } = parsedFilename;

  // Get or create vector clock for this note
  let clock = noteVectorClocks.get(noteId);
  if (!clock) {
    clock = {};
    noteVectorClocks.set(noteId, clock);
  }

  const existingEntry = clock[instanceId];

  // Determine what to skip based on vector clock (matches desktop logic)
  let startSequence = 0;

  if (existingEntry && existingEntry.file === filename) {
    // Same file - start after last read sequence
    startSequence = existingEntry.sequence;
  } else if (existingEntry) {
    // Different file - check if this file is newer
    if (filename <= existingEntry.file) {
      // This file is older or same, skip entirely
      return 0;
    }
    // Newer file, read from beginning
    startSequence = 0;
  }

  // Parse and apply the log file
  const fileBytes = base64ToUint8Array(logFileBase64);
  const parsed = parseLogFile(fileBytes);

  let applied = 0;
  let maxSequence = startSequence;
  const lastOffset = fileBytes.length; // Estimate offset as full file length

  for (const record of parsed.records) {
    // Skip records we've already seen (by sequence)
    if (record.sequence <= startSequence) {
      continue;
    }

    // Apply update to doc
    Y.applyUpdate(noteDoc.doc, record.data);
    applied++;

    // Track the highest sequence seen
    if (record.sequence > maxSequence) {
      maxSequence = record.sequence;
    }
  }

  // Update vector clock if we read any new records (matches desktop)
  if (maxSequence > startSequence) {
    clock[instanceId] = {
      sequence: maxSequence,
      offset: lastOffset,
      file: filename,
    };
  }

  return applied;
}

/**
 * Apply multiple log files in a single bridge call.
 * Used for batch loading to reduce bridge overhead.
 *
 * @param noteId - The note ID
 * @param logFiles - Array of {path, base64} objects (from Swift prepareLogFilesForBridge)
 * @param useTracking - Whether to use vector clock tracking
 * @returns Total number of records applied
 */
export function applyMultipleLogFiles(
  noteId: string,
  logFiles: Array<{ path: string; base64: string }>,
  useTracking: boolean
): number {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  let totalApplied = 0;

  for (const logFile of logFiles) {
    try {
      // Extract filename from path for tracking
      const filename = logFile.path.split('/').pop() || logFile.path;

      if (useTracking) {
        // Use tracking to skip already-seen records
        const applied = applyLogFileWithTracking(noteId, logFile.base64, filename);
        totalApplied += applied;
      } else {
        // Apply without tracking
        const applied = applyLogFile(noteId, logFile.base64); // adr-lint-ignore: use-tracking-log-apply
        totalApplied += applied;
      }
    } catch (error) {
      // Log error but continue with other files
      console.warn(`[ios-bridge] Error applying log file ${logFile.path}: ${String(error)}`);
    }
  }

  return totalApplied;
}

/**
 * Get the document state as base64.
 */
export function getDocumentState(noteId: string): string {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  // Debug: log comment info when getting state
  const commentsSize = noteDoc.comments.size;
  console.log(
    '[ios-bridge] getDocumentState: note',
    noteId,
    'has',
    commentsSize,
    'comments in Y.Map'
  );

  const stateBytes = Y.encodeStateAsUpdate(noteDoc.doc);
  return uint8ArrayToBase64(stateBytes);
}

/**
 * Extract title from a state snapshot.
 */
export function extractTitle(stateBase64: string): string {
  const stateBytes = base64ToUint8Array(stateBase64);

  // Create a temporary doc to decode the state
  const tempDoc = new Y.Doc();
  Y.applyUpdate(tempDoc, stateBytes);

  // Extract the fragment and get the title
  const fragment = tempDoc.getXmlFragment('content');
  const title = extractTitleFromFragment(fragment);

  tempDoc.destroy();
  return title;
}

/**
 * Extract content text from a state snapshot.
 */
export function extractContent(stateBase64: string): string {
  const stateBytes = base64ToUint8Array(stateBase64);
  // Create a temporary doc to decode the state
  const tempDoc = new Y.Doc();
  Y.applyUpdate(tempDoc, stateBytes);
  // Extract all text content from the fragment
  const fragment = tempDoc.getXmlFragment('content');
  let contentText = '';

  // Recursively extract text from elements
  const extractText = (elem: Y.XmlElement): string => {
    let text = '';
    elem.forEach((child) => {
      if (child instanceof Y.XmlText) {
        text += String(child.toString());
      } else if (child instanceof Y.XmlElement) {
        text += extractText(child);
      }
    });
    return text;
  };

  // Iterate through all top-level items
  fragment.forEach((item) => {
    if (item instanceof Y.XmlText) {
      contentText += String(item.toString()) + '\n';
    } else if (item instanceof Y.XmlElement) {
      contentText += extractText(item) + '\n';
    }
  });

  tempDoc.destroy();
  return contentText;
}

/**
 * Extract note metadata from an open note.
 */
export function extractNoteMetadata(noteId: string): NoteInfo {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  const metadata = noteDoc.metadata;
  const content = noteDoc.content;
  const isTask = (metadata.get('isTask') as boolean | undefined) ?? false;

  // Log CRDT content structure for tasks
  if (isTask) {
    console.log(`[ios-bridge] Extracting metadata for task: ${noteId}`);
    console.log(`[ios-bridge] Content fragment length: ${content.length}`);
    console.log(`[ios-bridge] Content structure:`);
    content.forEach((item, index) => {
      if (item instanceof Y.XmlElement) {
        console.log(`  [${index}] XmlElement nodeName="${item.nodeName}"`);
        let itemText = '';
        item.forEach((child) => {
          if (child instanceof Y.XmlText) {
            itemText += String(child.toString());
          }
        });
        console.log(
          `      Text content: "${itemText.substring(0, 100)}${itemText.length > 100 ? '...' : ''}"`
        );
      } else if (item instanceof Y.XmlText) {
        const text = String(item.toString());
        console.log(
          `  [${index}] XmlText: "${text.substring(0, 100)}${text.length > 100 ? '...' : ''}"`
        );
      }
    });
  }

  // Extract title using the helper
  const title = extractTitleFromFragment(content);

  // Extract preview text (first ~200 chars of content)
  let previewText = '';
  const extractText = (elem: Y.XmlElement): string => {
    let text = '';
    elem.forEach((child) => {
      if (child instanceof Y.XmlText) {
        text += String(child.toString());
      } else if (child instanceof Y.XmlElement) {
        text += extractText(child);
      }
    });
    return text;
  };

  // Skip first paragraph (title) and get content preview
  let isFirst = true;
  content.forEach((item) => {
    if (isFirst) {
      isFirst = false;
      return; // Skip title
    }
    if (item instanceof Y.XmlText) {
      previewText += String(item.toString()) + ' ';
    } else if (item instanceof Y.XmlElement) {
      previewText += extractText(item) + ' ';
    }
  });
  const preview = previewText.trim().slice(0, 200);

  if (isTask) {
    console.log(`[ios-bridge] Extracted title: "${title}"`);
    console.log(
      `[ios-bridge] Extracted preview: "${preview.substring(0, 100)}${preview.length > 100 ? '...' : ''}"`
    );
  }

  const now = Date.now();
  return {
    id: (metadata.get('id') as string) ?? noteId,
    title,
    preview,
    folderId: (metadata.get('folderId') as string | null) ?? null,
    created: (metadata.get('created') as number) ?? now,
    modified: (metadata.get('modified') as number) ?? now,
    deleted: (metadata.get('deleted') as boolean) ?? false,
    pinned: (metadata.get('pinned') as boolean) ?? false,
  };
}

/**
 * Extract headings from an open note.
 */
export function extractHeadings(noteId: string): HeadingInfo[] {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  return extractHeadingsFromFragment(noteDoc.content);
}

/**
 * Extract image references from an open note.
 */
export function extractImageReferences(noteId: string): ImageReference[] {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  const content = noteDoc.content;
  const images: ImageReference[] = [];

  // Recursively find image nodes
  const findImages = (elem: Y.XmlElement | Y.XmlFragment) => {
    elem.forEach((child) => {
      if (child instanceof Y.XmlElement) {
        if (child.nodeName === 'notecoveImage') {
          const attrs = child.getAttributes();
          if (attrs.imageId && attrs.sdId) {
            images.push({
              imageId: attrs.imageId as string,
              sdId: attrs.sdId as string,
              alt: (attrs.alt as string) || '',
            });
          }
        }
        findImages(child);
      }
    });
  };

  findImages(content);
  return images;
}

/**
 * Close a note.
 */
export function closeNote(noteId: string): void {
  // Reference counting: decrement ref count, only close if 0
  const count = noteRefCounts.get(noteId) ?? 1;
  if (count > 1) {
    noteRefCounts.set(noteId, count - 1);
    return;
  }

  // Ref count is 1 or 0, close the note
  noteRefCounts.delete(noteId);

  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    return; // Note not open, nothing to do
  }

  noteDoc.doc.destroy();
  openNotes.delete(noteId);
  noteVectorClocks.delete(noteId);
}

/**
 * Check if a note is open.
 */
export function isNoteOpen(noteId: string): boolean {
  return openNotes.has(noteId);
}

/**
 * Get the vector clock for a note as JSON.
 */
export function getVectorClock(noteId: string): string {
  const clock = noteVectorClocks.get(noteId);
  if (!clock) {
    return '{}';
  }
  return JSON.stringify(clock);
}

/**
 * Move a note to a folder.
 */
export function moveNoteToFolder(noteId: string, folderId: string | null): string {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  // Capture state vector before mutation
  const sv = Y.encodeStateVector(noteDoc.doc);

  noteDoc.metadata.set('folderId', folderId);
  noteDoc.metadata.set('modified', Date.now());

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  return uint8ArrayToBase64(update);
}

/**
 * Set pinned state for a note.
 */
export function setPinned(noteId: string, pinned: boolean): string {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  // Capture state vector before mutation
  const sv = Y.encodeStateVector(noteDoc.doc);

  noteDoc.metadata.set('pinned', pinned);
  noteDoc.metadata.set('modified', Date.now());

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  return uint8ArrayToBase64(update);
}

/**
 * Mark a note as deleted (soft delete).
 */
export function markNoteDeleted(noteId: string): string {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  // Capture state vector before mutation
  const sv = Y.encodeStateVector(noteDoc.doc);

  noteDoc.metadata.set('deleted', true);
  noteDoc.metadata.set('modified', Date.now());

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  return uint8ArrayToBase64(update);
}

/**
 * Restore a deleted note.
 */
export function markNoteRestored(noteId: string): string {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  // Capture state vector before mutation
  const sv = Y.encodeStateVector(noteDoc.doc);

  noteDoc.metadata.set('deleted', false);
  noteDoc.metadata.set('modified', Date.now());

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  return uint8ArrayToBase64(update);
}

/**
 * Load a note from cached state and initialize vector clock.
 */
export function loadNoteFromCache(
  noteId: string,
  cachedStateBase64: string,
  vectorClockJson: string
): boolean {
  try {
    // Create the note if not already open, with ref counting
    if (openNotes.has(noteId)) {
      const count = noteRefCounts.get(noteId) ?? 1;
      noteRefCounts.set(noteId, count + 1);
    } else {
      const noteDoc = new NoteDoc(noteId);
      openNotes.set(noteId, noteDoc);
      noteRefCounts.set(noteId, 1);
    }

    const noteDoc = openNotes.get(noteId)!;

    // Apply cached state
    const stateBytes = base64ToUint8Array(cachedStateBase64);
    Y.applyUpdate(noteDoc.doc, stateBytes);

    // Debug: check comments after loading cache
    console.log(
      '[ios-bridge] loadNoteFromCache: loaded note',
      noteId,
      'with',
      noteDoc.comments.size,
      'comments in cache'
    );

    // Initialize vector clock from JSON (desktop format: {instanceId: {sequence, offset, file}})
    const vectorClock = JSON.parse(vectorClockJson) as VectorClock;
    noteVectorClocks.set(noteId, vectorClock);

    return true;
  } catch (error) {
    console.log(`[ios-bridge] Failed to load note from cache: ${String(error)}`);
    return false;
  }
}

/**
 * Check if a log file should be applied based on vector clock.
 */
export function shouldApplyLogFile(
  vectorClockJson: string,
  filename: string,
  instanceId: string
): { shouldApply: boolean; startSequence: number } {
  try {
    const vectorClock = JSON.parse(vectorClockJson) as VectorClock;
    const existingEntry = vectorClock[instanceId];

    if (!existingEntry) {
      // No record from this instance, apply all
      return { shouldApply: true, startSequence: 0 };
    }

    if (existingEntry.file === filename) {
      // Same file - might have new records after our sequence
      return { shouldApply: true, startSequence: existingEntry.sequence };
    }

    // Different file - compare filenames (contain timestamps)
    if (filename <= existingEntry.file) {
      // This file is older or same as one we've processed, skip entirely
      return { shouldApply: false, startSequence: 0 };
    }

    // Newer file, apply from beginning
    return { shouldApply: true, startSequence: 0 };
  } catch {
    // Invalid JSON, consider file new
    return { shouldApply: true, startSequence: 0 };
  }
}

/**
 * Get delta update from current state.
 */
export function getDeltaUpdate(noteId: string): string {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  // Get state vector as base64
  const sv = Y.encodeStateVector(noteDoc.doc);
  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  return uint8ArrayToBase64(update);
}
