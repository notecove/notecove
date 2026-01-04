/**
 * iOS Editor Bridge
 *
 * Standalone TipTap editor for iOS WKWebView.
 * Communicates with Swift via webkit.messageHandlers.
 */

import { Editor, Node, mergeAttributes } from '@tiptap/core';
import { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { StarterKit } from '@tiptap/starter-kit';
import { Underline } from '@tiptap/extension-underline';
import { Table } from '@tiptap/extension-table';
import { TableRow } from '@tiptap/extension-table-row';
import { TableCell } from '@tiptap/extension-table-cell';
import { TableHeader } from '@tiptap/extension-table-header';
import { Link } from '@tiptap/extension-link';
import { Placeholder } from '@tiptap/extension-placeholder';
import { Collaboration } from '@tiptap/extension-collaboration';
import * as Y from 'yjs';

/**
 * NotecoveImage - iOS TipTap Image Extension
 *
 * A simplified block node for displaying images stored in sync directories.
 * Images are loaded via the notecove:// URL scheme which is handled by Swift's WKURLSchemeHandler.
 */

interface NotecoveImageAttrs {
  imageId: string | null;
  sdId: string | null;
  alt: string;
  caption: string;
  width: string | null;
  linkHref: string | null;
}

// Extend TipTap's Commands interface
declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    notecoveImage: {
      insertNotecoveImage: (attrs: Partial<NotecoveImageAttrs>) => ReturnType;
    };
  }
}

const NotecoveImage = Node.create({
  name: 'notecoveImage',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      imageId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-image-id'),
        renderHTML: (attributes: NotecoveImageAttrs) => {
          if (!attributes.imageId) return {};
          return { 'data-image-id': attributes.imageId };
        },
      },
      sdId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-sd-id'),
        renderHTML: (attributes: NotecoveImageAttrs) => {
          if (!attributes.sdId) return {};
          return { 'data-sd-id': attributes.sdId };
        },
      },
      alt: {
        default: '',
        parseHTML: (element) => {
          const img = element.querySelector('img');
          return img?.getAttribute('alt') ?? '';
        },
        renderHTML: () => ({}),
      },
      caption: {
        default: '',
        parseHTML: (element) => {
          const figcaption = element.querySelector('figcaption');
          return figcaption?.textContent ?? '';
        },
        renderHTML: () => ({}),
      },
      width: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-width'),
        renderHTML: (attributes: NotecoveImageAttrs) => {
          if (!attributes.width) return {};
          return { 'data-width': attributes.width };
        },
      },
      linkHref: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-link-href'),
        renderHTML: (attributes: NotecoveImageAttrs) => {
          if (!attributes.linkHref) return {};
          return { 'data-link-href': attributes.linkHref };
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: 'figure.notecove-image' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    // Access attributes from node.attrs, not HTMLAttributes (which contains rendered HTML attrs)
    const { imageId, sdId, alt, caption, width } = node.attrs as NotecoveImageAttrs;

    // Build the image src using the notecove:// scheme
    const src = imageId && sdId ? `notecove://image/${sdId}/${imageId}` : '';
    console.log(`[NotecoveImage] renderHTML: imageId=${imageId}, sdId=${sdId}, src=${src}`);

    // Build style for width
    const imgStyle = width ? `width: ${width}` : '';

    return [
      'figure',
      mergeAttributes(HTMLAttributes, { class: 'notecove-image' }),
      ['img', { src, alt, style: imgStyle, class: 'notecove-image-element' }],
      caption ? ['figcaption', {}, caption] : ['figcaption', { style: 'display: none' }],
    ];
  },

  addCommands() {
    return {
      insertNotecoveImage:
        (attrs) =>
        ({ commands }) => {
          return commands.insertContent({
            type: this.name,
            attrs,
          });
        },
    };
  },
});

/**
 * Custom BulletList that accepts both listItem and taskItem
 * This matches the desktop schema where taskItems live inside bulletList
 */
