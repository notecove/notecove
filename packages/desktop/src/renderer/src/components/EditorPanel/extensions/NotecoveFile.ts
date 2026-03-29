/**
 * NotecoveFile - TipTap File Attachment Extension
 *
 * A block node extension for displaying arbitrary file attachments stored
 * in note/task directories. Files are downloaded when the user clicks the node.
 *
 * Features:
 * - Displays filename, MIME type icon, and file size
 * - Click to download/open via OS shell
 * - Context menu for export, delete, properties
 * - Copy-on-paste between notes
 *
 * The node name `notecoveFile` matches the iOS node exactly so Yjs documents
 * round-trip correctly between platforms.
 */

import { Node, mergeAttributes } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { getFileIconCategory, type FileIconCategory } from '@notecove/shared';

/**
 * File attachment node attributes
 */
export interface FileNodeAttrs {
  /** Attachment ID (base32 ID in attachments directory) */
  attachmentId: string | null;
  /** Sync directory ID */
  sdId: string | null;
  /** Original filename */
  filename: string | null;
  /** MIME type of the file */
  mimeType: string | null;
  /** File size in bytes */
  size: number | null;
}

/**
 * Extension options
 */
interface NotecoveFileOptions {
  /** HTML attributes to add to the wrapper element */
  HTMLAttributes: Record<string, unknown>;
  /** Callback when context menu is requested */
  onContextMenu?: (
    mouseX: number,
    mouseY: number,
    attrs: FileNodeAttrs,
    onUpdateAttrs: (attrs: Partial<FileNodeAttrs>) => void,
    onDelete: () => void
  ) => void;
  /** Get current item type (note or task) */
  getItemType?: () => 'note' | 'task';
  /** Get current item ID (note ID or task ID) */
  getItemId?: () => string | null;
}

// Extend TipTap's Commands interface
declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    notecoveFile: {
      /** Insert a file attachment at the current position */
      insertFile: (attrs: Partial<FileNodeAttrs>) => ReturnType;
      /** Update the attributes of the selected file node */
      updateFile: (attrs: Partial<FileNodeAttrs>) => ReturnType;
    };
  }
}

/**
 * Format bytes to a compact human-readable string.
 */
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

/**
 * Return an emoji icon for the given category (used only in static renderHTML).
 */
function iconForCategory(category: FileIconCategory): string {
  switch (category) {
    case 'document':
      return '📄';
    case 'spreadsheet':
      return '📊';
    case 'presentation':
      return '📽';
    case 'archive':
      return '🗜';
    case 'audio':
      return '🎵';
    case 'text':
      return '📝';
    case 'code':
      return '💻';
    default:
      return '📎';
  }
}

/**
 * NotecoveFile Extension
 *
 * Block node for displaying arbitrary file attachments.
 */
