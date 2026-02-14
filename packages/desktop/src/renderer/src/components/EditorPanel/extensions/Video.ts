/**
 * NotecoveVideo - TipTap Video Extension
 *
 * A block node extension for displaying video attachments stored in note/task directories.
 * Videos are stored as attachments and referenced by attachmentId.
 *
 * Features:
 * - Inline video playback with custom controls
 * - Shows thumbnail when not playing
 * - Click to play inline (no modal)
 * - Context menu for export, delete, properties
 * - Copy-on-paste between notes
 *
 * @see plans/task-attachments/PLAN.md Phase 3.5
 */

import { Node, mergeAttributes } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { createRoot, type Root } from 'react-dom/client';
import { VideoPlayer } from '../../../components/VideoPlayer/VideoPlayer';
import React from 'react';

/**
 * Video node attributes
 */
export interface VideoNodeAttrs {
  /** Attachment ID (base32 ID in attachments directory) */
  attachmentId: string | null;
  /** Sync directory ID */
  sdId: string | null;
  /** Original filename */
  filename: string | null;
  /** Video duration in seconds */
  duration: number | null;
  /** Video width in pixels */
  width: number | null;
  /** Video height in pixels */
  height: number | null;
}

/**
 * Extension options
 */
export interface NotecoveVideoOptions {
  /** HTML attributes to add to the wrapper element */
  HTMLAttributes: Record<string, unknown>;
  /** Callback when context menu is requested */
  onContextMenu?: (
    mouseX: number,
    mouseY: number,
    attrs: VideoNodeAttrs,
    onUpdateAttrs: (attrs: Partial<VideoNodeAttrs>) => void,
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
    notecoveVideo: {
      /**
       * Insert a video at the current position
       */
      insertVideo: (attrs: Partial<VideoNodeAttrs>) => ReturnType;
      /**
       * Update the attributes of the selected video
       */
      updateVideo: (attrs: Partial<VideoNodeAttrs>) => ReturnType;
    };
  }
}

/**
 * NotecoveVideo Extension
 *
 * Block node for displaying video attachments with inline playback.
 */
