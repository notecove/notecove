/**
 * iOS NotecovePDF Node
 *
 * A block node for displaying PDF attachments stored in sync directories.
 * Matches the desktop's notecovePdf node schema exactly so Yjs documents
 * round-trip correctly between platforms.
 *
 * PDFs are loaded via the notecove:// URL scheme handled by Swift's
 * WKURLSchemeHandler (ImageSchemeHandler). Thumbnails are fetched
 * asynchronously via the Swift bridge.
 */

import { Node, mergeAttributes } from '@tiptap/core';
import { postToSwift } from '../swift-bridge.js';

/**
 * NotecovePDF attributes — must match the desktop PDFNodeAttrs exactly.
 */
export interface NotecovePDFAttrs {
  /** Attachment ID (26-char base32 ID in attachments directory) */
  attachmentId: string | null;
  /** Sync directory ID */
  sdId: string | null;
  /** Original filename */
  filename: string | null;
  /** Number of pages in the PDF */
  pageCount: number | null;
}

// Pending thumbnail callbacks keyed by requestId
const pendingThumbnailCallbacks = new Map<string, (base64: string | null) => void>();

/**
 * Called by Swift (via NoteCoveEditor.setPDFThumbnail) when a thumbnail is ready.
 */
export function setPDFThumbnail(requestId: string, base64DataUrl: string | null): void {
  const callback = pendingThumbnailCallbacks.get(requestId);
  if (callback) {
    pendingThumbnailCallbacks.delete(requestId);
    callback(base64DataUrl);
  }
}

/**
 * Request a PDF thumbnail from Swift.
 * Returns a promise that resolves with a base64 data URL, or null on failure.
 */
