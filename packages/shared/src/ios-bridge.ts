/**
 * iOS Bridge Entry Point
 *
 * This file serves as the entry point for the bundled JavaScript that runs
 * in JavaScriptCore on iOS. It exposes a global NoteCoveBridge object that
 * Swift can call into.
 *
 * All I/O operations (file reads/writes) are delegated back to Swift via
 * callbacks. This keeps the JavaScript pure and testable.
 */

import * as Y from 'yjs';
import {
  NoteDoc,
  FolderTreeDoc,
  extractTitleFromFragment,
  parseUpdateFilename,
  generateUpdateFilename,
  parseSnapshotFilename,
  parsePackFilename,
  UpdateType,
  type UpdateFileMetadata,
  type SnapshotFileMetadata,
  type PackFileMetadata,
} from './crdt';
import { extractHeadingsFromFragment, type HeadingInfo } from './utils/heading-extractor';
import { parseLogFile, createLogFile } from './storage/binary-format';
import { generateCompactId } from './utils/uuid-encoding';

// Types for folder data exposed to Swift
interface FolderInfo {
  id: string;
  name: string;
  parentId: string | null;
  sdId: string;
  order: number;
  deleted: boolean;
}

// Types for note metadata exposed to Swift
interface NoteInfo {
  id: string;
  title: string;
  preview: string;
  folderId: string | null;
  created: number; // Unix timestamp in ms
  modified: number; // Unix timestamp in ms
  deleted: boolean;
  pinned: boolean;
}

// Types for image references in notes
interface ImageReference {
  imageId: string;
  sdId: string;
  alt: string;
}

// Types for the bridge interface
interface NoteCoveBridge {
  // Note operations
  createNote(noteId: string): void;
  applyUpdate(noteId: string, updateBase64: string): void;
  applyLogFile(noteId: string, logFileBase64: string): number; // Returns number of updates applied
  getDocumentState(noteId: string): string;
  extractTitle(stateBase64: string): string;
  extractContent(stateBase64: string): string;
  extractNoteMetadata(noteId: string): NoteInfo; // Extract metadata from loaded note
  extractContentAsHTML(noteId: string): string; // Get note content as HTML for rendering
  extractImageReferences(noteId: string): ImageReference[]; // Get all image references in note
  extractHeadings(noteId: string): HeadingInfo[]; // Get all headings from note for link autocomplete
  closeNote(noteId: string): void;

  // Folder tree operations
  createFolderTree(sdId: string): void;
  loadFolderTree(sdId: string, stateBase64: string): void;
  applyFolderTreeUpdate(sdId: string, updateBase64: string): void;
  applyFolderTreeLogFile(sdId: string, logFileBase64: string): number; // Returns number of updates applied
  getFolderTreeState(sdId: string): string;
  extractFolders(sdId: string): FolderInfo[];
  closeFolderTree(sdId: string): void;

  // File name parsing utilities
  parseUpdateFilename(filename: string): UpdateFileMetadata | null;
  generateUpdateFilename(
    type: UpdateType,
    instanceId: string,
    documentId: string,
    timestamp?: number,
    sequence?: number
  ): string;
  parseSnapshotFilename(filename: string): SnapshotFileMetadata | null;
  parsePackFilename(filename: string): PackFileMetadata | null;

  // Log file creation utilities
  createLogFileFromUpdate(updateBase64: string, timestamp: number, sequence?: number): string;
  generateLogFilename(profileId: string, instanceId: string, timestamp: number): string;

  // ID generation
  generateNoteId(): string;

  // Memory management
  clearDocumentCache(): void;
  getOpenDocumentCount(): number;

  // Internal state
  _openNotes: Map<string, Y.Doc>;
  _openFolderTrees: Map<string, Y.Doc>;
}

// Initialize the global bridge object
declare global {
  var NoteCoveBridge: NoteCoveBridge | undefined;
  interface Window {
    NoteCoveBridge: NoteCoveBridge;
  }

  // File I/O functions exposed from Swift
  function _swiftReadFile(path: string): string | null;
  function _swiftWriteFile(path: string, base64Data: string): boolean;
  function _swiftDeleteFile(path: string): boolean;
  function _swiftListFiles(directory: string, pattern: string | null): string[];
  function _swiftFileExists(path: string): boolean;
  function _swiftCreateDirectory(path: string): boolean;
}

