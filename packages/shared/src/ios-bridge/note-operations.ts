/**
 * iOS Bridge Note Operations
 *
 * Note CRDT operations for the iOS bridge.
 */

import { isLogFileCoveredByClock } from '../storage/log-file-order.js';
import * as Y from 'yjs';
import {
  NoteDoc,
  extractTitleFromFragment,
  extractTextFromFragment,
  extractSnippet,
} from '../crdt/index.js';
import { parseLogFile } from '../storage/binary-format.js';
import { extractHeadingsFromFragment, type HeadingInfo } from '../utils/heading-extractor.js';
import type { NoteInfo, ImageReference, VectorClock } from './types.js';
import { base64ToUint8Array, uint8ArrayToBase64 } from './utils.js';
import { parseLogFilenameHelper } from './file-utils.js';
import { openNotes, noteRefCounts, noteVectorClocks } from './state.js';

/**
 * Initialize a newly-created note CRDT document with all required metadata.
 *
 * Must be called immediately after createNote() when creating a new note on iOS.
 * Sets id, sdId, folderId, created/modified timestamps, and isTask=false so that
 * extractNoteMetadata returns a valid (non-deleted) note.
 *
 * @param noteId - The note ID (must be open via createNote() first)
 * @param opts - Note initialization options
 * @returns Object with updateBase64 for persisting to filesystem
 * @throws Error if note is not open
 */
export function initializeNote(
  noteId: string,
  opts: {
    id: string;
    sdId: string;
    folderId: string | null;
    created: number;
    modified: number;
  }
): { updateBase64: string } {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  noteDoc.initializeNote({
    id: opts.id,
    sdId: opts.sdId,
    isTask: false,
    projectId: null,
    folderId: opts.folderId,
    created: opts.created,
    modified: opts.modified,
    deleted: false,
    pinned: false,
    title: null,
    stateId: null,
    priority: null,
    typeId: null,
    parentTaskId: null,
    boardPositions: null,
    listPosition: null,
    folderListPosition: null,
    assigneeId: null,
  });

  // New-document creation: encodeStateAsUpdate without a state vector is intentional here.
  // The document was just created empty via createNote(), so the full state IS the delta.
  // See ADR Storage_Implementation_Tenets.md.
  const update = Y.encodeStateAsUpdate(noteDoc.doc);
  return { updateBase64: uint8ArrayToBase64(update) };
}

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
    if (isLogFileCoveredByClock(filename, existingEntry.file)) {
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
 * Get the Yjs state vector for an open note, base64-encoded.
 * Used by the MPC peer sync protocol to compute what the remote peer is missing.
 */
export function getNoteStateVector(noteId: string): string {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) throw new Error(`Note ${noteId} is not open`);
  const sv = Y.encodeStateVector(noteDoc.doc);
  return uint8ArrayToBase64(sv);
}

/**
 * Compute the Yjs update containing all ops not present in the remote state vector.
 * Returns base64-encoded update, or empty string if nothing to send.
 */
export function getMissingNoteUpdates(noteId: string, remoteStateVectorBase64: string): string {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) throw new Error(`Note ${noteId} is not open`);
  // Pass undefined for an empty state vector so Yjs uses its default (encode everything).
  // Passing new Uint8Array(0) would cause decodeStateVector to throw on the empty buffer.
  const remoteStateVector = remoteStateVectorBase64
    ? base64ToUint8Array(remoteStateVectorBase64)
    : undefined;
  const missing = Y.encodeStateAsUpdate(noteDoc.doc, remoteStateVector);
  return uint8ArrayToBase64(missing);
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
 * Insert a plain-text paragraph into an open note's content fragment.
 * Used by tests to create notes with content for HTML extraction testing.
 * Returns a base64-encoded Y.js update delta.
 */
export function insertParagraph(noteId: string, text: string): string {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  const sv = Y.encodeStateVector(noteDoc.doc);
  noteDoc.doc.transact(() => {
    const paragraph = new Y.XmlElement('paragraph');
    const textNode = new Y.XmlText();
    textNode.insert(0, text);
    paragraph.insert(0, [textNode]);
    noteDoc.content.insert(0, [paragraph]);
  });
  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  return uint8ArrayToBase64(update);
}

/**
 * Extract content as HTML from an open note.
 * Converts the Y.XmlFragment content to HTML string.
 */
