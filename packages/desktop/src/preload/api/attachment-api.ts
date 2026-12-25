/**
 * Attachment API (PDF, Video)
 */

import { ipcRenderer } from 'electron';

export const attachmentApi = {
  /**
   * Get PDF file path for rendering
   * @param itemType 'note' or 'task'
   * @param itemId Note ID or task ID
   * @param sdId Storage directory ID
   * @param attachmentId Attachment ID
   * @returns File path or null if not found
   */
  getPdfPath: (
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string,
    attachmentId: string
  ): Promise<string | null> =>
    ipcRenderer.invoke('attachment:getPdfPath', itemType, itemId, sdId, attachmentId) as Promise<
      string | null
    >,

  /**
   * Get PDF data as buffer for viewing
   * @param itemType 'note' or 'task'
   * @param itemId Note ID or task ID
   * @param sdId Storage directory ID
   * @param attachmentId Attachment ID
   * @returns PDF data or null if not found
   */
  getPdfData: (
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string,
    attachmentId: string
  ): Promise<Uint8Array | null> =>
    ipcRenderer.invoke(
      'attachment:getPdfData',
      itemType,
      itemId,
      sdId,
      attachmentId
    ) as Promise<Uint8Array | null>,

  /**
   * Get PDF thumbnail path
   * @param itemType 'note' or 'task'
   * @param itemId Note ID or task ID
   * @param sdId Storage directory ID
   * @param attachmentId Attachment ID
   * @returns Thumbnail path or null if not found
   */
  getThumbnailPath: (
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string,
    attachmentId: string
  ): Promise<string | null> =>
    ipcRenderer.invoke(
      'attachment:getThumbnailPath',
      itemType,
      itemId,
      sdId,
      attachmentId
    ) as Promise<string | null>,

  /**
   * Get PDF thumbnail as data URL
   * @param itemType 'note' or 'task'
   * @param itemId Note ID or task ID
   * @param sdId Storage directory ID
   * @param attachmentId Attachment ID
   * @returns Data URL or null if not found
   */
  getThumbnailDataUrl: (
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string,
    attachmentId: string
  ): Promise<string | null> =>
    ipcRenderer.invoke(
      'attachment:getThumbnailDataUrl',
      itemType,
      itemId,
      sdId,
      attachmentId
    ) as Promise<string | null>,

  /**
   * Add a PDF attachment from file path
   * @param itemType 'note' or 'task'
   * @param itemId Note ID or task ID
   * @param sdId Storage directory ID
   * @param sourcePath Source file path
   * @returns Attachment metadata
   */
  addPdf: (
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string,
    sourcePath: string
  ): Promise<{
    attachmentId: string;
    filename: string;
    metadataFilename: string;
    pageCount: number | null;
    pdfTitle: string | null;
    pdfAuthor: string | null;
  }> =>
    ipcRenderer.invoke('attachment:addPdf', itemType, itemId, sdId, sourcePath) as Promise<{
      attachmentId: string;
      filename: string;
      metadataFilename: string;
      pageCount: number | null;
      pdfTitle: string | null;
      pdfAuthor: string | null;
    }>,

  /**
   * Pick and add PDF via file picker
   * @param itemType 'note' or 'task'
   * @param itemId Note ID or task ID
   * @param sdId Storage directory ID
   * @returns Attachment metadata or null if user canceled
   */
  pickAndAddPdf: (
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string
  ): Promise<{
    attachmentId: string;
    filename: string;
    metadataFilename: string;
    pageCount: number | null;
    pdfTitle: string | null;
    pdfAuthor: string | null;
  } | null> =>
    ipcRenderer.invoke('attachment:pickAndAddPdf', itemType, itemId, sdId) as Promise<{
      attachmentId: string;
      filename: string;
      metadataFilename: string;
      pageCount: number | null;
      pdfTitle: string | null;
      pdfAuthor: string | null;
    } | null>,

  /**
   * Export PDF to user-selected location
   * @param itemType 'note' or 'task'
   * @param itemId Note ID or task ID
   * @param sdId Storage directory ID
   * @param attachmentId Attachment ID
   * @returns true if export succeeded
   */
  exportPdf: (
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string,
    attachmentId: string
  ): Promise<boolean> =>
    ipcRenderer.invoke(
      'attachment:exportPdf',
      itemType,
      itemId,
      sdId,
      attachmentId
    ) as Promise<boolean>,

  /**
   * Delete a PDF attachment
   * @param attachmentId Attachment ID
   */
  deletePdf: (attachmentId: string): Promise<void> =>
    ipcRenderer.invoke('attachment:deletePdf', attachmentId) as Promise<void>,

  // Video attachment methods

  /**
   * Get video file path for playback
   * @param itemType 'note' or 'task'
   * @param itemId Note ID or task ID
   * @param sdId Storage directory ID
   * @param attachmentId Attachment ID
   * @returns File path or null if not found
   */
  getVideoPath: (
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string,
    attachmentId: string
  ): Promise<string | null> =>
    ipcRenderer.invoke('attachment:getVideoPath', itemType, itemId, sdId, attachmentId) as Promise<
      string | null
    >,

  /**
   * Get video thumbnail as data URL
   * @param itemType 'note' or 'task'
   * @param itemId Note ID or task ID
   * @param sdId Storage directory ID
   * @param attachmentId Attachment ID
   * @returns Data URL or null if not found
   */
  getVideoThumbnailDataUrl: (
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string,
    attachmentId: string
  ): Promise<string | null> =>
    ipcRenderer.invoke(
      'attachment:getVideoThumbnailDataUrl',
      itemType,
      itemId,
      sdId,
      attachmentId
    ) as Promise<string | null>,

  /**
   * Add a video attachment from file path
   * @param itemType 'note' or 'task'
   * @param itemId Note ID or task ID
   * @param sdId Storage directory ID
   * @param sourcePath Source file path
   * @returns Attachment metadata
   */
  addVideo: (
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string,
    sourcePath: string
  ): Promise<{
    attachmentId: string;
    filename: string;
    metadataFilename: string;
    width: number | null;
    height: number | null;
    duration: number | null;
    codec: string | null;
  }> =>
    ipcRenderer.invoke('attachment:addVideo', itemType, itemId, sdId, sourcePath) as Promise<{
      attachmentId: string;
      filename: string;
      metadataFilename: string;
      width: number | null;
      height: number | null;
      duration: number | null;
      codec: string | null;
    }>,

  /**
   * Pick and add video via file picker
   * @param itemType 'note' or 'task'
   * @param itemId Note ID or task ID
   * @param sdId Storage directory ID
   * @returns Attachment metadata or null if user canceled
   */
  pickAndAddVideo: (
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string
  ): Promise<{
    attachmentId: string;
    filename: string;
    metadataFilename: string;
    width: number | null;
    height: number | null;
    duration: number | null;
    codec: string | null;
  } | null> =>
    ipcRenderer.invoke('attachment:pickAndAddVideo', itemType, itemId, sdId) as Promise<{
      attachmentId: string;
      filename: string;
      metadataFilename: string;
      width: number | null;
      height: number | null;
      duration: number | null;
      codec: string | null;
    } | null>,

  /**
   * Export video to user-selected location
   * @param itemType 'note' or 'task'
   * @param itemId Note ID or task ID
   * @param sdId Storage directory ID
   * @param attachmentId Attachment ID
   * @returns true if export succeeded
   */
  exportVideo: (
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string,
    attachmentId: string
  ): Promise<boolean> =>
    ipcRenderer.invoke(
      'attachment:exportVideo',
      itemType,
      itemId,
      sdId,
      attachmentId
    ) as Promise<boolean>,

  /**
   * Delete a video attachment
   * @param attachmentId Attachment ID
   */
  deleteVideo: (attachmentId: string): Promise<void> =>
    ipcRenderer.invoke('attachment:deleteVideo', attachmentId) as Promise<void>,

  /**
   * Get attachment by ID (for E2E tests)
   * @param attachmentId Attachment ID
   * @returns Attachment info or null if not found
   */
  getAttachment: (
    attachmentId: string
  ): Promise<{ id: string; deleted_at: number | null } | null> =>
    ipcRenderer.invoke('attachment:getAttachment', attachmentId) as Promise<{
      id: string;
      deleted_at: number | null;
    } | null>,

  // File attachment methods

  /**
   * Add a generic file attachment from file path
   */
  addFile: (
    itemType: 'note' | 'task' | 'channel',
    itemId: string,
    sdId: string,
    sourcePath: string,
    mimeType: string
  ): Promise<{
    attachmentId: string;
    filename: string;
    metadataFilename: string;
    mimeType: string;
    size: number;
  }> =>
    ipcRenderer.invoke(
      'attachment:addFile',
      itemType,
      itemId,
      sdId,
      sourcePath,
      mimeType
    ) as Promise<{
      attachmentId: string;
      filename: string;
      metadataFilename: string;
      mimeType: string;
      size: number;
    }>,

  /**
   * Pick and add file via file picker
   */
  pickAndAddFile: (
    itemType: 'note' | 'task' | 'channel',
    itemId: string,
    sdId: string
  ): Promise<{
    attachmentId: string;
    filename: string;
    metadataFilename: string;
    mimeType: string;
    size: number;
  } | null> =>
    ipcRenderer.invoke('attachment:pickAndAddFile', itemType, itemId, sdId) as Promise<{
      attachmentId: string;
      filename: string;
      metadataFilename: string;
      mimeType: string;
      size: number;
    } | null>,

  /**
   * Get file path for a generic file attachment
   */
  getFilePath: (
    itemType: 'note' | 'task' | 'channel',
    itemId: string,
    sdId: string,
    attachmentId: string
  ): Promise<string | null> =>
    ipcRenderer.invoke('attachment:getFilePath', itemType, itemId, sdId, attachmentId) as Promise<
      string | null
    >,

  /**
   * Export file to user-selected location
   */
  exportFile: (
    itemType: 'note' | 'task' | 'channel',
    itemId: string,
    sdId: string,
    attachmentId: string
  ): Promise<boolean> =>
    ipcRenderer.invoke(
      'attachment:exportFile',
      itemType,
      itemId,
      sdId,
      attachmentId
    ) as Promise<boolean>,

  /**
   * Delete a file attachment
   */
  deleteFile: (attachmentId: string): Promise<void> =>
    ipcRenderer.invoke('attachment:deleteFile', attachmentId) as Promise<void>,

  /**
   * Get all pending DOIs for a note's PDF attachments.
   * Returns attachments that have non-null DOIs stored in the database.
   */
  getPendingDois: (
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string
  ): Promise<{ attachmentId: string; dois: string[] }[]> =>
    ipcRenderer.invoke('attachment:getPendingDois', itemType, itemId, sdId) as Promise<
      { attachmentId: string; dois: string[] }[]
    >,

  /**
   * Clear (mark as consumed) the DOIs for a specific attachment.
   */
  clearDois: (attachmentId: string): Promise<void> =>
    ipcRenderer.invoke('attachment:clearDois', attachmentId) as Promise<void>,

  /**
   * Force re-run OCR on a PDF attachment (deletes sidecar and re-queues).
   */
  forceReOcr: (
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string,
    attachmentId: string
  ): Promise<void> =>
    ipcRenderer.invoke(
      'attachment:forceReOcr',
      itemType,
      itemId,
      sdId,
      attachmentId
    ) as Promise<void>,

  /**
   * List all non-deleted attachments for a note or task.
   * Returns attachments sorted by creation date ascending.
   */
  listAttachments: (
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string
  ): Promise<
    Array<{
      id: string;
      sdId: string;
      itemId: string | null;
      filename: string;
      mimeType: string;
      type: string;
      size: number;
      created: number;
      deletedAt: number | null;
      width: number | null;
      height: number | null;
      pageCount: number | null;
      pdfTitle: string | null;
      pdfAuthor: string | null;
      duration: number | null;
      codec: string | null;
    }>
  > =>
    ipcRenderer.invoke('attachment:listForItem', itemType, itemId, sdId) as Promise<
      Array<{
        id: string;
        sdId: string;
        itemId: string | null;
        filename: string;
        mimeType: string;
        type: string;
        size: number;
        created: number;
        deletedAt: number | null;
        width: number | null;
        height: number | null;
        pageCount: number | null;
        pdfTitle: string | null;
        pdfAuthor: string | null;
        duration: number | null;
        codec: string | null;
      }>
    >,

  /**
   * Subscribe to OCR DOI detection events.
   * Called when the main process finishes OCR and finds DOIs in the extracted text.
   * Returns an unsubscribe function.
   */
  onOcrDoisDetected: (
    callback: (data: { noteId: string; attachmentId: string; dois: string[] }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { noteId: string; attachmentId: string; dois: string[] }
    ) => {
      callback(data);
    };
    ipcRenderer.on('attachment:ocr-dois-detected', listener);
    return () => {
      ipcRenderer.removeListener('attachment:ocr-dois-detected', listener);
    };
  },
};