function requestThumbnail(
  attachmentId: string,
  sdId: string,
  itemType: string,
  itemId: string
): Promise<string | null> {
  return new Promise((resolve) => {
    const requestId = `pdf-thumb-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    pendingThumbnailCallbacks.set(requestId, resolve);
    postToSwift('requestPDFThumbnail', {
      requestId,
      attachmentId,
      sdId,
      itemType,
      itemId,
    });
    // Timeout after 10s to avoid leaking callbacks
    setTimeout(() => {
      if (pendingThumbnailCallbacks.has(requestId)) {
        pendingThumbnailCallbacks.delete(requestId);
        resolve(null);
      }
    }, 10000);
  });
}

/**
 * NotecovePDF TipTap Node Extension (iOS)
 *
 * Block node for displaying PDF attachments. Matches the desktop's notecovePdf
 * node name and HTML schema so shared Yjs documents are compatible.
 */
export const NotecovePDF = Node.create({
  name: 'notecovePdf',

  group: 'block',

  atom: true,

  draggable: true,

  addAttributes() {
    return {
      attachmentId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-attachment-id'),
        renderHTML: (attributes: NotecovePDFAttrs) => {
          if (!attributes.attachmentId) return {};
          return { 'data-attachment-id': attributes.attachmentId };
        },
      },
      sdId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-sd-id'),
        renderHTML: (attributes: NotecovePDFAttrs) => {
          if (!attributes.sdId) return {};
          return { 'data-sd-id': attributes.sdId };
        },
      },
      filename: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-filename') ?? null,
        renderHTML: (attributes: NotecovePDFAttrs) => {
          if (!attributes.filename) return {};
          return { 'data-filename': attributes.filename };
        },
      },
      pageCount: {
        default: null,
        parseHTML: (element) => {
          const count = element.getAttribute('data-page-count');
          return count !== null ? parseInt(count, 10) : null;
        },
        renderHTML: (attributes: NotecovePDFAttrs) => {
          if (attributes.pageCount === null) return {};
          return { 'data-page-count': String(attributes.pageCount) };
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div.notecove-pdf' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    // Static HTML representation matching the desktop's renderHTML output.
    // This is used for copy/paste and document serialization.
    // Use node.attrs for display content; HTMLAttributes contains the rendered data-* attrs.
    const { filename, pageCount } = node.attrs as NotecovePDFAttrs;
    return [
      'div',
      mergeAttributes(HTMLAttributes, { class: 'notecove-pdf' }),
      ['div', { class: 'notecove-pdf-icon' }, '📄'],
      [
        'div',
        { class: 'notecove-pdf-info' },
        ['div', { class: 'notecove-pdf-filename' }, filename ?? 'Untitled PDF'],
        pageCount !== null
          ? [
              'div',
              { class: 'notecove-pdf-pages' },
              `${pageCount} page${pageCount !== 1 ? 's' : ''}`,
            ]
          : ['div', { class: 'notecove-pdf-pages' }],
      ],
    ];
  },

  addNodeView() {
    return ({ node }) => {
      const attrs = node.attrs as NotecovePDFAttrs;

      // Wrapper
      const wrapper = document.createElement('div');
      wrapper.className = 'notecove-pdf notecove-pdf--ios';
      wrapper.contentEditable = 'false';
      wrapper.style.cursor = 'pointer';

      // Thumbnail container
      const thumbnailContainer = document.createElement('div');
      thumbnailContainer.className = 'notecove-pdf-thumbnail';

      const thumbnail = document.createElement('img');
      thumbnail.className = 'notecove-pdf-thumbnail-image';
      thumbnail.style.display = 'none';

      // Placeholder icon shown while thumbnail loads or if unavailable
      const placeholder = document.createElement('div');
      placeholder.className = 'notecove-pdf-thumbnail-placeholder';
      placeholder.innerHTML = `
        <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" width="48" height="48">
          <path d="M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zM6 20V4h7v5h5v11H6z" fill="currentColor"/>
          <path d="M8 15h8v1H8zm0-2h8v1H8zm0-2h5v1H8z" fill="currentColor"/>
        </svg>
      `;

      thumbnailContainer.appendChild(placeholder);
      thumbnailContainer.appendChild(thumbnail);

      // Info section
      const infoContainer = document.createElement('div');
      infoContainer.className = 'notecove-pdf-info';

      const filenameEl = document.createElement('div');
      filenameEl.className = 'notecove-pdf-filename';
      filenameEl.textContent = attrs.filename ?? 'Untitled PDF';

      const pagesEl = document.createElement('div');
      pagesEl.className = 'notecove-pdf-pages';
      if (attrs.pageCount !== null) {
        pagesEl.textContent = `${attrs.pageCount} page${attrs.pageCount !== 1 ? 's' : ''}`;
      }

      infoContainer.appendChild(filenameEl);
      infoContainer.appendChild(pagesEl);

      wrapper.appendChild(thumbnailContainer);
      wrapper.appendChild(infoContainer);

      // Load thumbnail asynchronously via Swift bridge
      const loadThumbnail = (currentAttrs: NotecovePDFAttrs): void => {
        const { attachmentId, sdId } = currentAttrs;
        if (!attachmentId || !sdId) return;

        // Get current item context from module state
        const itemType =
          (window as Window & { __notecoveItemType?: string }).__notecoveItemType ?? 'note';
        const itemId = (window as Window & { __notecoveItemId?: string }).__notecoveItemId ?? '';
        if (!itemId) return;

        void requestThumbnail(attachmentId, sdId, itemType, itemId).then((base64) => {
          if (base64) {
            thumbnail.src = base64;
            thumbnail.style.display = '';
            placeholder.style.display = 'none';
          }
        });
      };

      loadThumbnail(attrs);

      // Tap handler: open PDF in QLPreviewController via Swift bridge
      const handleClick = (): void => {
        const currentAttrs = node.attrs as NotecovePDFAttrs;
        const { attachmentId, sdId, filename } = currentAttrs;
        if (!attachmentId || !sdId) return;

        const itemType =
          (window as Window & { __notecoveItemType?: string }).__notecoveItemType ?? 'note';
        const itemId = (window as Window & { __notecoveItemId?: string }).__notecoveItemId ?? '';

        postToSwift('openPDF', { attachmentId, sdId, itemType, itemId, filename });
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
      insertPDF:
        (attrs: Partial<NotecovePDFAttrs>) =>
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

export default NotecovePDF;