// Storage for open documents
const openNotes = new Map<string, Y.Doc>();
const openFolderTrees = new Map<string, Y.Doc>();

// Utility: Base64 encoding/decoding
function base64ToUint8Array(base64: string): Uint8Array {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binaryString = '';
  for (let i = 0; i < bytes.length; i++) {
    binaryString += String.fromCharCode(bytes[i]);
  }
  return btoa(binaryString);
}

// ==================== File I/O Wrappers ====================

/**
 * Read a file from the file system
 * @param path Absolute path to the file
 * @returns File contents as Uint8Array, or null if file doesn't exist
 */
export function readFile(path: string): Uint8Array | null {
  const base64 = _swiftReadFile(path);
  if (!base64) {
    return null;
  }
  return base64ToUint8Array(base64);
}

/**
 * Write a file to the file system (atomic write)
 * @param path Absolute path to the file
 * @param data File contents
 * @returns true on success, false on failure
 */
export function writeFile(path: string, data: Uint8Array): boolean {
  const base64 = uint8ArrayToBase64(data);
  return _swiftWriteFile(path, base64);
}

/**
 * Delete a file from the file system
 * @param path Absolute path to the file
 * @returns true on success, false on failure
 */
export function deleteFile(path: string): boolean {
  return _swiftDeleteFile(path);
}

/**
 * List files in a directory, optionally filtered by pattern
 * @param directory Absolute path to the directory
 * @param pattern Optional glob pattern (e.g., "*.yjson")
 * @returns Array of absolute file paths
 */
export function listFiles(directory: string, pattern?: string): string[] {
  return _swiftListFiles(directory, pattern ?? null);
}

/**
 * Check if a file exists
 * @param path Absolute path to check
 * @returns true if file exists, false otherwise
 */
export function fileExists(path: string): boolean {
  return _swiftFileExists(path);
}

/**
 * Create a directory (with intermediate directories)
 * @param path Absolute path to the directory
 * @returns true on success, false on failure
 */
export function createDirectory(path: string): boolean {
  return _swiftCreateDirectory(path);
}

