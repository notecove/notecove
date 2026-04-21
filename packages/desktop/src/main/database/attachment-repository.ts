/**
 * Attachment Repository
 * Handles attachment cache operations for images, PDFs, and videos
 */

import type { DatabaseAdapter, AttachmentCache } from '@notecove/shared';

export class AttachmentRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

  async upsertAttachment(attachment: AttachmentCache): Promise<void> {
    await this.adapter.exec(
      `INSERT INTO attachments (
        id, sd_id, item_id, filename, mime_type, type, size, created, deleted_at,
        width, height,
        page_count, pdf_title, pdf_author,
        duration, codec
      )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         sd_id = excluded.sd_id,
         item_id = excluded.item_id,
         filename = excluded.filename,
         mime_type = excluded.mime_type,
         type = excluded.type,
         size = excluded.size,
         created = excluded.created,
         deleted_at = excluded.deleted_at,
         width = excluded.width,
         height = excluded.height,
         page_count = excluded.page_count,
         pdf_title = excluded.pdf_title,
         pdf_author = excluded.pdf_author,
         duration = excluded.duration,
         codec = excluded.codec`,
      [
        attachment.id,
        attachment.sdId,
        attachment.itemId ?? null,
        attachment.filename,
        attachment.mimeType,
        attachment.type,
        attachment.size,
        attachment.created,
        attachment.deletedAt,
        attachment.width,
        attachment.height,
        attachment.pageCount,
        attachment.pdfTitle,
        attachment.pdfAuthor,
        attachment.duration,
        attachment.codec,
      ]
    );
  }

  async getAttachment(attachmentId: string): Promise<AttachmentCache | null> {
    const row = await this.adapter.get<{
      id: string;
      sd_id: string;
      item_id: string | null;
      filename: string;
      mime_type: string;
      type: string;
      size: number;
      created: number;
      deleted_at: number | null;
      width: number | null;
      height: number | null;
      page_count: number | null;
      pdf_title: string | null;
      pdf_author: string | null;
      duration: number | null;
      codec: string | null;
      dois: string | null;
    }>('SELECT * FROM attachments WHERE id = ?', [attachmentId]);

    if (!row) return null;

    return {
      id: row.id,
      sdId: row.sd_id,
      itemId: row.item_id,
      filename: row.filename,
      mimeType: row.mime_type,
      type: row.type as 'image' | 'pdf' | 'video',
      size: row.size,
      created: row.created,
      deletedAt: row.deleted_at,
      width: row.width,
      height: row.height,
      pageCount: row.page_count,
      pdfTitle: row.pdf_title,
      pdfAuthor: row.pdf_author,
      duration: row.duration,
      codec: row.codec,
      dois: row.dois != null ? (JSON.parse(row.dois) as string[]) : null,
    };
  }

  async getAttachmentsBySd(sdId: string): Promise<AttachmentCache[]> {
    const rows = await this.adapter.all<{
      id: string;
      sd_id: string;
      item_id: string | null;
      filename: string;
      mime_type: string;
      type: string;
      size: number;
      created: number;
      deleted_at: number | null;
      width: number | null;
      height: number | null;
      page_count: number | null;
      pdf_title: string | null;
      pdf_author: string | null;
      duration: number | null;
      codec: string | null;
    }>('SELECT * FROM attachments WHERE sd_id = ? ORDER BY created DESC', [sdId]);

    return rows.map((row) => ({
      id: row.id,
      sdId: row.sd_id,
      itemId: row.item_id,
      filename: row.filename,
      mimeType: row.mime_type,
      type: row.type as 'image' | 'pdf' | 'video',
      size: row.size,
      created: row.created,
      deletedAt: row.deleted_at,
      width: row.width,
      height: row.height,
      pageCount: row.page_count,
      pdfTitle: row.pdf_title,
      pdfAuthor: row.pdf_author,
      duration: row.duration,
      codec: row.codec,
    }));
  }

  async getActiveAttachmentsBySd(sdId: string): Promise<AttachmentCache[]> {
    const rows = await this.adapter.all<{
      id: string;
      sd_id: string;
      item_id: string | null;
      filename: string;
      mime_type: string;
      type: string;
      size: number;
      created: number;
      deleted_at: number | null;
      width: number | null;
      height: number | null;
      page_count: number | null;
      pdf_title: string | null;
      pdf_author: string | null;
      duration: number | null;
      codec: string | null;
    }>('SELECT * FROM attachments WHERE sd_id = ? AND deleted_at IS NULL ORDER BY created DESC', [
      sdId,
    ]);

    return rows.map((row) => ({
      id: row.id,
      sdId: row.sd_id,
      itemId: row.item_id,
      filename: row.filename,
      mimeType: row.mime_type,
      type: row.type as 'image' | 'pdf' | 'video',
      size: row.size,
      created: row.created,
      deletedAt: row.deleted_at,
      width: row.width,
      height: row.height,
      pageCount: row.page_count,
      pdfTitle: row.pdf_title,
      pdfAuthor: row.pdf_author,
      duration: row.duration,
      codec: row.codec,
    }));
  }

  async getDeletedAttachments(sdId?: string, olderThanDays?: number): Promise<AttachmentCache[]> {
    let query = 'SELECT * FROM attachments WHERE deleted_at IS NOT NULL';
    const params: (string | number)[] = [];

    if (sdId) {
      query += ' AND sd_id = ?';
      params.push(sdId);
    }

    if (olderThanDays !== undefined) {
      const threshold = Date.now() - olderThanDays * 24 * 60 * 60 * 1000;
      query += ' AND deleted_at < ?';
      params.push(threshold);
    }

    query += ' ORDER BY deleted_at ASC';

    const rows = await this.adapter.all<{
      id: string;
      sd_id: string;
      item_id: string | null;
      filename: string;
      mime_type: string;
      type: string;
      size: number;
      created: number;
      deleted_at: number | null;
      width: number | null;
      height: number | null;
      page_count: number | null;
      pdf_title: string | null;
      pdf_author: string | null;
      duration: number | null;
      codec: string | null;
    }>(query, params);

    return rows.map((row) => ({
      id: row.id,
      sdId: row.sd_id,
      itemId: row.item_id,
      filename: row.filename,
      mimeType: row.mime_type,
      type: row.type as 'image' | 'pdf' | 'video',
      size: row.size,
      created: row.created,
      deletedAt: row.deleted_at,
      width: row.width,
      height: row.height,
      pageCount: row.page_count,
      pdfTitle: row.pdf_title,
      pdfAuthor: row.pdf_author,
      duration: row.duration,
      codec: row.codec,
    }));
  }

  async getAttachmentsByItemId(itemId: string, sdId: string): Promise<AttachmentCache[]> {
    const rows = await this.adapter.all<{
      id: string;
      sd_id: string;
      item_id: string | null;
      filename: string;
      mime_type: string;
      type: string;
      size: number;
      created: number;
      deleted_at: number | null;
      width: number | null;
      height: number | null;
      page_count: number | null;
      pdf_title: string | null;
      pdf_author: string | null;
      duration: number | null;
      codec: string | null;
      dois: string | null;
    }>(
      'SELECT * FROM attachments WHERE item_id = ? AND sd_id = ? AND deleted_at IS NULL ORDER BY created ASC',
      [itemId, sdId]
    );

    return rows.map((row) => ({
      id: row.id,
      sdId: row.sd_id,
      itemId: row.item_id,
      filename: row.filename,
      mimeType: row.mime_type,
      type: row.type as 'image' | 'pdf' | 'video' | 'file',
      size: row.size,
      created: row.created,
      deletedAt: row.deleted_at,
      width: row.width,
      height: row.height,
      pageCount: row.page_count,
      pdfTitle: row.pdf_title,
      pdfAuthor: row.pdf_author,
      duration: row.duration,
      codec: row.codec,
      dois: row.dois != null ? (JSON.parse(row.dois) as string[]) : null,
    }));
  }

  async markAttachmentDeleted(attachmentId: string): Promise<void> {
    await this.adapter.exec('UPDATE attachments SET deleted_at = ? WHERE id = ?', [
      Date.now(),
      attachmentId,
    ]);
  }

  async unmarkAttachmentDeleted(attachmentId: string): Promise<void> {
    await this.adapter.exec('UPDATE attachments SET deleted_at = NULL WHERE id = ?', [
      attachmentId,
    ]);
  }

  async deleteAttachment(attachmentId: string): Promise<void> {
    await this.adapter.exec('DELETE FROM attachments WHERE id = ?', [attachmentId]);
  }

  async deleteMarkedAttachments(olderThanDays: number): Promise<string[]> {
    const threshold = Date.now() - olderThanDays * 24 * 60 * 60 * 1000;

    // Get IDs of attachments to delete
    const rows = await this.adapter.all<{ id: string }>(
      'SELECT id FROM attachments WHERE deleted_at IS NOT NULL AND deleted_at < ?',
      [threshold]
    );

    const ids = rows.map((row) => row.id);

    if (ids.length > 0) {
      // Delete them
      await this.adapter.exec(
        `DELETE FROM attachments WHERE id IN (${ids.map(() => '?').join(',')})`,
        ids
      );
    }

    return ids;
  }

  /**
   * Store the OCR/text-layer extracted text for an attachment.
   * Used by the OCR queue after processing a PDF.
   */
  async setExtractedText(attachmentId: string, text: string): Promise<void> {
    await this.adapter.exec('UPDATE attachments SET extracted_text = ? WHERE id = ?', [
      text,
      attachmentId,
    ]);
  }

  async setAttachmentDois(attachmentId: string, dois: string[] | null): Promise<void> {
    const value = dois !== null ? JSON.stringify(dois) : null;
    await this.adapter.exec('UPDATE attachments SET dois = ? WHERE id = ?', [value, attachmentId]);
  }

  async attachmentExists(attachmentId: string): Promise<boolean> {
    const row = await this.adapter.get<{ count: number }>(
      'SELECT COUNT(*) as count FROM attachments WHERE id = ?',
      [attachmentId]
    );
    return (row?.count ?? 0) > 0;
  }

  async getAttachmentStorageSize(sdId: string): Promise<number> {
    const row = await this.adapter.get<{ total: number | null }>(
      'SELECT SUM(size) as total FROM attachments WHERE sd_id = ? AND deleted_at IS NULL',
      [sdId]
    );
    return row?.total ?? 0;
  }

  async getAttachmentCount(sdId: string): Promise<number> {
    const row = await this.adapter.get<{ count: number }>(
      'SELECT COUNT(*) as count FROM attachments WHERE sd_id = ? AND deleted_at IS NULL',
      [sdId]
    );
    return row?.count ?? 0;
  }

  /**
   * Mark all attachments for deletion by their IDs
   * Used when parent note/task is deleted
   * @param attachmentIds Array of attachment IDs to mark as deleted
   * @returns Number of attachments marked for deletion
   */
  async markAttachmentsDeleted(attachmentIds: string[]): Promise<number> {
    if (attachmentIds.length === 0) {
      return 0;
    }

    const placeholders = attachmentIds.map(() => '?').join(',');
    const timestamp = Date.now();

    const result = await this.adapter.run(
      `UPDATE attachments SET deleted_at = ? WHERE id IN (${placeholders}) AND deleted_at IS NULL`,
      [timestamp, ...attachmentIds]
    );

    return result.changes;
  }

  /**
   * Unmark attachments for deletion (restore)
   * Used when parent note/task is restored from trash
   * @param attachmentIds Array of attachment IDs to unmark
   * @returns Number of attachments unmarked
   */
  async unmarkAttachmentsDeleted(attachmentIds: string[]): Promise<number> {
    if (attachmentIds.length === 0) {
      return 0;
    }

    const placeholders = attachmentIds.map(() => '?').join(',');

    const result = await this.adapter.run(
      `UPDATE attachments SET deleted_at = NULL WHERE id IN (${placeholders}) AND deleted_at IS NOT NULL`,
      attachmentIds
    );

    return result.changes;
  }
}
