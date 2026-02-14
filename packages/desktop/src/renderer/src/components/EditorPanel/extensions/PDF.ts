/**
 * NotecovePDF - TipTap PDF Extension
 *
 * A block node extension for displaying PDF attachments stored in note/task directories.
 * PDFs are stored as attachments and referenced by attachmentId.
 *
 * Features:
 * - Click to open PDF viewer modal
 * - Shows thumbnail preview
 * - Shows metadata (filename, page count)
 * - Context menu for export, delete, properties
 * - Copy-on-paste between notes
 *
 * @see plans/task-attachments/PLAN.md Phase 2.5
 */

import { Node, mergeAttributes } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

/**
 * PDF node attributes
 */
export interface PDFNodeAttrs {
  /** Attachment ID (base32 ID in attachments directory) */
  attachmentId: string | null;
  /** Sync directory ID */
  sdId: string | null;
  /** Original filename */
  filename: string | null;
  /** Number of pages in PDF */
  pageCount: number | null;
}

/**
 * Extension options
 */
export interface NotecovePDFOptions {
  /** HTML attributes to add to the wrapper element */
  HTMLAttributes: Record<string, unknown>;
  /** Callback when PDF is clicked (opens viewer) */
  onOpenViewer?: (attachmentId: string, sdId: string) => void;
  /** Callback when context menu is requested */
  onContextMenu?: (
    mouseX: number,
    mouseY: number,
    attrs: PDFNodeAttrs,
    onUpdateAttrs: (attrs: Partial<PDFNodeAttrs>) => void,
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
    notecovePdf: {
      /**
       * Insert a PDF at the current position
       */
      insertPDF: (attrs: Partial<PDFNodeAttrs>) => ReturnType;
      /**
       * Update the attributes of the selected PDF
       */
      updatePDF: (attrs: Partial<PDFNodeAttrs>) => ReturnType;
    };
  }
}

/**
 * NotecovePDF Extension
 *
 * Block node for displaying PDF attachments.
 */