export const NotecoveFile = Node.create<NotecoveFileOptions>({
  name: 'notecoveFile',

  group: 'block',

  atom: true,

  draggable: true,

  addOptions(): NotecoveFileOptions {
    return {
      HTMLAttributes: {},
      getItemType: () => 'note' as 'note' | 'task',
      getItemId: () => null,
    };
  },

  addAttributes() {
    return {
      attachmentId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-attachment-id'),
        renderHTML: (attributes: FileNodeAttrs) => {
          if (!attributes.attachmentId) return {};
          return { 'data-attachment-id': attributes.attachmentId };
        },
      },
      sdId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-sd-id'),
        renderHTML: (attributes: FileNodeAttrs) => {
          if (!attributes.sdId) return {};
          return { 'data-sd-id': attributes.sdId };
        },
      },
      filename: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-filename'),
        renderHTML: (attributes: FileNodeAttrs) => {
          if (!attributes.filename) return {};
          return { 'data-filename': attributes.filename };
        },
      },
      mimeType: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-mime-type'),
        renderHTML: (attributes: FileNodeAttrs) => {
          if (!attributes.mimeType) return {};
          return { 'data-mime-type': attributes.mimeType };
        },
      },
      size: {
        default: null,
        parseHTML: (element) => {
          const s = element.getAttribute('data-size');
          return s !== null ? parseInt(s, 10) : null;
        },
        renderHTML: (attributes: FileNodeAttrs) => {
          if (attributes.size === null) return {};
          return { 'data-size': String(attributes.size) };
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div.notecove-file' }];
  },

  renderHTML({ HTMLAttributes }) {
    // Static HTML for copy/paste and export — no addNodeView fallback needed here
    const attrs = HTMLAttributes as FileNodeAttrs;
    const category = attrs.mimeType ? getFileIconCategory(attrs.mimeType) : 'generic';
    const icon = iconForCategory(category);
    return [
      'div',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, { class: 'notecove-file' }),
      ['div', { class: 'notecove-file-icon' }, icon],
      [
        'div',
        { class: 'notecove-file-info' },
        ['div', { class: 'notecove-file-filename' }, attrs.filename ?? 'Untitled File'],
        attrs.size !== null
          ? ['div', { class: 'notecove-file-size' }, formatSize(attrs.size)]
          : ['div', { class: 'notecove-file-size' }],
      ],
    ];
  },

  addCommands() {
    return {
      insertFile:
        (attrs) =>
        ({ commands }) =>
          commands.insertContent({ type: this.name, attrs }),
      updateFile:
        (attrs) =>
        ({ commands }) =>
          commands.updateAttributes(this.name, attrs),
    };
  },

  addNodeView() {
    return ({ node, HTMLAttributes, getPos, editor }) => {
      const wrapper = document.createElement('div');
      wrapper.className = 'notecove-file';
      wrapper.contentEditable = 'false';
      wrapper.style.cursor = 'pointer';

      // Apply HTML data attributes to wrapper
      Object.entries(HTMLAttributes).forEach(([key, value]) => {
        if (value !== null && value !== undefined) {
          wrapper.setAttribute(key, String(value));
        }
      });

      const iconEl = document.createElement('div');
      iconEl.className = 'notecove-file-icon';

      const infoEl = document.createElement('div');
      infoEl.className = 'notecove-file-info';

      const filenameEl = document.createElement('div');
      filenameEl.className = 'notecove-file-filename';

      const sizeEl = document.createElement('div');
      sizeEl.className = 'notecove-file-size';

      infoEl.appendChild(filenameEl);
      infoEl.appendChild(sizeEl);
      wrapper.appendChild(iconEl);
      wrapper.appendChild(infoEl);

      const updateVisuals = (attrs: FileNodeAttrs): void => {
        const category = attrs.mimeType ? getFileIconCategory(attrs.mimeType) : 'generic';
        iconEl.textContent = iconForCategory(category);
        filenameEl.textContent = attrs.filename ?? 'Untitled File';
        sizeEl.textContent = attrs.size !== null ? formatSize(attrs.size) : '';
      };

      updateVisuals(node.attrs as FileNodeAttrs);

      // Click: open file via shell
      const handleClick = (): void => {
        const attrs = node.attrs as FileNodeAttrs;
        const { attachmentId, sdId } = attrs;
        if (!attachmentId || !sdId) return;

        const itemType = this.options.getItemType ? this.options.getItemType() : 'note';
        const itemId = this.options.getItemId ? this.options.getItemId() : null;
        if (!itemId) return;

        void window.electronAPI.attachment
          .getFilePath(itemType, itemId, sdId, attachmentId)
          .then((filePath) => {
            if (filePath) {
              window.electronAPI.shell.openPath(filePath).catch((err: unknown) => {
                console.error('[NotecoveFile] Failed to open file:', err);
              });
            } else {
              console.warn('[NotecoveFile] File path not found for attachment:', attachmentId);
            }
          });
      };

      wrapper.addEventListener('click', handleClick);

      // Context menu
      const handleContextMenu = (e: MouseEvent): void => {
        e.preventDefault();
        e.stopPropagation();

        const attrs = node.attrs as FileNodeAttrs;

        const onUpdateAttrs = (newAttrs: Partial<FileNodeAttrs>): void => {
          if (typeof getPos !== 'function') return;
          if (typeof getPos() !== 'number') return;
          editor.commands.updateAttributes(this.name, newAttrs);
        };

        const onDelete = (): void => {
          if (typeof getPos !== 'function') return;
          const pos = getPos();
          if (typeof pos !== 'number') return;
          const tr = editor.state.tr.delete(pos, pos + node.nodeSize);
          editor.view.dispatch(tr);
        };

        if (this.options.onContextMenu) {
          this.options.onContextMenu(e.clientX, e.clientY, attrs, onUpdateAttrs, onDelete);
        }
      };

      wrapper.addEventListener('contextmenu', handleContextMenu);

      // Selection styling
      const handleSelection = (): void => {
        if (typeof getPos !== 'function') return;
        const pos = getPos();
        if (typeof pos !== 'number') return;
        const { from, to } = editor.state.selection;
        wrapper.classList.toggle('ProseMirror-selectednode', from <= pos && pos < to);
      };
      editor.on('selectionUpdate', handleSelection);

      return {
        dom: wrapper,

        update: (updatedNode: ProseMirrorNode) => {
          if (updatedNode.type !== this.type) return false;
          updateVisuals(updatedNode.attrs as FileNodeAttrs);
          return true;
        },

        selectNode: () => {
          wrapper.classList.add('ProseMirror-selectednode');
        },

        deselectNode: () => {
          wrapper.classList.remove('ProseMirror-selectednode');
        },

        destroy: () => {
          editor.off('selectionUpdate', handleSelection);
          wrapper.removeEventListener('click', handleClick);
          wrapper.removeEventListener('contextmenu', handleContextMenu);
        },
      };
    };
  },
});