export function extractContentAsHTML(noteId: string): string {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  const content = noteDoc.content;

  const convertToHTML = (elem: Y.XmlText | Y.XmlElement): string => {
    if (elem instanceof Y.XmlText) {
      let text = String(elem.toString());
      const attrs = elem.getAttributes();
      if (attrs.bold) text = `<strong>${text}</strong>`;
      if (attrs.italic) text = `<em>${text}</em>`;
      if (attrs.underline) text = `<u>${text}</u>`;
      if (attrs.strike) text = `<s>${text}</s>`;
      if (attrs.code) text = `<code>${text}</code>`;
      return text;
    }

    const tagName = elem.nodeName;
    const attrs = elem.getAttributes();
    let html = '';

    switch (tagName) {
      case 'paragraph':
        html = '<p>';
        elem.forEach((child) => {
          if (child instanceof Y.XmlText || child instanceof Y.XmlElement) {
            html += convertToHTML(child);
          }
        });
        html += '</p>';
        break;
      case 'heading': {
        const level = attrs.level || 1;
        html = `<h${level}>`;
        elem.forEach((child) => {
          if (child instanceof Y.XmlText || child instanceof Y.XmlElement) {
            html += convertToHTML(child);
          }
        });
        html += `</h${level}>`;
        break;
      }
      case 'bulletList':
        html = '<ul>';
        elem.forEach((child) => {
          if (child instanceof Y.XmlElement) html += convertToHTML(child);
        });
        html += '</ul>';
        break;
      case 'orderedList':
        html = '<ol>';
        elem.forEach((child) => {
          if (child instanceof Y.XmlElement) html += convertToHTML(child);
        });
        html += '</ol>';
        break;
      case 'listItem':
        html = '<li>';
        elem.forEach((child) => {
          if (child instanceof Y.XmlText || child instanceof Y.XmlElement) {
            html += convertToHTML(child);
          }
        });
        html += '</li>';
        break;
      case 'taskList':
        html = '<div class="task-list">';
        elem.forEach((child) => {
          if (child instanceof Y.XmlElement) html += convertToHTML(child);
        });
        html += '</div>';
        break;
      case 'taskItem': {
        const checked = attrs.checked;
        let state = 'unchecked';
        if (checked === 'checked' || checked === 'true' || checked === true) {
          state = 'checked';
        } else if (checked === 'nope') {
          state = 'nope';
        }
        const isCompleted = state === 'checked' || state === 'nope';
        html = `<div class="task-item" data-checked="${state}">`;
        html += `<span class="task-checkbox task-checkbox-${state}"></span>`;
        html += `<span class="${isCompleted ? 'task-content completed' : 'task-content'}">`;
        elem.forEach((child) => {
          if (child instanceof Y.XmlText || child instanceof Y.XmlElement) {
            html += convertToHTML(child);
          }
        });
        html += '</span></div>';
        break;
      }
      case 'blockquote':
        html = '<blockquote>';
        elem.forEach((child) => {
          if (child instanceof Y.XmlText || child instanceof Y.XmlElement) {
            html += convertToHTML(child);
          }
        });
        html += '</blockquote>';
        break;
      case 'codeBlock': {
        const lang = attrs.language || '';
        html = `<pre><code class="language-${lang}">`;
        elem.forEach((child) => {
          if (child instanceof Y.XmlText) {
            html += String(child.toString()).replace(/</g, '&lt;').replace(/>/g, '&gt;');
          }
        });
        html += '</code></pre>';
        break;
      }
      case 'horizontalRule':
        html = '<hr>';
        break;
      case 'image': {
        const src = attrs.src || '';
        const alt = attrs.alt || '';
        const title = attrs.title || '';
        html = `<img src="${src}" alt="${alt}" title="${title}" class="note-image">`;
        break;
      }
      case 'notecoveImage': {
        const imageId = attrs.imageId || '';
        const sdId = attrs.sdId || '';
        const imgAlt = attrs.alt || '';
        const caption = attrs.caption || '';
        const width = attrs.width || '';
        let imgHtml = `<figure class="notecove-image" data-image-id="${imageId}" data-sd-id="${sdId}">`;
        imgHtml += `<img src="notecove://image/${sdId}/${imageId}" alt="${imgAlt}"`;
        if (width) imgHtml += ` style="width: ${width}"`;
        imgHtml += ` class="notecove-image-element">`;
        if (caption) imgHtml += `<figcaption>${caption}</figcaption>`;
        imgHtml += '</figure>';
        html = imgHtml;
        break;
      }
      case 'table':
        html = '<table>';
        elem.forEach((child) => {
          if (child instanceof Y.XmlElement) html += convertToHTML(child);
        });
        html += '</table>';
        break;
      case 'tableRow':
        html = '<tr>';
        elem.forEach((child) => {
          if (child instanceof Y.XmlElement) html += convertToHTML(child);
        });
        html += '</tr>';
        break;
      case 'tableHeader':
        html = '<th>';
        elem.forEach((child) => {
          if (child instanceof Y.XmlText || child instanceof Y.XmlElement) {
            html += convertToHTML(child);
          }
        });
        html += '</th>';
        break;
      case 'tableCell':
        html = '<td>';
        elem.forEach((child) => {
          if (child instanceof Y.XmlText || child instanceof Y.XmlElement) {
            html += convertToHTML(child);
          }
        });
        html += '</td>';
        break;
      case 'hardBreak':
        html = '<br>';
        break;
      default:
        html = `<div class="${tagName}">`;
        elem.forEach((child) => {
          if (child instanceof Y.XmlText || child instanceof Y.XmlElement) {
            html += convertToHTML(child);
          }
        });
        html += '</div>';
    }
    return html;
  };

  let html = '';
  content.forEach((item) => {
    if (item instanceof Y.XmlText || item instanceof Y.XmlElement) {
      html += convertToHTML(item);
    }
  });
  return html;
}

/**
 * Extract content text from a state snapshot.
 */
export function extractContent(stateBase64: string): string {
  const stateBytes = base64ToUint8Array(stateBase64);
  const tempDoc = new Y.Doc();
  Y.applyUpdate(tempDoc, stateBytes);
  const fragment = tempDoc.getXmlFragment('content');
  const contentText = extractTextFromFragment(fragment);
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

  // Detect uninitialized/orphaned notes (e.g., from a failed duplicate operation where
  // the CRDT directory was partially created but metadata was never written).
  // Treat these as deleted so they don't appear as phantom "Untitled" notes in the list.
  if (!noteDoc.hasMetadata()) {
    const now = Date.now();
    return {
      id: noteId,
      title: 'Untitled',
      preview: '',
      folderId: null,
      created: now,
      modified: now,
      deleted: true,
      pinned: (metadata.get('pinned') as boolean | undefined) ?? false,
    };
  }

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

  // Extract preview text using shared utilities (strips formatting tags, skips title for notes)
  // Tasks store title in metadata, not in content fragment, so don't skip the first line
  const fullText = extractTextFromFragment(content);
  const preview = extractSnippet(fullText, 200, !isTask);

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
    if (isLogFileCoveredByClock(filename, existingEntry.file)) {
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
