/**
 * OcrQueue — Background PDF text-extraction queue
 *
 * Processes PDF attachments one at a time to extract text via the two-tier
 * extractor (pdfjs-dist text layer, then platform OCR fallback).
 *
 * After processing each attachment:
 *  1. Writes the extracted text to a `.ocr.txt` sidecar file alongside the PDF
 *  2. Updates `attachments.extracted_text` in the DB
 *  3. Aggregates all sidecar texts for the note and updates `notes.attachment_text`
 *     so the text is indexed in notes_fts for full-text search
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import type { Database } from '@notecove/shared';
import { extractPdfText } from './pdf-text-extractor';
import { readOcrSidecar, writeOcrSidecar, getOcrSidecarPath } from './ocr-sidecar';
import { getPlatformOcrFallback } from './ocr-backends';
import { extractDois } from './doi-detector';
import type { EventBus } from '../events/event-bus';
import type { AttachmentOcrCompletedPayload } from '../events/event-types';
import { generateBase32Id, Feature } from '@notecove/shared';
import type { DesktopEntitlementService } from '../entitlements/desktop-entitlement-service';

export interface OcrQueueItem {
  /** Attachment ID (also the PDF filename without extension) */
  attachmentId: string;
  /** Storage directory ID */
  sdId: string;
  /** ID of the note or task that owns this attachment */
  noteId: string;
  /** Item type (note or task) */
  itemType: 'note' | 'task';
  /** Full filesystem path to the attachments directory containing the PDF */
  attachmentsDir: string;
}

/**
 * Background serial queue for PDF text extraction.
 */
export class OcrQueue {
  private readonly queue: OcrQueueItem[] = [];
  private readonly inQueue = new Set<string>();
  private processing = false;
  private stopped = false;

  constructor(
    private readonly database: Database,
    private readonly eventBus?: EventBus,
    private readonly entitlementService?: DesktopEntitlementService
  ) {}

  /** Number of items currently waiting in the queue */
  size(): number {
    return this.queue.length;
  }

  /**
   * Add a PDF attachment to the extraction queue.
   * Deduplicates by attachmentId — a PDF already in the queue is not added again.
   */
  enqueue(item: OcrQueueItem): void {
    if (this.inQueue.has(item.attachmentId)) return;
    this.inQueue.add(item.attachmentId);
    this.queue.push(item);
    this.scheduleNext();
  }

  /** Stop the queue (no-op for already-idle queue; prevents future scheduling) */
  stop(): void {
    this.stopped = true;
  }

  /**
   * Process the next item in the queue.
   * Public for testing; normally called internally by scheduleNext().
   */
  async processNext(): Promise<void> {
    if (this.queue.length === 0) return;

    const item = this.queue.shift()!;
    this.inQueue.delete(item.attachmentId);

    try {
      await this.processItem(item);
    } catch (err) {
      console.error('[OcrQueue] Unexpected error processing attachment:', item.attachmentId, err);
    }
  }

  private scheduleNext(): void {
    if (this.processing || this.stopped || this.queue.length === 0) return;
    this.processing = true;
    // Use queueMicrotask if setImmediate is unavailable (test environments)
    const defer = typeof setImmediate !== 'undefined' ? setImmediate : queueMicrotask;
    // eslint-disable-next-line @typescript-eslint/no-misused-promises
    defer(async () => {
      try {
        await this.processNext();
      } finally {
        this.processing = false;
        // Keep draining until empty
        if (this.queue.length > 0 && !this.stopped) {
          this.scheduleNext();
        }
      }
    });
  }

  private async processItem(item: OcrQueueItem): Promise<void> {
    const { attachmentId, noteId, attachmentsDir } = item;

    console.log('[OcrQueue] Processing item:', { attachmentId, noteId, attachmentsDir });

    // Skip if sidecar already exists (idempotent)
    const existing = await readOcrSidecar(attachmentsDir, attachmentId);
    if (existing !== null) {
      console.log('[OcrQueue] Sidecar already exists, skipping:', attachmentId);
      return;
    }

    const pdfPath = path.join(attachmentsDir, `${attachmentId}.pdf`);

    let extractedText = '';
    try {
      const ocrFallback = getPlatformOcrFallback();
      const result = await extractPdfText(pdfPath, ocrFallback ? { ocrFallback } : {});
      extractedText = result.text;
      console.log('[OcrQueue] Extracted text from PDF:', {
        attachmentId,
        method: result.method,
        chars: extractedText.length,
      });
    } catch (err) {
      console.error('[OcrQueue] Failed to extract text from PDF:', attachmentId, err);
      // Write empty sidecar so we don't retry on next startup
      await writeOcrSidecar(attachmentsDir, attachmentId, '');
      await this.database.setExtractedText(attachmentId, '');
      await this.aggregateAndUpdateNote(noteId, attachmentsDir);
      this.emitOcrCompleted(item, false, String(err));
      return;
    }

    await writeOcrSidecar(attachmentsDir, attachmentId, extractedText);
    await this.database.setExtractedText(attachmentId, extractedText);
    await this.aggregateAndUpdateNote(noteId, attachmentsDir);

    // Extract DOIs only when the bibtex entitlement is active
    const doisEntitled = this.entitlementService?.isFeatureEntitled(Feature.BIBTEX) ?? false;
    const dois = doisEntitled && extractedText ? extractDois(extractedText) : [];
    console.log('[OcrQueue] DOI extraction:', {
      attachmentId,
      doisEntitled,
      textLength: extractedText.length,
      doisFound: dois,
    });
    await this.database.setAttachmentDois(attachmentId, dois.length > 0 ? dois : null);
    this.emitOcrCompleted(item, true, undefined, dois.length > 0 ? dois : undefined);
  }