export const NotecovePDF = Node.create<NotecovePDFOptions>({
  name: 'notecovePdf',

  group: 'block',

  atom: true, // Treated as a single unit, not editable content

  draggable: true, // Can be dragged to reorder

  addOptions(): NotecovePDFOptions {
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
        renderHTML: (attributes: PDFNodeAttrs) => {
          if (!attributes.attachmentId) return {};
          return { 'data-attachment-id': attributes.attachmentId };
        },
      },
      sdId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-sd-id'),
        renderHTML: (attributes: PDFNodeAttrs) => {
          if (!attributes.sdId) return {};
          return { 'data-sd-id': attributes.sdId };
        },
      },
      filename: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-filename'),
        renderHTML: (attributes: PDFNodeAttrs) => {
          if (!attributes.filename) return {};
          return { 'data-filename': attributes.filename };
        },
      },
      pageCount: {
        default: null,
        parseHTML: (element) => {
          const count = element.getAttribute('data-page-count');
          return count ? parseInt(count, 10) : null;
        },
        renderHTML: (attributes: PDFNodeAttrs) => {
          if (attributes.pageCount === null) return {};
          return { 'data-page-count': String(attributes.pageCount) };
        },
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div.notecove-pdf',
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    // Static HTML representation (for copy/paste, export, etc.)
    const attrs = HTMLAttributes as PDFNodeAttrs;
    return [
      'div',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        class: 'notecove-pdf',
      }),
      [
        'div',
        { class: 'notecove-pdf-icon' },
        '📄', // PDF icon placeholder
      ],
      [
        'div',
        { class: 'notecove-pdf-info' },
        ['div', { class: 'notecove-pdf-filename' }, attrs.filename || 'Untitled PDF'],
        attrs.pageCount
          ? [
              'div',
              { class: 'notecove-pdf-pages' },
              `${attrs.pageCount} page${attrs.pageCount !== 1 ? 's' : ''}`,
            ]
          : ['div', { class: 'notecove-pdf-pages' }],
      ],
    ];
  },

  addCommands() {
    return {
      insertPDF:
        (attrs) =>
        ({ commands }) => {
          return commands.insertContent({
            type: this.name,
            attrs,
          });
        },
      updatePDF:
        (attrs) =>
        ({ commands }) => {
          return commands.updateAttributes(this.name, attrs);
        },
    };
  },

  addNodeView() {
    return ({ node, HTMLAttributes, getPos, editor }) => {
      // Create the DOM structure
      const wrapper = document.createElement('div');
      wrapper.className = 'notecove-pdf';
      wrapper.contentEditable = 'false';

      const pdfContainer = document.createElement('div');
      pdfContainer.className = 'notecove-pdf-container';

      // Thumbnail container
      const thumbnailContainer = document.createElement('div');
      thumbnailContainer.className = 'notecove-pdf-thumbnail';

      const thumbnail = document.createElement('img');
      thumbnail.className = 'notecove-pdf-thumbnail-image';

      const thumbnailPlaceholder = document.createElement('div');
      thumbnailPlaceholder.className = 'notecove-pdf-thumbnail-placeholder';
      thumbnailPlaceholder.innerHTML = `
        <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" width="48" height="48">
          <path d="M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zM6 20V4h7v5h5v11H6z" fill="currentColor"/>
          <path d="M8 15h8v1H8zm0-2h8v1H8zm0-2h5v1H8z" fill="currentColor"/>
        </svg>
      `;

      const errorPlaceholder = document.createElement('div');
      errorPlaceholder.className = 'notecove-pdf-error';
      errorPlaceholder.textContent = 'PDF not found';
      errorPlaceholder.style.display = 'none';

      thumbnailContainer.appendChild(thumbnailPlaceholder);
      thumbnailContainer.appendChild(thumbnail);
      thumbnailContainer.appendChild(errorPlaceholder);

      // Info container
      const infoContainer = document.createElement('div');
      infoContainer.className = 'notecove-pdf-info';

      const filenameEl = document.createElement('div');
      filenameEl.className = 'notecove-pdf-filename';

      const pagesEl = document.createElement('div');
      pagesEl.className = 'notecove-pdf-pages';

      infoContainer.appendChild(filenameEl);
      infoContainer.appendChild(pagesEl);

      pdfContainer.appendChild(thumbnailContainer);
      pdfContainer.appendChild(infoContainer);
      wrapper.appendChild(pdfContainer);

      // Track whether thumbnail has been loaded
      let hasLoadedThumbnail = false;

      // Apply HTML attributes
      Object.entries(HTMLAttributes).forEach(([key, value]) => {
        if (value !== null && value !== undefined) {
          wrapper.setAttribute(key, String(value));
        }
      });

      /**
       * Load PDF thumbnail
       */
      const loadThumbnail = async (attachmentId: string, sdId: string): Promise<void> => {
        if (hasLoadedThumbnail) return;

        try {
          // Get current item context from extension options
          const itemType = this.options.getItemType ? this.options.getItemType() : 'note';
          const itemId = this.options.getItemId ? this.options.getItemId() : null;

          if (!itemId) {
            console.warn('[NotecovePDF] Cannot load thumbnail: no item ID');
            thumbnail.style.display = 'none';
            thumbnailPlaceholder.style.display = '';
            errorPlaceholder.style.display = 'none';
            hasLoadedThumbnail = true;
            return;
          }

          // Get thumbnail as data URL via IPC
          const thumbnailDataUrl = await window.electronAPI.attachment.getThumbnailDataUrl(
            itemType,
            itemId,
            sdId,
            attachmentId
          );

          if (thumbnailDataUrl) {
            // Use data URL directly
            thumbnail.src = thumbnailDataUrl;
            thumbnail.style.display = '';
            thumbnailPlaceholder.style.display = 'none';
            errorPlaceholder.style.display = 'none';
            hasLoadedThumbnail = true;
          } else {
            // Thumbnail not available - show placeholder
            thumbnail.style.display = 'none';
            thumbnailPlaceholder.style.display = '';
            errorPlaceholder.style.display = 'none';
            hasLoadedThumbnail = true;
          }
        } catch (error) {
          console.error('[NotecovePDF] Failed to load thumbnail:', error);
          thumbnail.style.display = 'none';
          thumbnailPlaceholder.style.display = 'none';
          errorPlaceholder.style.display = '';
          hasLoadedThumbnail = true;
        }
      };

      /**
       * Update the visual state based on node attributes
       */
      const updateVisualState = (nodeAttrs: PDFNodeAttrs): void => {
        const { attachmentId, sdId, filename, pageCount } = nodeAttrs;

        // Update filename
        filenameEl.textContent = filename || 'Untitled PDF';

        // Update page count
        if (pageCount !== null) {
          pagesEl.textContent = `${pageCount} page${pageCount !== 1 ? 's' : ''}`;
          pagesEl.style.display = '';
        } else {
          pagesEl.textContent = '';
          pagesEl.style.display = 'none';
        }

        // Load thumbnail if we have attachmentId and sdId
        if (attachmentId && sdId && !hasLoadedThumbnail) {
          void loadThumbnail(attachmentId, sdId);
        }

        // Show error state if missing required attributes
        if (!attachmentId || !sdId) {
          thumbnail.style.display = 'none';
          thumbnailPlaceholder.style.display = 'none';
          errorPlaceholder.style.display = '';
        }
      };

      /**
       * Handle PDF click - open viewer modal
       */
      const handleClick = (_e: MouseEvent): void => {
        const attrs = node.attrs as PDFNodeAttrs;
        const { attachmentId, sdId } = attrs;

        if (!attachmentId || !sdId) return;

        // Call the onOpenViewer callback if provided
        if (this.options.onOpenViewer) {
          this.options.onOpenViewer(attachmentId, sdId);
        } else {
          // TODO: Default behavior - open PDF viewer modal
          console.log('[NotecovePDF] Open viewer:', { attachmentId, sdId });
        }
      };

      wrapper.addEventListener('click', handleClick);
      wrapper.style.cursor = 'pointer';

      /**
       * Handle context menu - export, delete, properties
       */
      const handleContextMenu = (e: MouseEvent): void => {
        e.preventDefault();
        e.stopPropagation();

        const attrs = node.attrs as PDFNodeAttrs;

        // Callback to update PDF attributes
        const onUpdateAttrs = (newAttrs: Partial<PDFNodeAttrs>): void => {
          if (typeof getPos !== 'function') return;
          const pos = getPos();
          if (typeof pos !== 'number') return;

          editor.commands.updateAttributes(this.name, newAttrs);
        };

        // Callback to delete PDF
        const onDelete = (): void => {
          if (typeof getPos !== 'function') return;
          const pos = getPos();
          if (typeof pos !== 'number') return;

          const tr = editor.state.tr.delete(pos, pos + node.nodeSize);
          editor.view.dispatch(tr);
        };

        // Call the onContextMenu callback if provided
        if (this.options.onContextMenu) {
          this.options.onContextMenu(e.clientX, e.clientY, attrs, onUpdateAttrs, onDelete);
        }
      };

      wrapper.addEventListener('contextmenu', handleContextMenu);

      // Initial setup
      updateVisualState(node.attrs as PDFNodeAttrs);

      // Handle selection styling
      const handleSelection = (): void => {
        if (typeof getPos !== 'function') return;
        const pos = getPos();
        if (typeof pos !== 'number') return;

        const { from, to } = editor.state.selection;
        const isSelected = from <= pos && pos < to;
        wrapper.classList.toggle('ProseMirror-selectednode', isSelected);
      };

      // Listen for selection changes
      editor.on('selectionUpdate', handleSelection);

      return {
        dom: wrapper,

        update: (updatedNode: ProseMirrorNode) => {
          if (updatedNode.type !== this.type) return false;
          updateVisualState(updatedNode.attrs as PDFNodeAttrs);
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

export default NotecovePDF;