const NotecoveBulletList = Node.create({
  name: 'bulletList',
  group: 'block list',
  content: '(listItem | taskItem)+',

  parseHTML() {
    return [{ tag: 'ul' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['ul', mergeAttributes(HTMLAttributes), 0];
  },

  addCommands() {
    return {
      toggleBulletList:
        () =>
        ({ commands }) => {
          return commands.toggleList('bulletList', 'listItem');
        },
    };
  },

  addKeyboardShortcuts() {
    return {
      'Mod-Shift-8': () => this.editor.commands.toggleBulletList(),
    };
  },
});

// Note: We use the Collaboration extension which handles Y.Doc <-> ProseMirror sync automatically
// No need for manual yXmlFragmentToProseMirrorRootNode or prosemirrorJSONToYXmlFragment calls

/**
 * TriStateTaskItem - Task list item with three states for iOS
 *
 * Simplified version of desktop's TriStateTaskItem.
 * Supports: unchecked, checked (green ✓), nope (red ✗)
 */
type TaskItemState = 'unchecked' | 'checked' | 'nope';

function getNextState(currentState: TaskItemState): TaskItemState {
  if (currentState === 'unchecked') return 'checked';
  if (currentState === 'checked') return 'nope';
  return 'unchecked';
}

const TriStateTaskItem = Node.create({
  name: 'taskItem',

  addOptions() {
    return {
      nested: true,
      HTMLAttributes: {},
    };
  },

  content() {
    return this.options.nested ? 'paragraph block*' : 'paragraph+';
  },

  defining: true,

  addAttributes() {
    return {
      checked: {
        default: 'unchecked' as TaskItemState,
        keepOnSplit: false,
        parseHTML: (element: HTMLElement) => {
          const dataChecked = element.getAttribute('data-checked');
          if (dataChecked === 'checked' || dataChecked === 'true') return 'checked';
          if (dataChecked === 'nope') return 'nope';
          return 'unchecked';
        },
        renderHTML: (attributes: Record<string, unknown>) => ({
          'data-checked': attributes['checked'],
        }),
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: `li[data-type="${this.name}"]`,
        priority: 51,
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'li',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        'data-type': this.name,
      }),
      [
        'label',
        { class: 'task-checkbox-wrapper', contenteditable: 'false' },
        ['span', { class: 'task-checkbox' }],
      ],
      ['div', { class: 'task-content' }, 0],
    ];
  },

  addKeyboardShortcuts() {
    return {
      Enter: () => this.editor.commands.splitListItem(this.name),
      'Shift-Tab': () => this.editor.commands.liftListItem(this.name),
      Tab: () => this.editor.commands.sinkListItem(this.name),
    };
  },

  addCommands() {
    return {
      toggleTaskItem:
        () =>
        ({ state, chain, editor: ed }) => {
          const { $from } = state.selection;

          // Check if we're in a taskItem
          let inTaskItem = false;
          let inListItem = false;
          for (let depth = $from.depth; depth > 0; depth--) {
            const node = $from.node(depth);
            if (node.type.name === 'taskItem') {
              inTaskItem = true;
              break;
            }
            if (node.type.name === 'listItem') {
              inListItem = true;
              break;
            }
          }

          if (inTaskItem) {
            // Convert taskItem to listItem
            const listItemType = ed.schema.nodes['listItem'];
            if (!listItemType) return false;

            let taskItemPos = -1;
            for (let depth = $from.depth; depth > 0; depth--) {
              if ($from.node(depth).type.name === 'taskItem') {
                taskItemPos = $from.before(depth);
                break;
              }
            }
            if (taskItemPos === -1) return false;

            return chain()
              .command(({ tr }) => {
                tr.setNodeMarkup(taskItemPos, listItemType, {});
                return true;
              })
              .run();
          }

          if (inListItem) {
            // Convert listItem to taskItem
            let listItemPos = -1;
            for (let depth = $from.depth; depth > 0; depth--) {
              if ($from.node(depth).type.name === 'listItem') {
                listItemPos = $from.before(depth);
                break;
              }
            }
            if (listItemPos === -1) return false;

            return chain()
              .command(({ tr }) => {
                tr.setNodeMarkup(listItemPos, this.type, { checked: 'unchecked' });
                return true;
              })
              .run();
          }

          // Not in a list - create bullet list then convert to task item
          return chain()
            .toggleBulletList()
            .command(({ tr, state: newState }) => {
              const { $from: newFrom } = newState.selection;
              for (let depth = newFrom.depth; depth > 0; depth--) {
                if (newFrom.node(depth).type.name === 'listItem') {
                  const pos = newFrom.before(depth);
                  tr.setNodeMarkup(pos, this.type, { checked: 'unchecked' });
                  return true;
                }
              }
              return false;
            })
            .run();
        },
    };
  },

  addNodeView() {
    return ({ node, HTMLAttributes, getPos, editor }) => {
      const listItem = document.createElement('li');
      const checkboxWrapper = document.createElement('label');
      const checkbox = document.createElement('span');
      const content = document.createElement('div');

      checkboxWrapper.className = 'task-checkbox-wrapper';
      checkboxWrapper.contentEditable = 'false';
      checkbox.className = 'task-checkbox';
      content.className = 'task-content';

      const updateVisualState = (state: TaskItemState) => {
        listItem.dataset['checked'] = state;
        listItem.dataset['type'] = 'taskItem';

        checkbox.textContent = '';
        checkbox.className = 'task-checkbox';

        if (state === 'checked') {
          checkbox.textContent = '✓';
          checkbox.classList.add('task-checkbox-checked');
        } else if (state === 'nope') {
          checkbox.textContent = '✗';
          checkbox.classList.add('task-checkbox-nope');
        }
      };

      // Click handler for cycling through states
      checkboxWrapper.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();

        if (!editor.isEditable) return;
        if (typeof getPos !== 'function') return;

        const position = getPos();
        if (typeof position !== 'number') return;

        const currentNode = editor.state.doc.nodeAt(position);
        if (!currentNode) return;

        const currentState = currentNode.attrs['checked'] as TaskItemState;
        const nextState = getNextState(currentState);

        editor
          .chain()
          .focus(undefined, { scrollIntoView: false })
          .command(({ tr }) => {
            const pos = getPos();
            if (typeof pos !== 'number') return false;

            tr.setNodeMarkup(pos, undefined, {
              ...currentNode.attrs,
              checked: nextState,
            });

            return true;
          })
          .run();
      });

      // Apply HTML attributes
      Object.entries(this.options.HTMLAttributes).forEach(([key, value]) => {
        listItem.setAttribute(key, String(value));
      });
      Object.entries(HTMLAttributes).forEach(([key, value]) => {
        listItem.setAttribute(key, String(value));
      });

      // Set initial state
      const initialState = node.attrs['checked'] as TaskItemState;
      updateVisualState(initialState);

      checkboxWrapper.appendChild(checkbox);
      listItem.appendChild(checkboxWrapper);
      listItem.appendChild(content);

      return {
        dom: listItem,
        contentDOM: content,
        update: (updatedNode: ProseMirrorNode) => {
          if (updatedNode.type !== this.type) return false;
          const newState = updatedNode.attrs['checked'] as TaskItemState;
          updateVisualState(newState);
          return true;
        },
      };
    };
  },
});

