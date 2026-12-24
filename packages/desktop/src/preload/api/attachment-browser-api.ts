/**
 * Attachment Browser API (read-only browse/search across all storage directories)
 */

import { ipcRenderer } from 'electron';
import type { AttachmentBrowseQuery, AttachmentBrowseResult } from '@notecove/shared';

export const attachmentBrowserApi = {
  /**
   * Browse/search non-deleted attachments across all SDs.
   * Results are paged: pass limit/offset, and use `total` to know when to stop.
   */
  search: (query?: AttachmentBrowseQuery): Promise<AttachmentBrowseResult> =>
    ipcRenderer.invoke('attachmentBrowser:search', query) as Promise<AttachmentBrowseResult>,

  /**
   * Open the note/task that owns an attachment in a new window (raised to the front).
   */
  openOwner: (itemId: string): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('attachmentBrowser:openOwner', itemId) as Promise<{
      success: boolean;
      error?: string;
    }>,

  /**
   * Export a media-stored image via a save dialog. Resolves to the saved path, or null if
   * cancelled. Rejects for images without a media file (e.g. legacy `images` rows).
   */
  exportImage: (attachmentId: string): Promise<string | null> =>
    ipcRenderer.invoke('attachmentBrowser:exportImage', attachmentId) as Promise<string | null>,

  /**
   * Downscaled, cached thumbnail (data URL) for a media-stored image. Resolves to null when
   * the image can't be decoded; rejects for images without a media file (legacy rows).
   */
  getImageThumbnail: (attachmentId: string): Promise<string | null> =>
    ipcRenderer.invoke('attachmentBrowser:getImageThumbnail', attachmentId) as Promise<
      string | null
    >,
};
