/**
 * iOS NotecoveFile Node
 *
 * A block node for displaying arbitrary file attachments stored in sync directories.
 * Matches the desktop's notecoveFile node schema exactly so Yjs documents
 * round-trip correctly between platforms.
 *
 * Tapping the chip sends an openFile message to Swift via the webkit bridge,
 * which opens the file with QLPreviewController.
 */

import { Node, mergeAttributes } from '@tiptap/core';
import { getFileIconCategory, type FileIconCategory } from '../../types/attachment.js';
import { postToSwift } from '../swift-bridge.js';

/**
 * NotecoveFile attributes — must match the desktop FileNodeAttrs exactly.
 */
export interface NotecoveFileAttrs {
  /** Attachment ID (26-char base32 ID in attachments directory) */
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

// Extend TipTap's Commands interface
declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    notecoveFile: {
      insertFile: (attrs: Partial<NotecoveFileAttrs>) => ReturnType;
    };
  }
}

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

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export const NotecoveFile = Node.create({
  name: 'notecoveFile',

  group: 'block',

  atom: true,

  draggable: true,

  addAttributes() {
    return {
      attachmentId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-attachment-id'),
        renderHTML: (attributes: NotecoveFileAttrs) => {
          if (!attributes.attachmentId) return {};
          return { 'data-attachment-id': attributes.attachmentId };
        },
      },
      sdId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-sd-id'),
        renderHTML: (attributes: NotecoveFileAttrs) => {
          if (!attributes.sdId) return {};
          return { 'data-sd-id': attributes.sdId };
        },
      },
      filename: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-filename') ?? null,
        renderHTML: (attributes: NotecoveFileAttrs) => {
          if (!attributes.filename) return {};
          return { 'data-filename': attributes.filename };
        },
      },
      mimeType: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-mime-type') ?? null,
        renderHTML: (attributes: NotecoveFileAttrs) => {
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
        renderHTML: (attributes: NotecoveFileAttrs) => {
          if (attributes.size === null) return {};
          return { 'data-size': String(attributes.size) };
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div.notecove-file' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const { filename, mimeType, size } = node.attrs as NotecoveFileAttrs;
    const category = mimeType ? getFileIconCategory(mimeType) : 'generic';
    const icon = iconForCategory(category);
    return [
      'div',
      mergeAttributes(HTMLAttributes, { class: 'notecove-file' }),
      ['div', { class: 'notecove-file-icon' }, icon],
      [
        'div',
        { class: 'notecove-file-info' },
        ['div', { class: 'notecove-file-filename' }, filename ?? 'Untitled File'],
        size !== null
          ? ['div', { class: 'notecove-file-size' }, formatSize(size)]
          : ['div', { class: 'notecove-file-size' }],
      ],
    ];
  },

  addNodeView() {
    return ({ node }) => {
      const attrs = node.attrs as NotecoveFileAttrs;

      const wrapper = document.createElement('div');
      wrapper.className = 'notecove-file notecove-file--ios';
      wrapper.contentEditable = 'false';
      wrapper.style.cursor = 'pointer';

      // Apply data-* attributes to wrapper for parseHTML round-trips
      if (attrs.attachmentId) wrapper.setAttribute('data-attachment-id', attrs.attachmentId);
      if (attrs.sdId) wrapper.setAttribute('data-sd-id', attrs.sdId);
      if (attrs.filename) wrapper.setAttribute('data-filename', attrs.filename);
      if (attrs.mimeType) wrapper.setAttribute('data-mime-type', attrs.mimeType);
      if (attrs.size !== null) wrapper.setAttribute('data-size', String(attrs.size));

      const iconEl = document.createElement('div');
      iconEl.className = 'notecove-file-icon';

      const infoEl = document.createElement('div');
      infoEl.className = 'notecove-file-info';

      const filenameEl = document.createElement('div');
      filenameEl.className = 'notecove-file-filename';
      filenameEl.textContent = attrs.filename ?? 'Untitled File';

      const sizeEl = document.createElement('div');
      sizeEl.className = 'notecove-file-size';
      if (attrs.size !== null) {
        sizeEl.textContent = formatSize(attrs.size);
      }

      infoEl.appendChild(filenameEl);
      infoEl.appendChild(sizeEl);
      wrapper.appendChild(iconEl);
      wrapper.appendChild(infoEl);

      const updateVisuals = (currentAttrs: NotecoveFileAttrs): void => {
        const category = currentAttrs.mimeType
          ? getFileIconCategory(currentAttrs.mimeType)
          : 'generic';
        iconEl.textContent = iconForCategory(category);
        filenameEl.textContent = currentAttrs.filename ?? 'Untitled File';
        sizeEl.textContent = currentAttrs.size !== null ? formatSize(currentAttrs.size) : '';
      };

      updateVisuals(attrs);

      const handleClick = (): void => {
        const currentAttrs = node.attrs as NotecoveFileAttrs;
        const { attachmentId, sdId, filename, mimeType: mime } = currentAttrs;
        if (!attachmentId || !sdId) return;

        const itemType =
          (window as Window & { __notecoveItemType?: string }).__notecoveItemType ?? 'note';
        const itemId = (window as Window & { __notecoveItemId?: string }).__notecoveItemId ?? '';

        postToSwift('openFile', { attachmentId, sdId, itemType, itemId, filename, mimeType: mime });
      };

      wrapper.addEventListener('click', handleClick);

      return {
        dom: wrapper,
        destroy: () => {
          wrapper.removeEventListener('click', handleClick);
        },
      };
    };
  },

  addCommands() {
    return {
      insertFile:
        (attrs: Partial<NotecoveFileAttrs>) =>
        ({
          commands,
        }: {
          commands: { insertContent: (content: { type: string; attrs: object }) => boolean };
        }) => {
          return commands.insertContent({
            type: this.name,
            attrs,
          });
        },
    };
  },
});
