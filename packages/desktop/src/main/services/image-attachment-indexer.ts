/**
 * Image Attachment Indexer
 *
 * Images are written by MediaStorage (picker, drag-drop, paste, URL, sync) without an
 * `attachments` row, unlike PDFs, videos and files. The Attachments Browser reads that
 * table, so this registers any image found in the media directories of live notes and
 * tasks. It is idempotent: existing rows (including soft-deleted ones) are left alone.
 */

import { MediaStorage, SyncDirectoryStructure, type MediaItemType } from '@notecove/shared';
import { getSdFileSystem, isSdPathLocked } from '../storage/sd-file-system';
import type { SqliteDatabase } from '../database/database';

/**
 * PDF storage leaves derived files in the media folder: `<pdfId>_thumb.jpg` and the
 * `<name>_page_<n>.png` that pdf-to-png-converter writes when given an output folder.
 * They are not user attachments.
 */
const DERIVED_MEDIA_ID = /(_thumb|_page_\d+)$/;

interface OwnerRow {
  id: string;
  sd_id: string;
  is_task: number;
}

/**
 * Register unregistered images for every live note/task in every storage directory.
 * @returns the number of newly registered images
 */
export async function indexImageAttachments(db: SqliteDatabase): Promise<number> {
  const adapter = db.getAdapter();
  let registered = 0;

  for (const sd of await db.getAllStorageDirs()) {
    if (isSdPathLocked(sd.path)) continue;
    try {
      const fsAdapter = getSdFileSystem();
      const media = new MediaStorage(
        fsAdapter,
        new SyncDirectoryStructure(fsAdapter, { id: sd.id, path: sd.path, label: sd.name })
      );

      const owners = await adapter.all<OwnerRow>(
        `SELECT n.id AS id, n.sd_id AS sd_id, (t.note_id IS NOT NULL) AS is_task
         FROM notes n LEFT JOIN tasks t ON t.note_id = n.id
         WHERE n.sd_id = ? AND n.deleted = 0`,
        [sd.id]
      );

      for (const owner of owners) {
        const itemType: MediaItemType = owner.is_task ? 'task' : 'note';
        registered += await indexItem(db, media, sd.id, itemType, owner.id);
      }
    } catch (err) {
      // One unreadable SD (unmounted, permissions) must not block the others
      console.error(`[ImageIndexer] Failed to index images for SD ${sd.id}:`, err);
    }
  }

  return registered;
}

async function indexItem(
  db: SqliteDatabase,
  media: MediaStorage,
  sdId: string,
  itemType: MediaItemType,
  itemId: string
): Promise<number> {
  let count = 0;
  for (const info of await media.listMedia(itemType, itemId)) {
    if (!info.mimeType.startsWith('image/')) continue;
    if (DERIVED_MEDIA_ID.test(info.attachmentId)) continue;
    if (await db.getAttachment(info.attachmentId)) continue;

    await db.upsertAttachment({
      id: info.attachmentId,
      sdId,
      itemId,
      filename: info.metadata?.filename ?? info.filename,
      mimeType: info.mimeType,
      type: 'image',
      size: info.size,
      created: info.metadata?.created ?? Date.now(),
      deletedAt: null,
      width: null,
      height: null,
      pageCount: null,
      pdfTitle: null,
      pdfAuthor: null,
      duration: null,
      codec: null,
    });
    count++;
  }
  return count;
}