export const NotecoveVideo = Node.create<NotecoveVideoOptions>({
  name: 'notecoveVideo',

  group: 'block',

  atom: true, // Treated as a single unit, not editable content

  draggable: true, // Can be dragged to reorder

  addOptions(): NotecoveVideoOptions {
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
        renderHTML: (attributes: VideoNodeAttrs) => {
          if (!attributes.attachmentId) return {};
          return { 'data-attachment-id': attributes.attachmentId };
        },
      },
      sdId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-sd-id'),
        renderHTML: (attributes: VideoNodeAttrs) => {
          if (!attributes.sdId) return {};
          return { 'data-sd-id': attributes.sdId };
        },
      },
      filename: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-filename'),
        renderHTML: (attributes: VideoNodeAttrs) => {
          if (!attributes.filename) return {};
          return { 'data-filename': attributes.filename };
        },
      },
      duration: {
        default: null,
        parseHTML: (element) => {
          const dur = element.getAttribute('data-duration');
          return dur ? parseFloat(dur) : null;
        },
        renderHTML: (attributes: VideoNodeAttrs) => {
          if (attributes.duration === null) return {};
          return { 'data-duration': String(attributes.duration) };
        },
      },
      width: {
        default: null,
        parseHTML: (element) => {
          const w = element.getAttribute('data-width');
          return w ? parseInt(w, 10) : null;
        },
        renderHTML: (attributes: VideoNodeAttrs) => {
          if (attributes.width === null) return {};
          return { 'data-width': String(attributes.width) };
        },
      },
      height: {
        default: null,
        parseHTML: (element) => {
          const h = element.getAttribute('data-height');
          return h ? parseInt(h, 10) : null;
        },
        renderHTML: (attributes: VideoNodeAttrs) => {
          if (attributes.height === null) return {};
          return { 'data-height': String(attributes.height) };
        },
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div.notecove-video',
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    // Static HTML representation (for copy/paste, export, etc.)
    const attrs = HTMLAttributes as VideoNodeAttrs;
    return [
      'div',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        class: 'notecove-video',
      }),
      [
        'div',
        { class: 'notecove-video-icon' },
        '🎥', // Video icon placeholder
      ],
      [
        'div',
        { class: 'notecove-video-info' },
        ['div', { class: 'notecove-video-filename' }, attrs.filename || 'Untitled Video'],
        attrs.duration
          ? ['div', { class: 'notecove-video-duration' }, formatDuration(attrs.duration)]
          : ['div', { class: 'notecove-video-duration' }],
      ],
    ];
  },

  addCommands() {
    return {
      insertVideo:
        (attrs) =>
        ({ commands }) => {
          return commands.insertContent({
            type: this.name,
            attrs,
          });
        },
      updateVideo:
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
      wrapper.className = 'notecove-video';
      wrapper.contentEditable = 'false';

      const videoContainer = document.createElement('div');
      videoContainer.className = 'notecove-video-container';

      // Error placeholder
      const errorPlaceholder = document.createElement('div');
      errorPlaceholder.className = 'notecove-video-error';
      errorPlaceholder.innerHTML = `
        <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" width="48" height="48">
          <path d="M18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4h-4z" fill="currentColor"/>
          <path d="M10 12l5.5 3.5L10 19V12z" fill="currentColor"/>
        </svg>
        <div class="notecove-video-error-text">Video not found</div>
      `;
      errorPlaceholder.style.display = 'none';

      // React root container for VideoPlayer
      const playerContainer = document.createElement('div');
      playerContainer.className = 'notecove-video-player-container';

      videoContainer.appendChild(playerContainer);
      videoContainer.appendChild(errorPlaceholder);
      wrapper.appendChild(videoContainer);

      // React root for rendering VideoPlayer component
      let reactRoot: Root | null = null;
      let currentVideoPath: string | null = null;

      // Apply HTML attributes
      Object.entries(HTMLAttributes).forEach(([key, value]) => {
        if (value !== null && value !== undefined) {
          wrapper.setAttribute(key, String(value));
        }
      });

      /**
       * Load video and render VideoPlayer component
       */
      const loadVideo = async (
        attachmentId: string,
        sdId: string,
        filename: string | null,
        width: number | null,
        height: number | null
      ): Promise<void> => {
        try {
          // Get current item context from extension options
          const itemType = this.options.getItemType ? this.options.getItemType() : 'note';
          const itemId = this.options.getItemId ? this.options.getItemId() : null;

          if (!itemId) {
            console.warn('[NotecoveVideo] Cannot load video: no item ID');
            playerContainer.style.display = 'none';
            errorPlaceholder.style.display = '';
            return;
          }

          // Get video path via IPC
          const videoPath = await window.electronAPI.attachment.getVideoPath(
            itemType,
            itemId,
            sdId,
            attachmentId
          );

          if (!videoPath) {
            console.warn('[NotecoveVideo] No video path returned');
            playerContainer.style.display = 'none';
            errorPlaceholder.style.display = '';
            return;
          }

          currentVideoPath = videoPath;

          // Check if node is selected
          const isSelected =
            editor.state.selection.from <= (getPos() ?? -1) &&
            (getPos() ?? -1) < editor.state.selection.to;

          // Render VideoPlayer component using React
          if (!reactRoot) {
            reactRoot = createRoot(playerContainer);
          }

          // Build props object, conditionally including optional properties
          const playerProps: {
            videoPath: string;
            filename?: string;
            width?: number;
            height?: number;
            selected?: boolean;
            onError?: (error: Error) => void;
          } = {
            videoPath,
            selected: isSelected,
            onError: (error) => {
              console.error('[NotecoveVideo] Video playback error:', error);
              playerContainer.style.display = 'none';
              errorPlaceholder.style.display = '';
            },
          };

          if (filename !== null) playerProps.filename = filename;
          if (width !== null) playerProps.width = width;
          if (height !== null) playerProps.height = height;

          reactRoot.render(React.createElement(VideoPlayer, playerProps));

          playerContainer.style.display = '';
          errorPlaceholder.style.display = 'none';
        } catch (error) {
          console.error('[NotecoveVideo] Failed to load video:', error);
          playerContainer.style.display = 'none';
          errorPlaceholder.style.display = '';
        }
      };

      /**
       * Update the visual state based on node attributes
       */
      const updateVisualState = (nodeAttrs: VideoNodeAttrs): void => {
        const { attachmentId, sdId, filename, width, height } = nodeAttrs;

        // Load video if we have attachmentId and sdId
        if (attachmentId && sdId) {
          void loadVideo(attachmentId, sdId, filename, width, height);
        } else {
          // Show error state if missing required attributes
          playerContainer.style.display = 'none';
          errorPlaceholder.style.display = '';
        }
      };

      /**
       * Handle context menu - export, delete, properties
       */
      const handleContextMenu = (e: MouseEvent): void => {
        e.preventDefault();
        e.stopPropagation();

        const attrs = node.attrs as VideoNodeAttrs;

        // Callback to update video attributes
        const onUpdateAttrs = (newAttrs: Partial<VideoNodeAttrs>): void => {
          if (typeof getPos !== 'function') return;
          const pos = getPos();
          if (typeof pos !== 'number') return;

          editor.commands.updateAttributes(this.name, newAttrs);
        };

        // Callback to delete video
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
      updateVisualState(node.attrs as VideoNodeAttrs);

      // Handle selection styling
      const handleSelection = (): void => {
        if (typeof getPos !== 'function') return;
        const pos = getPos();
        if (typeof pos !== 'number') return;

        const { from, to } = editor.state.selection;
        const isSelected = from <= pos && pos < to;
        wrapper.classList.toggle('ProseMirror-selectednode', isSelected);

        // Update VideoPlayer's selected prop
        if (reactRoot && currentVideoPath) {
          const attrs = node.attrs as VideoNodeAttrs;

          // Build props object, conditionally including optional properties
          const playerProps: {
            videoPath: string;
            filename?: string;
            width?: number;
            height?: number;
            selected?: boolean;
          } = {
            videoPath: currentVideoPath,
            selected: isSelected,
          };

          if (attrs.filename !== null) playerProps.filename = attrs.filename;
          if (attrs.width !== null) playerProps.width = attrs.width;
          if (attrs.height !== null) playerProps.height = attrs.height;

          reactRoot.render(React.createElement(VideoPlayer, playerProps));
        }
      };

      // Listen for selection changes
      editor.on('selectionUpdate', handleSelection);

      return {
        dom: wrapper,

        update: (updatedNode: ProseMirrorNode) => {
          if (updatedNode.type !== this.type) return false;
          updateVisualState(updatedNode.attrs as VideoNodeAttrs);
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
          wrapper.removeEventListener('contextmenu', handleContextMenu);
          if (reactRoot) {
            reactRoot.unmount();
            reactRoot = null;
          }
        },
      };
    };
  },
});

/**
 * Format duration in seconds as MM:SS
 */
function formatDuration(seconds: number): string {
  if (isNaN(seconds) || !isFinite(seconds)) {
    return '0:00';
  }

  const minutes = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${minutes}:${secs.toString().padStart(2, '0')}`;
}

export default NotecoveVideo;
