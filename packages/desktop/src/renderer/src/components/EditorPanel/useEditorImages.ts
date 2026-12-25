/**
 * Editor Images Hook
 *
 * Handles image drag-and-drop and keyboard shortcuts for image insertion.
 */

import { useEffect, type RefObject } from 'react';
import type { Editor } from '@tiptap/react';

/**
 * Map of file extensions to MIME types for image files.
 * Used when file.type is empty (common when dropping files from Finder on macOS).
 */
const EXTENSION_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  heic: 'image/heic',
  heif: 'image/heif',
};

/**
 * Get MIME type from filename extension.
 * Returns null if extension is not a supported image type.
 */
function getMimeTypeFromFilename(filename: string): string | null {
  const lastDotIndex = filename.lastIndexOf('.');
  if (lastDotIndex === -1) return null;
  const extension = filename.slice(lastDotIndex + 1).toLowerCase();
  return EXTENSION_TO_MIME[extension] ?? null;
}

/**
 * Check if a file is an image, using both file.type and filename extension.
 * Returns the MIME type if it's an image, or null otherwise.
 */
export function getImageMimeType(file: File): string | null {
  // First try the file's MIME type
  if (file.type.startsWith('image/')) {
    return file.type;
  }
  // Fall back to inferring from extension (common when dropping from Finder)
  return getMimeTypeFromFilename(file.name);
}

/**
 * Whether an editor item is a note, a task, or a channel — determines which
 * IPC namespace (`media.saveForNote` vs. `media.saveForTask` vs.
 * `media.saveForChannel`, etc.) a save routes to.
 */
export type ItemType = 'note' | 'task' | 'channel';

/**
 * Save media to the note's, task's or channel's own ordinal-based attachment
 * storage, routing to whichever IPC method matches itemType.
 */
export function saveMediaForItem(
  sdId: string,
  itemId: string,
  itemType: ItemType,
  data: Uint8Array,
  mimeType: string,
  originalFilename: string
) {
  if (itemType === 'task') {
    return window.electronAPI.media.saveForTask(sdId, itemId, data, mimeType, originalFilename);
  }
  if (itemType === 'channel') {
    return window.electronAPI.media.saveForChannel(sdId, itemId, data, mimeType, originalFilename);
  }
  return window.electronAPI.media.saveForNote(sdId, itemId, data, mimeType, originalFilename);
}

/**
 * Save an editor image (from paste or drop), routing to the co-located
 * ordinal-based attachment storage when an itemId is available (so the
 * CLI's attachment endpoints, which only read that storage, can find it),
 * falling back to legacy hash-based storage otherwise (gh#121). The legacy
 * fallback has no per-item directory to store a filename alongside, so
 * `originalFilename` is only honored when itemId is present.
 */
export async function savePastedImage(
  sdId: string,
  itemId: string | null,
  itemType: ItemType,
  data: Uint8Array,
  mimeType: string,
  originalFilename: string
): Promise<{ imageId: string }> {
  if (itemId) {
    const result = await saveMediaForItem(sdId, itemId, itemType, data, mimeType, originalFilename);
    return { imageId: result.mediaRef };
  }
  const result = await window.electronAPI.image.save(sdId, data, mimeType);
  return { imageId: result.imageId };
}

/**
 * Open the file picker and save selected images to the note's, task's or channel's
 * own ordinal-based attachment storage, routing to whichever IPC method matches itemType.
 */
export function pickAndSaveMediaForItem(sdId: string, itemId: string, itemType: ItemType) {
  if (itemType === 'task') {
    return window.electronAPI.media.pickAndSaveForTask(sdId, itemId);
  }
  if (itemType === 'channel') {
    return window.electronAPI.media.pickAndSaveForChannel(sdId, itemId);
  }
  return window.electronAPI.media.pickAndSaveForNote(sdId, itemId);
}

