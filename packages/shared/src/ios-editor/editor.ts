/**
 * iOS Editor - Main Entry Point
 *
 * The NoteCoveEditor object provides the API for Swift to interact with
 * the TipTap editor. This file initializes the editor with all extensions
 * and handles document loading/saving.
 */

import { Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { StarterKit } from '@tiptap/starter-kit';
import { Underline } from '@tiptap/extension-underline';
import { Table } from '@tiptap/extension-table';
import { TableRow } from '@tiptap/extension-table-row';
import { TableCell } from '@tiptap/extension-table-cell';
import { TableHeader } from '@tiptap/extension-table-header';
import { Placeholder } from '@tiptap/extension-placeholder';
import { Collaboration } from '@tiptap/extension-collaboration';
import * as Y from 'yjs';

// Internal utilities
import { postToSwift } from './swift-bridge.js';
import { base64ToUint8Array, uint8ArrayToBase64, perfLog } from './utils.js';

// Extensions
import {
  iOSInterNoteLink,
  setNoteTitle,
  setHeadingText,
  clearNoteTitleCache,
  setCurrentNoteId,
} from './extensions/inter-note-link.js';
import { iOSHashtag } from './extensions/hashtag.js';
import { iOSLinkAutocomplete, isLinkAutocompleteActive } from './extensions/link-autocomplete.js';
import {
  iOSAtMention,
  iOSMentionNode,
  handleDatePickerResult as handleMentionDatePickerResult,
  handleMentionUsersResult,
} from './extensions/mention.js';
import {
  iOSDateChip,
  handleDatePickerResult as handleDateChipResult,
} from './extensions/date-chip.js';
import {
  iOSOEmbedUnfurl,
  handleOEmbedResult,
  setOEmbedEditor,
} from './extensions/oembed-unfurl.js';
import { iOSCommentMark } from './extensions/comment-mark.js';
import { iOSEmoji } from './extensions/emoji.js';
import { iOSEmojiAutoreplace } from './extensions/emoji-autoreplace.js';
import {
  iOSWebLink,
  handleChipMetadataResponse,
  setWebLinkEditor,
  setIOSLinkDisplayPreference,
  getIOSLinkDisplayPreference,
  chipPluginKey,
} from './extensions/web-link.js';
import {
  iOSTaskLink,
  updateTaskLinkState,
  markTaskLinkBroken,
  clearTaskLinkCache as clearTaskLinkCacheExt,
  type TaskLinkData,
} from './extensions/task-link.js';
import {
  iOSFolderLink,
  clearFolderLinkCache as clearFolderLinkCacheExt,
} from './extensions/folder-link.js';
import { iOSTicketAutolink, isTicketAutolinkPickerActive } from './extensions/ticket-autolink.js';
import { resolveSwiftRequest } from './swift-bridge.js';

// Nodes
import { NotecoveImage } from './nodes/image.js';
import { NotecovePDF } from './nodes/pdf.js';
import { NotecoveFile } from './nodes/file.js';
import { NotecoveBulletList } from './nodes/bullet-list.js';
import { TriStateTaskItem } from './nodes/task-item.js';

// External shared modules
import { CollapsibleHeading } from '../extensions/ios-collapsible-heading.js';
import { CollapseDecorations } from '../extensions/ios-collapse-decorations.js';
import { iOSSearchAndReplace } from './extensions/search-and-replace.js';
import { Mathematics } from './extensions/mathematics.js';
import { getEmojiRegistry, loadBlobEmojis, type EmojiPack } from '../emojis/index.js';

// ============================================================================
// Module-level state
// ============================================================================

let editor: Editor | null = null;

/**
 * Test-only: the active editor's registered extension names. Collaboration's
 * yUndoManager-based undo/redo is incompatible with StarterKit's own prosemirror-history
 * "undoRedo" extension (both register an `undo`/`redo` command, and whichever one has
 * lower priority wins the merge - see StarterKit's `history` option below), so a lingering
 * "undoRedo" entry here means that bug has regressed.
 */
export function getExtensionNamesForTests(): string[] {
  return editor?.extensionManager.extensions.map((extension) => extension.name) ?? [];
}
let ydoc: Y.Doc | null = null;
let currentNoteId: string | null = null;
let currentItemType: 'note' | 'task' = 'note';
let originalStateVector: Uint8Array | null = null;
let isLoadingNote = false;

// Auto-save state
let autoSaveTimer: ReturnType<typeof setTimeout> | null = null;
const AUTO_SAVE_DELAY_MS = 300;

// ============================================================================
// Auto-save functions
// ============================================================================

function scheduleAutoSave(): void {
  // Skip if we're currently loading a note
  if (isLoadingNote) {
    return;
  }

  // Cancel any existing timer
  if (autoSaveTimer) {
    clearTimeout(autoSaveTimer);
  }

  // Schedule a new save
  autoSaveTimer = setTimeout(() => {
    performAutoSave();
  }, AUTO_SAVE_DELAY_MS);
}

function cancelAutoSave(): void {
  if (autoSaveTimer) {
    clearTimeout(autoSaveTimer);
    autoSaveTimer = null;
  }
}

function performAutoSave(): void {
  autoSaveTimer = null;

  if (!editor || !ydoc) {
    return;
  }

  // Don't save until loadFromYjs has set a baseline state vector.
  // Without it, encodeStateAsUpdate produces a full-state snapshot of the
  // entire ydoc — too large to be a useful incremental log entry, and the
  // load-time guarantee that originalStateVector reflects the persisted
  // state would not hold.
  if (!originalStateVector || !currentNoteId) {
    return;
  }

  try {
    // Encode the delta since the original state
    const update = Y.encodeStateAsUpdate(ydoc, originalStateVector);

    // A Yjs update with no new operations encodes as 2 bytes [0, 0].
    // Skip saving — nothing to persist, and we must NOT advance originalStateVector
    // or the caller's "flush before advancing baseline" pattern breaks.
    if (update.length <= 2) {
      return;
    }

    // Update the state vector for next save
    originalStateVector = Y.encodeStateVector(ydoc);

    const updateBase64 = uint8ArrayToBase64(update);

    // Extract title from the first block node so Swift can update the notes list
    // without waiting for saveSnapshotAndUpdateMetadata on navigation.
    // Skip for tasks — task titles are a separate field and must not be overwritten.
    const title =
      currentItemType === 'task'
        ? undefined
        : editor.state.doc.firstChild?.textContent?.trim() || undefined;

    // Send to Swift for persistence
    postToSwift('autoSave', {
      noteId: currentNoteId,
      updateBase64,
      ...(title ? { title } : {}),
    });
  } catch (error) {
    console.error('[NoteCoveEditor] Auto-save failed:', error);
  }
}

// ============================================================================
// NoteCoveEditor API
// ============================================================================

/** Scroll the current search match into view after decorations have been painted. */
function scrollToCurrentSearchResult() {
  requestAnimationFrame(() => {
    const el = document.querySelector<HTMLElement>(
      '.search-result-current, .link-search-result-current + .task-link, .link-search-result-current + .inter-note-link'
    );
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  });
}

/**
 * iOS Editor Bridge API
 *
 * This object is exposed to Swift via window.NoteCoveEditor.
 * Swift calls these methods to control the editor.
 */
export const NoteCoveEditor = {
  /**
   * Initialize the editor in a container element
   */
  init(containerId: string = 'editor') {
    const container = document.getElementById(containerId);
    if (!container) {
      postToSwift('error', { message: `Container #${containerId} not found` });
      return false;
    }

    // Initialize emoji registry
    try {
      const registry = getEmojiRegistry();
      console.log('[NoteCoveEditor] Emoji registry initialized:', registry.getStats());
    } catch (error) {
      console.error('[NoteCoveEditor] Failed to initialize emoji registry:', error);
    }

    // Inject emoji CSS
    if (!document.getElementById('emoji-styles')) {
      const style = document.createElement('style');
      style.id = 'emoji-styles';
      style.textContent = `
        .ProseMirror .emoji {
          display: inline-block;
          vertical-align: middle;
          font-size: 1.25em;
          line-height: 1;
        }
        .ProseMirror .emoji-unicode {
          font-family: 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', 'Android Emoji', 'EmojiSymbols';
        }
        .ProseMirror .emoji-custom {
          width: 1.25em;
          height: 1.25em;
          object-fit: contain;
        }
        .ProseMirror .emoji-hidden {
          display: none;
        }
        .ProseMirror .emoji-error {
          color: var(--danger-color, #d70015);
          font-style: italic;
          font-size: 0.8em;
        }
      `;
      document.head.appendChild(style);
    }

    // Create Y.Doc BEFORE editor - Collaboration extension needs it at init time
    ydoc = new Y.Doc();

    editor = new Editor({
      element: container,
      extensions: [
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        StarterKit.configure({
          heading: false, // Use CollapsibleHeading instead
          bulletList: false, // Use custom version that accepts taskItem
          link: false, // Use custom iOSWebLink extension
          underline: false, // Use the explicit Underline extension below instead
          // Disable built-in prosemirror-history - Collaboration uses yUndoManager.
          // (The option is "undoRedo", not "history" - StarterKit has no "history"
          // option, so that key was silently ignored and both undo/redo implementations
          // stayed registered; see gh#130 Phase 7 and editor-undo.test.ts.)
          undoRedo: false,
        } as any),
        CollapsibleHeading.configure({
          levels: [1, 2, 3],
        }),
        CollapseDecorations,
        NotecoveBulletList,
        Underline,
        TriStateTaskItem,
        Table.configure({
          resizable: false,
        }),
        TableRow,
        TableCell,
        TableHeader,
        iOSWebLink,
        NotecoveImage,
        NotecovePDF,
        NotecoveFile,
        Placeholder.configure({
          placeholder: 'Start writing...',
        }),
        Collaboration.configure({
          document: ydoc,
          field: 'content',
        }),
        iOSInterNoteLink,
        iOSHashtag,
        iOSMentionNode,
        iOSAtMention,
        iOSDateChip,
        iOSLinkAutocomplete,
        iOSOEmbedUnfurl,
        iOSCommentMark,
        iOSEmoji,
        iOSEmojiAutoreplace,
        iOSTaskLink,
        iOSFolderLink,
        iOSTicketAutolink,
        iOSSearchAndReplace,
        Mathematics.configure({ katexOptions: { throwOnError: false } }),
      ],
      editorProps: {
        attributes: {
          class: 'prose prose-sm sm:prose focus:outline-none',
          // Screen readers: one labelled multiline text area (WCAG 4.1.2)
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-label': 'Note editor',
        },
        handlePaste: (_view, event) => {
          const items = event.clipboardData?.items;
          if (!items) return false;

          for (let i = 0; i < items.length; i++) {
            const item = items[i];
            if (item.type.startsWith('image/')) {
              const blob = item.getAsFile();
              if (blob) {
                event.preventDefault();
                const reader = new FileReader();
                reader.onload = () => {
                  const base64 = (reader.result as string).split(',')[1];
                  const mimeType = blob.type;
                  postToSwift('imagePasted', { base64, mimeType });
                };
                reader.readAsDataURL(blob);
                return true;
              }
            }
          }
          return false;
        },
        handleDrop: (_view, event) => {
          const files = event.dataTransfer?.files;
          if (!files || files.length === 0) return false;

          for (let i = 0; i < files.length; i++) {
            const file = files[i];
            if (file.type.startsWith('image/')) {
              event.preventDefault();
              const reader = new FileReader();
              reader.onload = () => {
                const base64 = (reader.result as string).split(',')[1];
                const mimeType = file.type;
                const filename = file.name || `dropped.${mimeType.split('/')[1] || 'jpg'}`;
                postToSwift('imageDropped', { base64, mimeType, filename });
              };
              reader.readAsDataURL(file);
              return true;
            }
          }
          return false;
        },
      },
      onUpdate: () => {
        const t0 = performance.now();
        scheduleAutoSave();
        perfLog('onUpdate', t0);
      },
      onFocus: () => {
        postToSwift('focused');
        if (ydoc) {
          Y.transact(ydoc, () => {}, 'warmup');
        }
      },
      onBlur: () => {
        postToSwift('blurred');
        if (autoSaveTimer) {
          cancelAutoSave();
          performAutoSave();
        }
      },
    });

    // Set editor references for extensions that need it
    setOEmbedEditor(editor);
    setWebLinkEditor(NoteCoveEditor);

    postToSwift('ready');
    return true;
  },

  /**
   * Load emoji data from JSON strings provided by Swift
   */
  loadEmojisFromJSON(unicodeJSON: string, blobJSON: string) {
    try {
      const registry = getEmojiRegistry();
      console.log('[NoteCoveEditor] Loading emojis from JSON...');

      if (unicodeJSON) {
        try {
          const data = JSON.parse(unicodeJSON);
          if (data && data.emojis) {
            registry.registerMany(data.emojis);
            console.log(`[NoteCoveEditor] Loaded ${data.emojis.length} Unicode emojis`);
          }
        } catch (error) {
          console.error('[NoteCoveEditor] Failed to parse Unicode emoji JSON:', error);
        }
      }

      if (blobJSON) {
        try {
          const blobPack = JSON.parse(blobJSON) as EmojiPack;
          const getImageUrl = (filename: string) => `emojis/blob-emoji/${filename}`;
          loadBlobEmojis(registry, blobPack, getImageUrl);
          console.log(`[NoteCoveEditor] Loaded ${blobPack.emojis.length} Blob emojis`);
        } catch (error) {
          console.error('[NoteCoveEditor] Failed to parse Blob emoji JSON:', error);
        }
      }

      const stats = registry.getStats();
      console.log('[NoteCoveEditor] Emoji loading complete:', stats);
      postToSwift('emojisLoaded', { stats });
      return true;
    } catch (error) {
      console.error('[NoteCoveEditor] Failed to load emojis from JSON:', error);
      return false;
    }
  },

  /**
   * Load content from a Yjs document state (base64 encoded)
   */
  loadFromYjs(
    noteId: string,
    stateBase64: string,
    isNewNote: boolean = false,
    itemType: 'note' | 'task' = 'note'
  ) {
    if (!editor || !ydoc) {
      postToSwift('error', { message: 'Editor not initialized' });
      return false;
    }

    cancelAutoSave();
    isLoadingNote = true;
    currentItemType = itemType;

    try {
      currentNoteId = noteId;
      setCurrentNoteId(noteId);

      const bytes = base64ToUint8Array(stateBase64);
      Y.applyUpdate(ydoc, bytes, 'load');
      originalStateVector = Y.encodeStateVector(ydoc);

      if (isNewNote) {
        isLoadingNote = false;
        const initialContent =
          itemType === 'task'
            ? [{ type: 'paragraph' as const }]
            : [{ type: 'heading' as const, attrs: { level: 1 }, content: [] }];
        editor.chain().setContent(initialContent).focus('end').run();
        scheduleAutoSave();
      } else {
        isLoadingNote = false;
      }

      postToSwift('loaded', { noteId });
      return true;
    } catch (error) {
      isLoadingNote = false;
      postToSwift('error', {
        message: `Failed to load: ${error instanceof Error ? error.message : 'Unknown error'}`,
      });
      return false;
    }
  },

  /**
   * Load content from HTML
   */
  loadFromHTML(noteId: string, html: string) {
    if (!editor) {
      postToSwift('error', { message: 'Editor not initialized' });
      return false;
    }

    currentNoteId = noteId;
    setCurrentNoteId(noteId);
    editor.commands.setContent(html);
    postToSwift('loaded', { noteId });
    return true;
  },

  /**
   * Create a new empty document
   */
  newDocument(noteId: string, itemType: 'note' | 'task' = 'note') {
    if (!editor || !ydoc) {
      postToSwift('error', { message: 'Editor not initialized' });
      return false;
    }

    cancelAutoSave();
    isLoadingNote = true;
    currentItemType = itemType;

    currentNoteId = noteId;
    setCurrentNoteId(noteId);

    const initialContent =
      itemType === 'task'
        ? [{ type: 'paragraph' as const }]
        : [{ type: 'heading' as const, attrs: { level: 1 }, content: [] }];
    editor.chain().setContent(initialContent).focus('end').run();

    originalStateVector = Y.encodeStateVector(ydoc);
    isLoadingNote = false;

    postToSwift('loaded', { noteId });
    return true;
  },

  /**
   * Get the current Yjs state as base64 (full state, not delta)
   */
  getYjsState(): string | null {
    if (!ydoc) return null;
    const state = Y.encodeStateAsUpdate(ydoc);
    return uint8ArrayToBase64(state);
  },

  /**
   * Get the update (delta) since the last save as base64
   */
  syncAndGetUpdate(): string | null {
    cancelAutoSave();

    if (!editor || !ydoc) return null;

    try {
      const update = originalStateVector
        ? Y.encodeStateAsUpdate(ydoc, originalStateVector)
        : Y.encodeStateAsUpdate(ydoc);

      originalStateVector = Y.encodeStateVector(ydoc);

      postToSwift('synced', { noteId: currentNoteId });
      return uint8ArrayToBase64(update);
    } catch (error) {
      postToSwift('error', {
        message: `Failed to sync: ${error instanceof Error ? error.message : 'Unknown error'}`,
      });
      return null;
    }
  },

  /**
   * Apply a remote Yjs update to the current document
   */
  applyRemoteUpdate(noteId: string, updateBase64: string): boolean {
    if (!editor || !ydoc) {
      console.log('[ios-editor] applyRemoteUpdate: editor not initialized');
      return false;
    }

    if (currentNoteId !== noteId) {
      console.log(
        `[ios-editor] applyRemoteUpdate: note mismatch (current: ${currentNoteId}, received: ${noteId})`
      );
      return false;
    }

    try {
      // Always flush pending edits before advancing originalStateVector.
      // If we only flushed when autoSaveTimer was set, edits whose timer already
      // fired-and-failed would fall below the new baseline and never reach disk.
      if (autoSaveTimer) {
        cancelAutoSave();
      }
      performAutoSave();

      const bytes = base64ToUint8Array(updateBase64);
      Y.applyUpdate(ydoc, bytes, 'remote');
      originalStateVector = Y.encodeStateVector(ydoc);

      console.log(`[ios-editor] Applied remote update: ${bytes.length} bytes`);
      postToSwift('remoteUpdateApplied', { noteId });
      return true;
    } catch (error) {
      console.error('[ios-editor] Failed to apply remote update:', error);
      return false;
    }
  },

  // MARK: - Content getters

  getHTML(): string {
    return editor?.getHTML() || '';
  },

  getJSON(): object {
    return editor?.getJSON() || {};
  },

  // MARK: - Formatting Commands

  toggleBold() {
    editor?.chain().focus().toggleBold().run();
  },

  toggleItalic() {
    editor?.chain().focus().toggleItalic().run();
  },

  toggleUnderline() {
    editor?.chain().focus().toggleUnderline().run();
  },

  toggleStrike() {
    editor?.chain().focus().toggleStrike().run();
  },

  toggleCode() {
    editor?.chain().focus().toggleCode().run();
  },

  toggleHeading(level: 1 | 2 | 3) {
    editor?.chain().focus().toggleHeading({ level }).run();
  },

  setParagraph() {
    editor?.chain().focus().setParagraph().run();
  },

  toggleBulletList() {
    editor?.chain().focus().toggleBulletList().run();
  },

  toggleOrderedList() {
    editor?.chain().focus().toggleOrderedList().run();
  },

  toggleTaskList() {
    editor?.chain().focus().toggleTaskItem().run();
  },

  toggleBlockquote() {
    editor?.chain().focus().toggleBlockquote().run();
  },

  toggleCodeBlock() {
    editor?.chain().focus().toggleCodeBlock().run();
  },

  setHorizontalRule() {
    editor?.chain().focus().setHorizontalRule().run();
  },

  // MARK: - Link Commands

  setLink(url: string) {
    editor?.chain().focus().setLink({ href: url }).run();
  },

  unsetLink() {
    editor?.chain().focus().unsetLink().run();
  },

  // MARK: - Link Display Preference

  setLinkDisplayPreference(preference: 'unfurl' | 'chip' | 'link' | 'none') {
    setIOSLinkDisplayPreference(preference);
  },

  getLinkDisplayPreference(): 'unfurl' | 'chip' | 'link' | 'none' {
    return getIOSLinkDisplayPreference();
  },

  /**
   * Convert a specific link's display mode
   */
  convertLinkDisplayMode(
    from: number,
    to: number,
    url: string,
    newMode: 'chip' | 'unfurl' | 'link'
  ) {
    if (!editor) {
      console.error('[NoteCoveEditor] convertLinkDisplayMode: editor not initialized');
      return;
    }

    const { state, dispatch } = editor.view;
    const linkMarkType = state.schema.marks['link'];
    if (!linkMarkType) return;

    let tr = state.tr;

    // Check current displayMode
    let currentMode: string | undefined;
    try {
      const node = state.doc.nodeAt(from);
      if (node) {
        const existingLinkMark = node.marks.find((m) => m.type === linkMarkType);
        currentMode = existingLinkMark?.attrs['displayMode'];
      }
    } catch (e) {
      console.error('[convertLinkDisplayMode] Invalid position:', from, e);
      return;
    }

    // Find paragraph for inserting/removing unfurl block
    const $pos = state.doc.resolve(from);
    const paragraphEnd = $pos.end($pos.depth);
    const nextPos = paragraphEnd + 1;

    // If converting TO unfurl, insert unfurl block
    if (newMode === 'unfurl' && currentMode !== 'unfurl') {
      if (nextPos < state.doc.content.size) {
        const nextNode = state.doc.nodeAt(nextPos);
        if (nextNode?.type.name !== 'oembedUnfurl' || nextNode.attrs['url'] !== url) {
          const unfurlType = state.schema.nodes['oembedUnfurl'];
          if (unfurlType) {
            const unfurlNode = unfurlType.create({ url, isLoading: true });
            tr = tr.insert(paragraphEnd + 1, unfurlNode);
          }
        }
      } else {
        const unfurlType = state.schema.nodes['oembedUnfurl'];
        if (unfurlType) {
          const unfurlNode = unfurlType.create({ url, isLoading: true });
          tr = tr.insert(paragraphEnd + 1, unfurlNode);
        }
      }
    }

    // If converting FROM unfurl to something else, remove unfurl block
    if (currentMode === 'unfurl' && newMode !== 'unfurl') {
      if (nextPos < state.doc.content.size) {
        const nextNode = state.doc.nodeAt(nextPos);
        if (nextNode?.type.name === 'oembedUnfurl' && nextNode.attrs['url'] === url) {
          tr = tr.delete(nextPos, nextPos + nextNode.nodeSize);
        }
      }
    }

    // Update the link mark's displayMode
    const newMark = linkMarkType.create({ href: url, displayMode: newMode });
    tr = tr.removeMark(from, to, linkMarkType);
    tr = tr.addMark(from, to, newMark);

    // Force chip plugin to refresh decorations
    tr = tr.setMeta(chipPluginKey, { refresh: true });

    // Tell autoUnfurlPlugin to skip this transaction
    tr = tr.setMeta('iOSWebLinkAutoUnfurl', { skipAutoUnfurl: true });

    dispatch(tr);
    editor.commands.focus();
  },

  // MARK: - Image Commands

  insertNotecoveImage(imageId: string, sdId: string, alt?: string) {
    console.log(`[NoteCoveEditor] insertNotecoveImage called: imageId=${imageId}, sdId=${sdId}`);
    if (!editor) {
      console.error('[NoteCoveEditor] insertNotecoveImage: editor not initialized');
      return;
    }
    editor
      ?.chain()
      .focus()
      .insertNotecoveImage({ imageId, sdId, alt: alt || '' })
      .run();
    postToSwift('imageInserted', { imageId, sdId });
  },

  // MARK: - File Commands

  insertNotecoveFile(
    attachmentId: string,
    sdId: string,
    filename: string,
    mimeType: string,
    size: number
  ) {
    console.log(
      `[NoteCoveEditor] insertNotecoveFile called: filename=${filename}, attachmentId=${attachmentId}`
    );
    if (!editor) {
      console.error('[NoteCoveEditor] insertNotecoveFile: editor not initialized');
      return;
    }
    editor.chain().focus().insertFile({ attachmentId, sdId, filename, mimeType, size }).run();
  },

  // MARK: - Generic Content Insertion

  insertContent(content: string) {
    if (!editor) {
      console.error('[NoteCoveEditor] insertContent: editor not initialized');
      return;
    }
    editor.chain().focus().insertContent(content).run();
  },

  // MARK: - Table Commands

  insertTable(rows: number = 3, cols: number = 3) {
    editor?.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run();
  },

  addRowBefore() {
    editor?.chain().focus().addRowBefore().run();
  },

  addRowAfter() {
    editor?.chain().focus().addRowAfter().run();
  },

  addColumnBefore() {
    editor?.chain().focus().addColumnBefore().run();
  },

  addColumnAfter() {
    editor?.chain().focus().addColumnAfter().run();
  },

  deleteRow() {
    editor?.chain().focus().deleteRow().run();
  },

  deleteColumn() {
    editor?.chain().focus().deleteColumn().run();
  },

  deleteTable() {
    editor?.chain().focus().deleteTable().run();
  },

  // MARK: - History

  undo() {
    editor?.chain().focus().undo().run();
  },

  redo() {
    editor?.chain().focus().redo().run();
  },

  // MARK: - Focus & Editable

  focus() {
    editor?.commands.focus();
  },

  blur() {
    editor?.commands.blur();
  },

  setEditable(enabled: boolean) {
    editor?.setEditable(enabled);
  },

  isEditable(): boolean {
    return editor?.isEditable ?? false;
  },

  /** Returns the current cursor position as a document character offset. */
  getCursorPosition(): number {
    return editor?.state.selection.anchor ?? 0;
  },

  /** Moves the cursor to the given document character offset, clamped to doc length. */
  setCursorPosition(offset: number): void {
    if (!editor) return;
    const docSize = editor.state.doc.content.size;
    const clamped = Math.max(0, Math.min(offset, docSize));
    editor.commands.setTextSelection(clamped);
  },

  /**
   * Enable or disable browser spellcheck on the editor's contenteditable element.
   * When disabled, red squigglies will not appear under misspelled words.
   */
  setSpellcheck(enabled: boolean) {
    if (editor) {
      editor.view.dom.setAttribute('spellcheck', enabled ? 'true' : 'false');
    }
  },

  // MARK: - Inter-Note Links

  setNoteTitle(noteId: string, title: string, isBroken: boolean = false) {
    setNoteTitle(noteId, title, isBroken);
    this.refreshLinkDecorations();
  },

  clearNoteTitleCache() {
    clearNoteTitleCache();
  },

  setHeadingText(noteId: string, headingId: string, text: string | null) {
    setHeadingText(noteId, headingId, text);
    this.refreshLinkDecorations();
  },

  refreshLinkDecorations() {
    if (!editor) return;
    const tr = editor.state.tr.setMeta('forceDecoration', true);
    editor.view.dispatch(tr);
  },

  // MARK: - Task Links

  updateTaskLinkState(taskId: string, data: Partial<TaskLinkData> & { id: string }) {
    updateTaskLinkState(taskId, data);
    this.refreshTaskLinkDecorations();
  },

  markTaskLinkBroken(taskId: string) {
    markTaskLinkBroken(taskId);
    this.refreshTaskLinkDecorations();
  },

  clearTaskLinkCache() {
    clearTaskLinkCacheExt();
  },

  refreshTaskLinkDecorations() {
    if (!editor) return;
    const tr = editor.state.tr.setMeta('forceTaskLinkDecoration', true);
    editor.view.dispatch(tr);
  },

  // MARK: - Search

  setSearchTerm(term: string) {
    editor?.commands.setSearchTerm(term);
    if (editor) {
      const tr = editor.state.tr.setMeta('searchTermChanged', true);
      editor.view.dispatch(tr);
    }
    scrollToCurrentSearchResult();
  },

  setCaseSensitive(enabled: boolean) {
    editor?.commands.setCaseSensitive(enabled);
    if (editor) {
      const tr = editor.state.tr.setMeta('searchTermChanged', true);
      editor.view.dispatch(tr);
    }
    scrollToCurrentSearchResult();
  },

  nextMatch() {
    editor?.commands.nextSearchResult();
    if (editor) {
      const tr = editor.state.tr.setMeta('searchTermChanged', true);
      editor.view.dispatch(tr);
    }
    scrollToCurrentSearchResult();
  },

  previousMatch() {
    editor?.commands.previousSearchResult();
    if (editor) {
      const tr = editor.state.tr.setMeta('searchTermChanged', true);
      editor.view.dispatch(tr);
    }
    scrollToCurrentSearchResult();
  },

  clearSearch() {
    editor?.commands.clearSearch();
    if (editor) {
      const tr = editor.state.tr.setMeta('searchTermChanged', true);
      editor.view.dispatch(tr);
    }
  },

  // MARK: - Folder Links

  clearFolderLinkCache() {
    clearFolderLinkCacheExt();
  },

  refreshFolderLinkDecorations() {
    if (!editor) return;
    const tr = editor.state.tr.setMeta('forceFolderLinkDecoration', true);
    editor.view.dispatch(tr);
  },

  // MARK: - Link Autocomplete

  resolveSwiftRequest(requestId: string, result: unknown) {
    resolveSwiftRequest(requestId, result);
  },

  isLinkAutocompleteActive(): boolean {
    return isLinkAutocompleteActive();
  },

  // MARK: - Ticket Autolink

  isTicketAutolinkPickerActive(): boolean {
    return isTicketAutolinkPickerActive();
  },

  // MARK: - oEmbed

  setOEmbedResult(
    requestId: string,
    result: {
      success: boolean;
      data?: {
        type: string;
        title?: string;
        description?: string;
        thumbnail_url?: string;
        provider_name?: string;
        provider_url?: string;
        author_name?: string;
        html?: string;
        width?: number;
        height?: number;
      };
      error?: string;
      errorType?: string;
    }
  ) {
    handleOEmbedResult(requestId, result);
  },

  setChipMetadata(requestId: string, result: { title?: string; favicon?: string } | null) {
    handleChipMetadataResponse(requestId, result);
  },

  // MARK: - Comments

  getSelectionForComment(): { from: number; to: number; text: string } | null {
    if (!editor) return null;

    const { from, to, empty } = editor.state.selection;
    if (empty) {
      return { from, to, text: '' };
    }

    const text = editor.state.doc.textBetween(from, to, ' ');
    return { from, to, text };
  },

  applyCommentMark(threadId: string, from: number, to: number): boolean {
    if (!editor) return false;

    editor.chain().focus().setTextSelection({ from, to }).setCommentMark(threadId).run();
    return true;
  },

  scrollToCommentAnchor(threadId: string): boolean {
    if (!editor) return false;

    // Find the comment mark span by thread ID — much more reliable than
    // trying to decode Yjs RelativePositions back to character offsets.
    const el = editor.view.dom.querySelector(`span[data-thread-id="${threadId}"]`);
    if (!el) {
      console.log(`[scrollToCommentAnchor] no element found for threadId=${threadId}`);
      return false;
    }

    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return true;
  },

  removeCommentMark(threadId: string): boolean {
    if (!editor) return false;

    const { doc, schema } = editor.state;
    const markType = schema.marks['commentMark'];
    if (!markType) return false;

    let foundMark = false;
    const tr = editor.state.tr;

    doc.descendants((node: ProseMirrorNode, pos: number) => {
      if (node.isText) {
        const marks = node.marks.filter(
          (m) => m.type === markType && m.attrs['threadId'] === threadId
        );
        if (marks.length > 0) {
          foundMark = true;
          const mark = marks[0];
          tr.removeMark(pos, pos + node.nodeSize, mark);
        }
      }
    });

    if (foundMark) {
      editor.view.dispatch(tr);
    }
    return foundMark;
  },

  // MARK: - Cleanup

  flushPendingChanges() {
    cancelAutoSave();
    performAutoSave();
    postToSwift('flushComplete', {});
  },

  handleDatePickerResult(requestId: string, selectedDate: string) {
    console.log(
      `[NoteCoveEditor] handleDatePickerResult: requestId=${requestId}, date=${selectedDate}`
    );

    // Try mention extension first
    handleMentionDatePickerResult(requestId, selectedDate);

    // Then try date chip extension
    handleDateChipResult(requestId, selectedDate);
  },

  handleMentionUsersResult(requestId: string, usersJson: string) {
    console.log(`[NoteCoveEditor] handleMentionUsersResult: requestId=${requestId}`);
    handleMentionUsersResult(requestId, usersJson);
  },

  destroy() {
    cancelAutoSave();
    editor?.destroy();
    editor = null;
    ydoc = null;
    currentNoteId = null;
    currentItemType = 'note';
    isLoadingNote = false;
  },

  get editor() {
    return editor;
  },
};

// Extend Window interface for Swift access
declare global {
  interface Window {
    NoteCoveEditor?: typeof NoteCoveEditor;
  }
}

// Export to window for Swift access
window.NoteCoveEditor = NoteCoveEditor;