// Declare webkit message handler type
declare global {
  interface Window {
    webkit?: {
      messageHandlers?: {
        noteCove?: {
          postMessage: (message: unknown) => void;
        };
      };
    };
    NoteCoveEditor?: typeof NoteCoveEditor;
  }
}

// Send message to Swift
function postToSwift(action: string, data: unknown = {}) {
  window.webkit?.messageHandlers?.noteCove?.postMessage({ action, ...data });
}

// The editor instance
let editor: Editor | null = null;
let ydoc: Y.Doc | null = null;
let currentNoteId: string | null = null;
let originalStateVector: Uint8Array | null = null; // Track original state for delta encoding

// Auto-save debounce timer
let autoSaveTimer: ReturnType<typeof setTimeout> | null = null;
const AUTO_SAVE_DELAY_MS = 1000; // 1 second debounce (reduced from 5s for faster persistence)
let isLoadingNote = false; // Flag to prevent auto-save during note loading

/**
 * Convert base64 string to Uint8Array
 */
function base64ToUint8Array(base64: string): Uint8Array {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

/**
 * Convert Uint8Array to base64 string
 */
function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Cancel any pending auto-save timer
 */
function cancelAutoSave() {
  if (autoSaveTimer) {
    clearTimeout(autoSaveTimer);
    autoSaveTimer = null;
  }
}

/**
 * Perform an auto-save: encode Y.Doc delta and send to Swift
 *
 * With the Collaboration extension, the Y.Doc is automatically kept in sync
 * with the editor content. We just need to encode the delta since the last save.
 *
 * IMPORTANT: We no longer do "delete all + insert all" which caused content
 * duplication when concurrent edits merged.
 */
function performAutoSave() {
  if (!editor || !ydoc || !currentNoteId) return;

  try {
    // Y.Doc is already up-to-date thanks to Collaboration extension
    // Just encode the delta since the last save
    const update = originalStateVector
      ? Y.encodeStateAsUpdate(ydoc, originalStateVector)
      : Y.encodeStateAsUpdate(ydoc);

    // Check if there's actually anything to save (update might be empty)
    if (update.length <= 2) {
      // Empty updates are typically just 2 bytes (state vector header)
      return;
    }

    const updateBase64 = uint8ArrayToBase64(update);

    // Update the state vector for next save
    originalStateVector = Y.encodeStateVector(ydoc);

    // Send to Swift for persistence
    postToSwift('autoSave', { noteId: currentNoteId, updateBase64 });
  } catch (error) {
    console.error('[ios-editor] Auto-save error:', error);
  }
}

/**
 * Schedule an auto-save with debouncing
 */
function scheduleAutoSave() {
  // Don't schedule during note loading
  if (isLoadingNote) return;

  // Cancel any existing timer
  cancelAutoSave();

  // Schedule new auto-save
  autoSaveTimer = setTimeout(() => {
    autoSaveTimer = null;
    performAutoSave();
  }, AUTO_SAVE_DELAY_MS);
}

/**
 * iOS Editor Bridge API
 */
const NoteCoveEditor = {
  /**
   * Initialize the editor in a container element
   *
   * Creates a Y.Doc and binds it to the editor via the Collaboration extension.
   * This ensures all editor changes automatically flow to the Y.Doc and vice versa.
   */
  init(containerId: string = 'editor') {
    const container = document.getElementById(containerId);
    if (!container) {
      postToSwift('error', { message: `Container #${containerId} not found` });
      return false;
    }

    // Create Y.Doc BEFORE editor - Collaboration extension needs it at init time
    ydoc = new Y.Doc();

    editor = new Editor({
      element: container,
      extensions: [
        StarterKit.configure({
          heading: { levels: [1, 2, 3] },
          bulletList: false, // Use custom version that accepts taskItem
          // IMPORTANT: Disable built-in history - Collaboration uses yUndoManager
          history: false,
        }),
        // Custom BulletList that accepts both listItem and taskItem (matches desktop)
        NotecoveBulletList,
        Underline,
        TriStateTaskItem,
        Table.configure({
          resizable: false,
        }),
        TableRow,
        TableCell,
        TableHeader,
        Link.configure({
          openOnClick: false,
          HTMLAttributes: {
            rel: 'noopener noreferrer',
          },
        }),
        NotecoveImage,
        Placeholder.configure({
          placeholder: 'Start writing...',
        }),
        // Collaboration extension binds Y.Doc to editor
        // Changes flow automatically: editor <-> Y.Doc
        Collaboration.configure({
          document: ydoc,
          field: 'content', // Use 'content' fragment for ProseMirror content
        }),
      ],
      editorProps: {
        attributes: {
          class: 'prose prose-sm sm:prose focus:outline-none',
        },
        handlePaste: (view, event) => {
          // Check for pasted images
          const items = event.clipboardData?.items;
          if (!items) return false;

          for (let i = 0; i < items.length; i++) {
            const item = items[i];
            if (item.type.startsWith('image/')) {
              // Get the image as a blob
              const blob = item.getAsFile();
              if (blob) {
                event.preventDefault();
                // Read as base64 and send to Swift for storage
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
      },
      onUpdate: ({ editor }) => {
        // Notify Swift of content changes
        postToSwift('contentChanged', {
          noteId: currentNoteId,
          html: editor.getHTML(),
          json: editor.getJSON(),
        });

        // Schedule auto-save (debounced)
        scheduleAutoSave();
      },
      onSelectionUpdate: ({ editor }) => {
        // Notify Swift of selection/formatting state
        postToSwift('selectionChanged', {
          isBold: editor.isActive('bold'),
          isItalic: editor.isActive('italic'),
          isUnderline: editor.isActive('underline'),
          isStrike: editor.isActive('strike'),
          isCode: editor.isActive('code'),
          isBulletList: editor.isActive('bulletList'),
          isOrderedList: editor.isActive('orderedList'),
          isTaskList: editor.isActive('taskList'),
          isBlockquote: editor.isActive('blockquote'),
          isCodeBlock: editor.isActive('codeBlock'),
          heading: editor.isActive('heading', { level: 1 })
            ? 1
            : editor.isActive('heading', { level: 2 })
              ? 2
              : editor.isActive('heading', { level: 3 })
                ? 3
                : 0,
        });
      },
      onFocus: () => {
        postToSwift('focused');
      },
      onBlur: () => {
        postToSwift('blurred');
        // Save immediately on blur - this ensures changes are persisted
        // when user navigates away (before onDisappear can call flushPendingChanges)
        cancelAutoSave();
        performAutoSave();
      },
    });

    postToSwift('ready');
    return true;
  },

  /**
   * Load content from a Yjs document state (base64 encoded)
   *
   * With the Collaboration extension, we just apply the update to the Y.Doc
   * and the editor content syncs automatically.
   */
  loadFromYjs(noteId: string, stateBase64: string) {
    if (!editor || !ydoc) {
      postToSwift('error', { message: 'Editor not initialized' });
      return false;
    }

    // Cancel any pending auto-save from previous note
    cancelAutoSave();
    isLoadingNote = true;

    try {
      currentNoteId = noteId;

      // Decode the state
      const bytes = base64ToUint8Array(stateBase64);

      // Apply to Y.Doc - Collaboration extension automatically syncs to editor
      Y.applyUpdate(ydoc, bytes, 'load');

      // Capture the state vector AFTER loading - this is our baseline for delta encoding
      originalStateVector = Y.encodeStateVector(ydoc);

      // Allow auto-saves now that loading is complete
      isLoadingNote = false;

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
    editor.commands.setContent(html);
    postToSwift('loaded', { noteId });
    return true;
  },

  /**
   * Create a new empty document
   *
   * The Y.Doc was already created during init() and is empty.
   * We just need to set the noteId and capture the state vector.
   */
  newDocument(noteId: string) {
    if (!editor || !ydoc) {
      postToSwift('error', { message: 'Editor not initialized' });
      return false;
    }

    // Cancel any pending auto-save from previous note
    cancelAutoSave();
    isLoadingNote = true;

    currentNoteId = noteId;
    // For new documents, the original state is the current (empty) state
    originalStateVector = Y.encodeStateVector(ydoc);

    // Allow auto-saves now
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
   * Get the update (delta) since the last save as base64.
   *
   * With the Collaboration extension, the Y.Doc is automatically kept in sync
   * with the editor. We just encode the delta since the original state.
   *
   * IMPORTANT: We no longer do "delete all + insert all" which caused content
   * duplication when concurrent edits merged.
   *
   * Returns null if editor is not initialized.
   */
  syncAndGetUpdate(): string | null {
    // Cancel any pending auto-save since we're saving now
    cancelAutoSave();

    if (!editor || !ydoc) return null;

    try {
      // Y.Doc is already up-to-date thanks to Collaboration extension
      // Just encode the delta since the original state
      const update = originalStateVector
        ? Y.encodeStateAsUpdate(ydoc, originalStateVector)
        : Y.encodeStateAsUpdate(ydoc);

      // Update the state vector for next save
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
   * Apply a remote Yjs update to the current document.
   *
   * Called by Swift when ActivitySync detects changes from another instance.
   * The Collaboration extension will automatically update the editor content.
   *
   * @param noteId - The note ID (must match current note)
   * @param updateBase64 - Base64-encoded Yjs update
   * @returns true if applied, false if note mismatch or error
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
      const bytes = base64ToUint8Array(updateBase64);

      // Apply update with 'remote' origin - Collaboration extension syncs to editor
      Y.applyUpdate(ydoc, bytes, 'remote');

      // Update state vector for future delta encoding
      originalStateVector = Y.encodeStateVector(ydoc);

      console.log(`[ios-editor] Applied remote update: ${bytes.length} bytes`);
      postToSwift('remoteUpdateApplied', { noteId });
      return true;
    } catch (error) {
      console.error('[ios-editor] Failed to apply remote update:', error);
      return false;
    }
  },

  /**
   * Get current content as HTML
   */
  getHTML(): string {
    return editor?.getHTML() || '';
  },

  /**
   * Get current content as JSON
   */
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

  // MARK: - Image Commands

  /**
   * Insert a NoteCove image at the current cursor position.
   * Used when user selects an image from photo library or pastes from clipboard.
   */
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
    // Log the DOM after insertion
    setTimeout(() => {
      const imgs = document.querySelectorAll('.notecove-image img');
      console.log(`[NoteCoveEditor] After insertion: found ${imgs.length} images`);
      imgs.forEach((img, i) => {
        const imgEl = img as HTMLImageElement;
        console.log(
          `[NoteCoveEditor] Image ${i}: src=${imgEl.src}, complete=${imgEl.complete}, naturalWidth=${imgEl.naturalWidth}`
        );
      });
    }, 100);
    postToSwift('imageInserted', { imageId, sdId });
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

  /**
   * Set whether the editor is editable.
   * Use false for read-only view mode.
   */
  setEditable(enabled: boolean) {
    editor?.setEditable(enabled);
  },

  /**
   * Check if the editor is currently editable.
   */
  isEditable(): boolean {
    return editor?.isEditable ?? false;
  },

  // MARK: - Cleanup

  /**
   * Flush any pending changes immediately.
   *
   * Called by Swift when the view is about to disappear. This ensures
   * any changes made since the last auto-save are persisted.
   *
   * Unlike syncAndGetUpdate(), this doesn't return a value - it triggers
   * the auto-save flow which sends the update via postToSwift('autoSave').
   */
  flushPendingChanges() {
    // Cancel debounce timer and save immediately
    cancelAutoSave();
    performAutoSave();
  },

  destroy() {
    cancelAutoSave();
    editor?.destroy();
    editor = null;
    ydoc = null;
    currentNoteId = null;
    isLoadingNote = false;
  },
};

// Export to window for Swift access
window.NoteCoveEditor = NoteCoveEditor;

export default NoteCoveEditor;