// Create the bridge object
const bridge: NoteCoveBridge = {
  // ==================== Note Operations ====================

  createNote(noteId: string): void {
    if (openNotes.has(noteId)) {
      throw new Error(`Note ${noteId} is already open`);
    }

    const noteDoc = new NoteDoc(noteId);
    // Note: We don't call initializeNote() here because we don't have metadata yet
    // The note structure will be initialized when first edited

    openNotes.set(noteId, noteDoc.doc);
  },

  applyUpdate(noteId: string, updateBase64: string): void {
    const doc = openNotes.get(noteId);
    if (!doc) {
      throw new Error(`Note ${noteId} is not open`);
    }

    const updateBytes = base64ToUint8Array(updateBase64);
    Y.applyUpdate(doc, updateBytes);
  },

  applyLogFile(noteId: string, logFileBase64: string): number {
    const doc = openNotes.get(noteId);
    if (!doc) {
      throw new Error(`Note ${noteId} is not open`);
    }

    const fileBytes = base64ToUint8Array(logFileBase64);
    const parsed = parseLogFile(fileBytes);

    let applied = 0;
    for (const record of parsed.records) {
      Y.applyUpdate(doc, record.data);
      applied++;
    }

    return applied;
  },

  getDocumentState(noteId: string): string {
    const doc = openNotes.get(noteId);
    if (!doc) {
      throw new Error(`Note ${noteId} is not open`);
    }

    const stateBytes = Y.encodeStateAsUpdate(doc);
    return uint8ArrayToBase64(stateBytes);
  },

  extractTitle(stateBase64: string): string {
    console.log('[Bridge] ========== extractTitle called ==========');
    console.log('[Bridge] State base64 length:', stateBase64.length);

    const stateBytes = base64ToUint8Array(stateBase64);
    console.log('[Bridge] State bytes length:', stateBytes.length);

    // Create a temporary doc to decode the state
    const tempDoc = new Y.Doc();
    console.log('[Bridge] Created temporary Y.Doc');

    Y.applyUpdate(tempDoc, stateBytes);
    console.log('[Bridge] Applied update to temporary doc');

    // Extract the fragment and get the title
    const fragment = tempDoc.getXmlFragment('content');
    console.log('[Bridge] Got fragment "content", length:', fragment.length);

    const title = extractTitleFromFragment(fragment);
    console.log('[Bridge] extractTitleFromFragment returned:', title);

    tempDoc.destroy();
    console.log('[Bridge] Destroyed temporary doc');
    console.log('[Bridge] ========== extractTitle complete ==========');
    return title;
  },

  extractContent(stateBase64: string): string {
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
  },

  extractNoteMetadata(noteId: string): NoteInfo {
    const doc = openNotes.get(noteId);
    if (!doc) {
      throw new Error(`Note ${noteId} is not open`);
    }

    const metadata = doc.getMap('metadata');
    const content = doc.getXmlFragment('content');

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
  },

  extractContentAsHTML(noteId: string): string {
    const doc = openNotes.get(noteId);
    if (!doc) {
      throw new Error(`Note ${noteId} is not open`);
    }

    const content = doc.getXmlFragment('content');

    // Convert Y.XmlFragment to HTML
    const convertToHTML = (elem: Y.XmlElement | Y.XmlText): string => {
      if (elem instanceof Y.XmlText) {
        let text: string = String(elem.toString());
        // Apply marks (bold, italic, etc.)
        const attrs = elem.getAttributes();
        if (attrs.bold) text = `<strong>${text}</strong>`;
        if (attrs.italic) text = `<em>${text}</em>`;
        if (attrs.underline) text = `<u>${text}</u>`;
        if (attrs.strike) text = `<s>${text}</s>`;
        if (attrs.code) text = `<code>${text}</code>`;
        return text;
      }

      const tagName = elem.nodeName;
      let html = '';

      // Get attributes
      const attrs = elem.getAttributes();

      // Handle specific node types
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
            if (child instanceof Y.XmlElement) {
              html += convertToHTML(child);
            }
          });
          html += '</ul>';
          break;

        case 'orderedList':
          html = '<ol>';
          elem.forEach((child) => {
            if (child instanceof Y.XmlElement) {
              html += convertToHTML(child);
            }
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
            if (child instanceof Y.XmlElement) {
              html += convertToHTML(child);
            }
          });
          html += '</div>';
          break;

        case 'taskItem': {
          // Support tri-state: 'unchecked', 'checked', 'nope' (or legacy 'true'/'false')
          const checked = attrs.checked as string | boolean | undefined;
          let state: 'unchecked' | 'checked' | 'nope' = 'unchecked';
          if (checked === 'checked' || checked === 'true' || checked === true) {
            state = 'checked';
          } else if (checked === 'nope') {
            state = 'nope';
          }
          const isCompleted = state === 'checked' || state === 'nope';
          const checkboxClass = `task-checkbox task-checkbox-${state}`;
          const contentClass = isCompleted ? 'task-content completed' : 'task-content';
          html = `<div class="task-item" data-checked="${state}">`;
          html += `<span class="${checkboxClass}"></span>`;
          html += `<span class="${contentClass}">`;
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
          // Image src will be replaced on iOS side with local file path
          html = `<img src="${src}" alt="${alt}" title="${title}" class="note-image">`;
          break;
        }

        case 'notecoveImage': {
          // NoteCove image node - stored in SD media folder
          // Output with data attributes for Swift to resolve
          const imageId = attrs.imageId || '';
          const sdId = attrs.sdId || '';
          const imgAlt = attrs.alt || '';
          const caption = attrs.caption || '';
          const width = attrs.width || '';

          // Use a custom URL scheme that WKWebView's scheme handler will intercept
          // Format: notecove://image/{sdId}/{imageId}
          let imgHtml = `<figure class="notecove-image" data-image-id="${imageId}" data-sd-id="${sdId}">`;
          imgHtml += `<img src="notecove://image/${sdId}/${imageId}" alt="${imgAlt}"`;
          if (width) {
            imgHtml += ` style="width: ${width}"`;
          }
          imgHtml += ` class="notecove-image-element">`;
          if (caption) {
            imgHtml += `<figcaption>${caption}</figcaption>`;
          }
          imgHtml += '</figure>';
          html = imgHtml;
          break;
        }

        case 'table':
          html = '<table>';
          elem.forEach((child) => {
            if (child instanceof Y.XmlElement) {
              html += convertToHTML(child);
            }
          });
          html += '</table>';
          break;

        case 'tableRow':
          html = '<tr>';
          elem.forEach((child) => {
            if (child instanceof Y.XmlElement) {
              html += convertToHTML(child);
            }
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
          // Generic element handling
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
  },

  extractImageReferences(noteId: string): ImageReference[] {
    const doc = openNotes.get(noteId);
    if (!doc) {
      throw new Error(`Note ${noteId} is not open`);
    }

    const content = doc.getXmlFragment('content');
    const images: ImageReference[] = [];

    // Recursively find all notecoveImage nodes
    const findImages = (elem: Y.XmlElement | Y.XmlText): void => {
      if (elem instanceof Y.XmlText) {
        return;
      }

      const tagName = elem.nodeName;
      if (tagName === 'notecoveImage') {
        const attrs = elem.getAttributes();
        const imageId = attrs.imageId;
        const sdId = attrs.sdId;
        if (imageId && sdId) {
          images.push({
            imageId: String(imageId),
            sdId: String(sdId),
            alt: String(attrs.alt || ''),
          });
        }
      }

      // Recurse into children
      elem.forEach((child) => {
        if (child instanceof Y.XmlElement) {
          findImages(child);
        }
      });
    };

    content.forEach((item) => {
      if (item instanceof Y.XmlElement) {
        findImages(item);
      }
    });

    return images;
  },

  extractHeadings(noteId: string): HeadingInfo[] {
    const doc = openNotes.get(noteId);
    if (!doc) {
      throw new Error(`Note ${noteId} is not open`);
    }

    const content = doc.getXmlFragment('content');
    return extractHeadingsFromFragment(content);
  },

  closeNote(noteId: string): void {
    const doc = openNotes.get(noteId);
    if (!doc) {
      return; // Already closed
    }

    doc.destroy();
    openNotes.delete(noteId);
  },

  // ==================== Folder Tree Operations ====================

  createFolderTree(sdId: string): void {
    if (openFolderTrees.has(sdId)) {
      throw new Error(`Folder tree for SD ${sdId} is already open`);
    }

    const folderTree = new FolderTreeDoc(sdId);
    openFolderTrees.set(sdId, folderTree.doc);
  },

  loadFolderTree(sdId: string, stateBase64: string): void {
    if (openFolderTrees.has(sdId)) {
      throw new Error(`Folder tree for SD ${sdId} is already open`);
    }

    const folderTree = new FolderTreeDoc(sdId);
    const stateBytes = base64ToUint8Array(stateBase64);
    Y.applyUpdate(folderTree.doc, stateBytes);

    openFolderTrees.set(sdId, folderTree.doc);
  },

  applyFolderTreeUpdate(sdId: string, updateBase64: string): void {
    const doc = openFolderTrees.get(sdId);
    if (!doc) {
      throw new Error(`Folder tree for SD ${sdId} is not open`);
    }

    const updateBytes = base64ToUint8Array(updateBase64);
    Y.applyUpdate(doc, updateBytes);
  },

  applyFolderTreeLogFile(sdId: string, logFileBase64: string): number {
    const doc = openFolderTrees.get(sdId);
    if (!doc) {
      throw new Error(`Folder tree for SD ${sdId} is not open`);
    }

    const fileBytes = base64ToUint8Array(logFileBase64);
    const parsed = parseLogFile(fileBytes);

    let applied = 0;
    for (const record of parsed.records) {
      Y.applyUpdate(doc, record.data);
      applied++;
    }

    return applied;
  },

  getFolderTreeState(sdId: string): string {
    const doc = openFolderTrees.get(sdId);
    if (!doc) {
      throw new Error(`Folder tree for SD ${sdId} is not open`);
    }

    const stateBytes = Y.encodeStateAsUpdate(doc);
    return uint8ArrayToBase64(stateBytes);
  },

  closeFolderTree(sdId: string): void {
    const doc = openFolderTrees.get(sdId);
    if (!doc) {
      return; // Already closed
    }

    doc.destroy();
    openFolderTrees.delete(sdId);
  },

  extractFolders(sdId: string): FolderInfo[] {
    const doc = openFolderTrees.get(sdId);
    if (!doc) {
      throw new Error(`Folder tree for SD ${sdId} is not open`);
    }

    const foldersMap = doc.getMap<Y.Map<unknown>>('folders');
    const result: FolderInfo[] = [];

    foldersMap.forEach((folderMap) => {
      result.push({
        id: folderMap.get('id') as string,
        name: folderMap.get('name') as string,
        parentId: (folderMap.get('parentId') as string | null) ?? null,
        sdId: folderMap.get('sdId') as string,
        order: folderMap.get('order') as number,
        deleted: folderMap.get('deleted') as boolean,
      });
    });

    // Sort by order, then by name for stability
    result.sort((a, b) => {
      if (a.order !== b.order) {
        return a.order - b.order;
      }
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    });

    return result;
  },

  // ==================== File Name Utilities ====================

  parseUpdateFilename(filename: string): UpdateFileMetadata | null {
    return parseUpdateFilename(filename);
  },

  generateUpdateFilename(
    type: UpdateType,
    instanceId: string,
    documentId: string,
    timestamp?: number,
    sequence?: number
  ): string {
    return generateUpdateFilename(type, instanceId, documentId, timestamp, sequence);
  },

  parseSnapshotFilename(filename: string): SnapshotFileMetadata | null {
    return parseSnapshotFilename(filename);
  },

  parsePackFilename(filename: string): PackFileMetadata | null {
    return parsePackFilename(filename);
  },

  /**
   * Create a log file from an update and return as base64.
   * Used to save editor changes to disk.
   *
   * @param updateBase64 - The Yjs update as base64 string
   * @param timestamp - Timestamp for the record
   * @param sequence - Sequence number for the record (default 1)
   * @returns Base64-encoded log file ready to write to disk
   */
  createLogFileFromUpdate(updateBase64: string, timestamp: number, sequence: number = 1): string {
    const updateBytes = base64ToUint8Array(updateBase64);
    const logData = createLogFile([{ timestamp, sequence, data: updateBytes }]);
    return uint8ArrayToBase64(logData);
  },

  /**
   * Generate a log filename for a note update.
   *
   * Format: {profileId}_{instanceId}_{timestamp}.crdtlog
   * This matches the desktop format for cross-platform sync compatibility.
   *
   * @param profileId - The profile ID (typically the SD ID on iOS)
   * @param instanceId - The instance ID (device identifier)
   * @param timestamp - Timestamp for the filename
   * @returns Filename like "profileId_instanceId_timestamp.crdtlog"
   */
  generateLogFilename(profileId: string, instanceId: string, timestamp: number): string {
    return `${profileId}_${instanceId}_${timestamp}.crdtlog`;
  },

  // ==================== ID Generation ====================

  generateNoteId(): string {
    return generateCompactId();
  },

  // ==================== Memory Management ====================

  clearDocumentCache(): void {
    // Close all open notes
    for (const doc of openNotes.values()) {
      doc.destroy();
    }
    openNotes.clear();

    // Close all open folder trees
    for (const doc of openFolderTrees.values()) {
      doc.destroy();
    }
    openFolderTrees.clear();
  },

  getOpenDocumentCount(): number {
    return openNotes.size + openFolderTrees.size;
  },

  // Internal state (exposed for debugging)
  _openNotes: openNotes,
  _openFolderTrees: openFolderTrees,
};

// Expose to global scope
// For JavaScriptCore and other environments, use globalThis
globalThis.NoteCoveBridge = bridge;

// Export for testing
export default bridge;