  private emitOcrCompleted(
    item: OcrQueueItem,
    success: boolean,
    error?: string,
    dois?: string[]
  ): void {
    if (!this.eventBus) return;
    const payload: AttachmentOcrCompletedPayload = {
      noteId: item.noteId,
      sdId: item.sdId,
      attachmentId: item.attachmentId,
      success,
      ...(error !== undefined && { error }),
      ...(dois !== undefined && { dois }),
    };
    this.eventBus.emit({
      id: generateBase32Id(),
      type: 'attachment.ocr_completed',
      timestamp: new Date().toISOString(),
      source: 'local',
      item: { type: 'note', id: item.noteId },
      payload: payload as unknown as Record<string, unknown>,
    });
  }

  /**
   * Read all sidecar files from the attachments directory, concatenate their
   * contents, and update the note's attachment_text for FTS indexing.
   */
  private async aggregateAndUpdateNote(noteId: string, attachmentsDir: string): Promise<void> {
    let entries: string[] = [];
    try {
      entries = await fs.readdir(attachmentsDir);
    } catch {
      // Directory may not exist yet
      console.warn(
        '[OcrQueue] aggregateAndUpdateNote: attachmentsDir not readable:',
        attachmentsDir
      );
      return;
    }

    const sidecarFiles = entries.filter((f) => f.endsWith('.ocr.txt'));
    const texts: string[] = [];

    for (const sidecarFile of sidecarFiles) {
      const attachmentId = path.basename(sidecarFile, '.ocr.txt');
      const text = await readOcrSidecar(attachmentsDir, attachmentId);
      if (text) texts.push(text);
    }

    const aggregated = texts.join('\n\n');
    console.log('[OcrQueue] aggregateAndUpdateNote:', {
      noteId,
      sidecarCount: sidecarFiles.length,
      totalChars: aggregated.length,
    });
    await this.database.updateAttachmentText(noteId, aggregated);
  }

  /**
   * Scan a storage directory for PDF attachments without sidecars and enqueue them.
   *
   * This is a best-effort one-time backfill. Errors scanning individual note
   * directories are logged but do not stop the overall scan.
   */
  async backfillFromSd(sdPath: string, sdId: string): Promise<number> {
    let count = 0;
    const notesRoot = path.join(sdPath, 'notes');

    let shardDirs: string[] = [];
    try {
      shardDirs = await fs.readdir(notesRoot);
    } catch {
      return 0; // SD has no notes directory
    }

    for (const shard1 of shardDirs) {
      const shard1Path = path.join(notesRoot, shard1);
      let shard2Dirs: string[] = [];
      try {
        shard2Dirs = await fs.readdir(shard1Path);
      } catch {
        continue;
      }

      for (const shard2 of shard2Dirs) {
        const shard2Path = path.join(shard1Path, shard2);
        let noteDirs: string[] = [];
        try {
          noteDirs = await fs.readdir(shard2Path);
        } catch {
          continue;
        }

        for (const noteId of noteDirs) {
          const attachmentsDir = path.join(shard2Path, noteId, 'attachments');
          let attachmentFiles: string[] = [];
          try {
            attachmentFiles = await fs.readdir(attachmentsDir);
          } catch {
            continue;
          }

          const pdfFiles = attachmentFiles.filter((f) => f.endsWith('.pdf'));
          for (const pdfFile of pdfFiles) {
            const attachmentId = path.basename(pdfFile, '.pdf');
            const sidecarPath = getOcrSidecarPath(attachmentsDir, attachmentId);
            try {
              await fs.access(sidecarPath);
              // Sidecar exists — skip
            } catch {
              // No sidecar — enqueue
              this.enqueue({ attachmentId, sdId, noteId, itemType: 'note', attachmentsDir });
              count++;
            }
          }
        }
      }
    }

    return count;
  }
}