/**
 * Hook to handle image insertion via drag-and-drop and keyboard shortcuts.
 *
 * Features:
 * - DOM-level drop handler for image files (handles drops on container too)
 * - Keyboard shortcut Cmd+Shift+M / Ctrl+Shift+M for file picker
 * - Supports multiple image formats including HEIC
 * - Automatically saves images to active SD and inserts nodes
 * - Uses ordinal-based media storage when itemId is available (Phase 12)
 *
 * @param editor - TipTap editor instance
 * @param editorContainerRef - Ref to the scrollable editor container (drop zone)
 * @param itemId - Note or task ID for ordinal-based media storage (optional, falls back to legacy)
 * @param itemType - Whether itemId refers to a note, a task, or a channel (default: 'note')
 * @param onError - Called with a user-facing message when a drop/paste/picker action fails
 */
export function useEditorImages(
  editor: Editor | null,
  editorContainerRef: RefObject<HTMLDivElement | null>,
  itemId?: string | null,
  itemType: ItemType = 'note',
  onError?: (message: string) => void
): void {
  // DOM-level drop handler for image files
  // We handle drops at the document level because:
  // 1. ProseMirror's handleDrop prop doesn't get triggered by synthetic events
  // 2. Native file drops from Finder often land on container elements, not the editor itself
  // We check if the drop is within the editor container and handle it accordingly.
  // If dropped in the container but below the editor content, append to the end.
  useEffect(() => {
    if (!editor) return;

    // Reference to the editor DOM and container
    // TipTap 3: editor.view throws if not mounted yet
    let editorDom: HTMLElement;
    try {
      editorDom = editor.view.dom;
    } catch {
      return; // Editor not mounted yet
    }
    const dropZone = editorContainerRef.current; // The scrollable container with the editor

    const handleDocumentDrop = async (event: DragEvent) => {
      const dataTransfer = event.dataTransfer;
      if (!dataTransfer) return;

      // Only handle file drops (images). Skip non-file drags (e.g. react-dnd
      // internal reorder operations) so they aren't intercepted.
      const hasFiles = dataTransfer.types.includes('Files');
      if (!hasFiles) return;

      // Check if the drop target is within the drop zone (editor container)
      const target = event.target as HTMLElement;
      const isInDropZone = dropZone?.contains(target);
      const isDirectlyOnEditor = editorDom.contains(target);

      console.log(
        '[useEditorImages] Document drop - target:',
        target,
        'isInDropZone:',
        isInDropZone,
        'isDirectlyOnEditor:',
        isDirectlyOnEditor
      );

      if (!isInDropZone) {
        console.log('[useEditorImages] Drop not in drop zone, ignoring');
        return;
      }

      // Determine where to insert: at cursor if on editor, at end if on container
      const insertAtEnd = !isDirectlyOnEditor;
      console.log('[useEditorImages] Insert at end:', insertAtEnd);

      // Check both files and items (items works better in some contexts like tests)
      const files = dataTransfer.files;
      const items = dataTransfer.items;

      // Debug logging
      console.log('[useEditorImages] Drop event - files:', files.length, 'items:', items.length);
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        if (f) {
          console.log(
            `[useEditorImages] File ${i}: name="${f.name}" type="${f.type}" size=${f.size}`
          );
        }
      }

      // Collect files to process — separate images from other files
      // We use getImageMimeType which checks both file.type and filename extension,
      // since files dropped from Finder on macOS often have empty file.type
      const imageFiles: { file: File; mimeType: string }[] = [];
      const otherFiles: File[] = [];

      const classifyFile = (file: File): void => {
        const mimeType = getImageMimeType(file);
        if (mimeType) {
          imageFiles.push({ file, mimeType });
        } else {
          otherFiles.push(file);
        }
      };

      // First try files (preferred for native drops)
      if (files.length > 0) {
        for (const file of files) {
          classifyFile(file);
        }
      }

      // If no files found, try items (works better in synthetic events)
      if (imageFiles.length === 0 && otherFiles.length === 0 && items.length > 0) {
        for (const item of items) {
          if (item.kind === 'file') {
            const file = item.getAsFile();
            if (file) {
              classifyFile(file);
            }
          }
        }
      }

      if (imageFiles.length === 0 && otherFiles.length === 0) return;

      // Prevent default drop handling
      event.preventDefault();
      event.stopPropagation();

      // Process each image file
      for (const { file, mimeType } of imageFiles) {
        console.log(
          '[useEditorImages] DOM drop handler: Image detected, type:',
          mimeType,
          'name:',
          file.name
        );

        try {
          // Read as ArrayBuffer and save via IPC
          const buffer = await file.arrayBuffer();

          // Get the active SD to save the image in
          const sdId = await window.electronAPI.sd.getActive();
          if (!sdId) {
            console.error('[useEditorImages] No active SD, cannot save dropped image');
            onError?.('No active storage directory selected. Could not save the image.');
            return;
          }

          const data = new Uint8Array(buffer);

          console.log(
            '[useEditorImages] Saving dropped image, size:',
            data.length,
            'type:',
            mimeType
          );

          // Save the image via IPC, routing to co-located or legacy storage
          // depending on itemId availability (shared with the paste handler
          // in TipTapEditor.tsx, so the two insertion paths can't diverge).
          const { imageId } = await savePastedImage(
            sdId,
            itemId ?? null,
            itemType,
            data,
            mimeType,
            file.name
          );
          console.log('[useEditorImages] Dropped image saved with ID:', imageId);

          // The editor may have unmounted while this save was in flight.
          if (editor.isDestroyed) return;

          // Insert the image node
          // TipTap 3: editor.view throws if not mounted yet (shouldn't happen in drop handler)
          let state, dispatch;
          try {
            ({ state, dispatch } = editor.view);
          } catch {
            console.error('[useEditorImages] Editor view not available');
            onError?.("Couldn't insert the image: the editor is not ready.");
            return;
          }
          const imageNode = state.schema.nodes['notecoveImage'];
          if (imageNode) {
            const node = imageNode.create({
              imageId,
              sdId,
            });

            let tr;
            if (insertAtEnd) {
              // Insert at the end of the document
              const endPos = state.doc.content.size;
              tr = state.tr.insert(endPos, node);
              console.log('[useEditorImages] Inserting image at end, position:', endPos);
            } else {
              // Insert at current cursor position
              tr = state.tr.replaceSelectionWith(node);
              console.log('[useEditorImages] Inserting image at cursor');
            }
            dispatch(tr);
            console.log('[useEditorImages] Dropped image node inserted');
          }
        } catch (err) {
          console.error('[useEditorImages] Failed to save dropped image:', err);
          onError?.(`Couldn't save the dropped image "${file.name}".`);
        }
      }

      // Process non-image files as generic file attachments
      for (const file of otherFiles) {
        console.log('[useEditorImages] DOM drop handler: Non-image file detected:', file.name);
        try {
          // In Electron 32+, file.path is not available; use webUtils.getPathForFile instead
          const filePath = window.electronAPI.getPathForFile(file);
          if (!filePath) {
            console.warn('[useEditorImages] No file path available for dropped file:', file.name);
            continue;
          }

          const sdId = await window.electronAPI.sd.getActive();
          if (!sdId) {
            console.error('[useEditorImages] No active SD, cannot save dropped file');
            onError?.('No active storage directory selected. Could not save the file.');
            return;
          }

          if (!itemId) {
            console.error('[useEditorImages] No itemId, cannot save dropped file');
            onError?.(`Couldn't save "${file.name}": this note or task has not been saved yet.`);
            return;
          }

          const fileData = await window.electronAPI.attachment.addFile(
            itemType,
            itemId,
            sdId,
            filePath,
            file.type // may be empty string; IPC handler derives from extension if so
          );

          // Insert the file node
          let state, dispatch;
          try {
            ({ state, dispatch } = editor.view);
          } catch {
            console.error('[useEditorImages] Editor view not available');
            onError?.("Couldn't insert the file: the editor is not ready.");
            return;
          }
          const fileNode = state.schema.nodes['notecoveFile'];
          if (fileNode) {
            const node = fileNode.create({
              attachmentId: fileData.attachmentId,
              sdId,
              filename: fileData.filename,
              mimeType: fileData.mimeType,
              size: fileData.size,
            });

            let tr;
            if (insertAtEnd) {
              const endPos = state.doc.content.size;
              tr = state.tr.insert(endPos, node);
            } else {
              tr = state.tr.replaceSelectionWith(node);
            }
            dispatch(tr);
            console.log('[useEditorImages] Dropped file node inserted:', fileData.filename);
          }
        } catch (err) {
          console.error('[useEditorImages] Failed to save dropped file:', err);
          onError?.(`Couldn't save the dropped file "${file.name}".`);
        }
      }
    };

    // Wrap the async handler
    const wrappedDropHandler = (event: Event) => {
      void handleDocumentDrop(event as DragEvent);
    };

    // IMPORTANT: dragover must call preventDefault() for drop to fire
    // We handle this at document level and check if over the drop zone
    const handleDragOver = (event: DragEvent) => {
      // Check if the drag contains files that might be images
      const hasFiles = event.dataTransfer?.types.includes('Files');
      if (!hasFiles) return;

      // Check if over the drop zone (editor container)
      const target = event.target as HTMLElement;
      const isInDropZone = dropZone?.contains(target);

      if (isInDropZone) {
        event.preventDefault();
        // Set dropEffect to show the user they can drop here
        if (event.dataTransfer) {
          event.dataTransfer.dropEffect = 'copy';
        }
      }
    };

    // Listen at document level to catch drops that land on container elements
    document.addEventListener('drop', wrappedDropHandler);
    document.addEventListener('dragover', handleDragOver);

    return () => {
      document.removeEventListener('drop', wrappedDropHandler);
      document.removeEventListener('dragover', handleDragOver);
    };
  }, [editor, editorContainerRef, itemId, itemType, onError]);

  // Keyboard shortcut for inserting images via file picker (Cmd+Shift+M / Ctrl+Shift+M)
  // Note: "M" for Media - avoids conflict with Cmd+Shift+I which is Note Info
  useEffect(() => {
    if (!editor) return;

    const handleKeyDown = async (event: KeyboardEvent) => {
      // Check for Cmd+Shift+M (Mac) or Ctrl+Shift+M (Windows/Linux)

      const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
      const modifier = isMac ? event.metaKey : event.ctrlKey;

      if (modifier && event.shiftKey && event.key.toLowerCase() === 'm') {
        event.preventDefault();
        event.stopPropagation();

        try {
          // Get the active SD
          const sdId = await window.electronAPI.sd.getActive();
          if (!sdId) {
            console.error('[useEditorImages] No active SD, cannot pick images');
            onError?.('No active storage directory selected. Could not pick images.');
            return;
          }

          // Open file picker and save selected images
          // Use ordinal-based media API if itemId is available (Phase 12), otherwise legacy
          let imageIds: string[];
          if (itemId) {
            // New ordinal-based media storage, routed to note or task storage
            // to match where the editor's content actually lives.
            imageIds = await pickAndSaveMediaForItem(sdId, itemId, itemType);
            console.log('[useEditorImages] Picked images with mediaRefs:', imageIds);
          } else {
            // Legacy hash-based storage
            imageIds = await window.electronAPI.image.pickAndSave(sdId);
            console.log('[useEditorImages] Picked images with legacy IDs:', imageIds);
          }

          if (imageIds.length === 0) {
            // User canceled or no valid images selected
            return;
          }

          // Insert image nodes for each saved image
          // TipTap 3: editor.view throws if not mounted yet (shouldn't happen in keydown handler)
          let state, dispatch;
          try {
            ({ state, dispatch } = editor.view);
          } catch {
            console.error('[useEditorImages] Editor view not available');
            onError?.("Couldn't insert the picked images: the editor is not ready.");
            return;
          }
          const imageNode = state.schema.nodes['notecoveImage'];
          if (!imageNode) return;

          let { tr } = state;
          for (const imageId of imageIds) {
            const node = imageNode.create({ imageId, sdId });
            tr = tr.replaceSelectionWith(node);
          }
          dispatch(tr);

          console.log('[useEditorImages] Inserted', imageIds.length, 'images from file picker');
        } catch (err) {
          console.error('[useEditorImages] Failed to pick and insert images:', err);
          onError?.("Couldn't pick and insert images. Please try again.");
        }
      }
    };

    // Add listener to the editor DOM element
    // TipTap 3: editor.view throws if not mounted yet
    let editorDom: HTMLElement;
    try {
      editorDom = editor.view.dom;
    } catch {
      return; // Editor not mounted yet
    }
    const wrappedHandler = (event: Event) => {
      void handleKeyDown(event as KeyboardEvent);
    };
    editorDom.addEventListener('keydown', wrappedHandler);

    return () => {
      editorDom.removeEventListener('keydown', wrappedHandler);
    };
  }, [editor, itemId, itemType, onError]);
}
