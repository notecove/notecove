/**
 * Video Storage Service
 *
 * Handles video attachment storage for notes and tasks.
 * Extracts video metadata (width, height, duration, codec) and stores files in co-located attachments directory.
 *
 * Storage structure:
 * - Notes: {SD}/notes/{first}/{second}/{noteId}/attachments/{attachmentId}.{ext}
 * - Tasks: {SD}/tasks/{first}/{second}/{taskId}/attachments/{attachmentId}.{ext}
 * - Metadata: {attachmentId}.meta.json
 *
 * @see plans/task-attachments/PLAN.md Phase 3.1
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */

import * as fs from 'fs/promises';
import * as path from 'path';
import * as MP4Box from 'mp4box';
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile } from '@ffmpeg/util';
import type { Database } from '@notecove/shared';
import {
  MediaStorage,
  SyncDirectoryStructure,
  type MediaItemType,
  type ActivityLogger,
  type MediaMetadata,
} from '@notecove/shared';
import { NodeFileSystemAdapter } from '../storage/node-fs-adapter';
import { generateBase32Id } from '@notecove/shared';

/**
 * Result of storing a video attachment
 */
export interface StoreVideoResult {
  attachmentId: string;
  filename: string;
  metadataFilename: string;
  width: number | null;
  height: number | null;
  duration: number | null;
  codec: string | null;
}

/**
 * Options for storing a video
 */
export interface StoreVideoOptions {
  /** Item type ('note' or 'task') */
  itemType: MediaItemType;
  /** Note or task ID */
  itemId: string;
  /** Storage directory ID */
  sdId: string;
  /** Path to video file on disk */
  filePath: string;
  /** Optional specific attachment ID (generates base32 if not provided) */
  attachmentId?: string;
}

/**
 * Video metadata extracted from file
 */
interface VideoMetadata {
  width: number | null;
  height: number | null;
  duration: number | null;
  codec: string | null;
}

/**
 * Video Storage Service
 * Handles video file storage and metadata extraction
 */
export class VideoStorageService {
  private ffmpeg: FFmpeg | null = null;
  private ffmpegLoading: Promise<void> | null = null;

  constructor(
    private readonly database: Database,
    private readonly getActivityLogger?: (sdId: string) => ActivityLogger | undefined
  ) {}

  /**
   * Load FFmpeg WASM (lazy loaded on first use)
   */
  private async loadFFmpeg(): Promise<FFmpeg> {
    if (this.ffmpeg) {
      return this.ffmpeg;
    }

    // If already loading, wait for it
    if (this.ffmpegLoading) {
      await this.ffmpegLoading;
      return this.ffmpeg!;
    }

    // Start loading
    this.ffmpegLoading = (async () => {
      console.log('[Video Storage] Loading FFmpeg WASM...');
      this.ffmpeg = new FFmpeg();
      await this.ffmpeg.load();
      console.log('[Video Storage] FFmpeg WASM loaded');
    })();

    await this.ffmpegLoading;
    return this.ffmpeg!;
  }

  /**
   * Generate thumbnail for a video file
   * Extracts a frame from the middle of the video using FFmpeg WASM
   * @param videoPath Path to video file
   * @param outputPath Path where thumbnail should be saved
   * @returns True if successful, false otherwise
   */
  async generateThumbnail(videoPath: string, outputPath: string): Promise<boolean> {
    try {
      const ffmpeg = await this.loadFFmpeg();

      // Read video file
      const inputData = await fetchFile(videoPath);
      await ffmpeg.writeFile('input.mp4', inputData);

      // Extract frame from middle of video (-ss 50% seeks to halfway point)
      // -vframes 1 extracts a single frame
      // -q:v 2 sets quality (1-31, 2 is very high quality)
      await ffmpeg.exec([
        '-i',
        'input.mp4',
        '-ss',
        '00:00:01', // 1 second in (avoids black frames at start)
        '-vframes',
        '1',
        '-q:v',
        '2',
        'thumbnail.jpg',
      ]);

      // Read generated thumbnail
      const thumbnailData = await ffmpeg.readFile('thumbnail.jpg');

      // Write to output path
      await fs.writeFile(outputPath, thumbnailData as Uint8Array);

      // Clean up FFmpeg virtual filesystem
      await ffmpeg.deleteFile('input.mp4');
      await ffmpeg.deleteFile('thumbnail.jpg');

      console.log(`[Video Storage] Generated thumbnail: ${outputPath}`);
      return true;
    } catch (error) {
      console.error('[Video Storage] Failed to generate video thumbnail:', error);
      return false;
    }
  }

  /**
   * Extract video metadata from a file
   * Uses mp4box.js to parse MP4/MOV container metadata
   * @param filePath Path to video file
   * @returns Video metadata (width, height, duration, codec)
   */
  async extractVideoMetadata(filePath: string): Promise<VideoMetadata> {
    try {
      const buffer = await fs.readFile(filePath);
      const arrayBuffer = buffer.buffer.slice(
        buffer.byteOffset,
        buffer.byteOffset + buffer.byteLength
      );

      return new Promise<VideoMetadata>((resolve) => {
        const mp4boxFile = MP4Box.createFile();
        let width: number | null = null;
        let height: number | null = null;
        let duration: number | null = null;
        let codec: string | null = null;

        mp4boxFile.onError = (error: any) => {
          console.error('[Video Storage] MP4Box parse error:', error);
          resolve({ width: null, height: null, duration: null, codec: null });
        };

        mp4boxFile.onReady = (info: any) => {
          try {
            // Get duration in seconds
            if (info.duration && info.timescale) {
              duration = info.duration / info.timescale;
            }

            // Get video track information
            const videoTrack = info.videoTracks?.[0];
            if (videoTrack) {
              width = videoTrack.track_width || videoTrack.video?.width || null;
              height = videoTrack.track_height || videoTrack.video?.height || null;
              codec = videoTrack.codec || null;
            }

            resolve({ width, height, duration, codec });
          } catch (error) {
            console.error('[Video Storage] Failed to extract metadata from MP4Box info:', error);
            resolve({ width: null, height: null, duration: null, codec: null });
          }
        };

        // Feed file data to mp4box
        const uint8Array = new Uint8Array(arrayBuffer);
        (uint8Array as any).fileStart = 0;
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        mp4boxFile.appendBuffer(uint8Array as any);
        mp4boxFile.flush();
      });
    } catch (error) {
      console.error('[Video Storage] Failed to extract video metadata:', error);
      return { width: null, height: null, duration: null, codec: null };
    }
  }

  /**
   * Store a video attachment
   * @param options Video storage options
   * @returns Storage result with metadata
   */
  async storeVideo(options: StoreVideoOptions): Promise<StoreVideoResult> {
    const { itemType, itemId, sdId, filePath, attachmentId: providedAttachmentId } = options;

    console.log(
      `[Video Storage] Storing video for ${itemType} ${itemId} (SD: ${sdId.substring(0, 8)}...)`
    );

    // Extract video metadata
    const videoMetadata = await this.extractVideoMetadata(filePath);
    console.log('[Video Storage] Extracted metadata:', videoMetadata);

    // Get original filename and extension
    const originalFilename = path.basename(filePath);
    const extension = path.extname(originalFilename).toLowerCase();

    // Validate video format
    const supportedFormats = ['.mp4', '.webm', '.mov'];
    if (!supportedFormats.includes(extension)) {
      throw new Error(`Unsupported video format: ${extension}`);
    }

    // Generate or use provided attachment ID
    const attachmentId = providedAttachmentId || generateBase32Id();

    // Determine MIME type
    let mimeType = 'video/mp4';
    if (extension === '.webm') {
      mimeType = 'video/webm';
    } else if (extension === '.mov') {
      mimeType = 'video/quicktime';
    }

    // Get SD structure
    const sd = await this.database.getStorageDir(sdId);
    if (!sd) {
      throw new Error(`Storage directory not found: ${sdId}`);
    }

    const fsAdapter = new NodeFileSystemAdapter();
    const sdStructure = new SyncDirectoryStructure(fsAdapter, {
      id: sd.id,
      path: sd.path,
      label: sd.name,
    });

    // Initialize media storage (handles attachments directory creation)
    const mediaStorage = new MediaStorage(fsAdapter, sdStructure);

    // Read video file data
    const data = await fs.readFile(filePath);

    // Save video file with metadata
    const saveResult = await mediaStorage.saveMedia(
      itemType,
      itemId,
      new Uint8Array(data),
      mimeType,
      originalFilename,
      attachmentId
    );

    console.log(`[Video Storage] Saved video: ${saveResult.filename}`);

    // Read the metadata file that was just written
    const metadataPath = mediaStorage.getMediaMetadataPath(itemType, itemId, attachmentId);
    const metadataJson = await fs.readFile(metadataPath, 'utf-8');
    const metadata = JSON.parse(metadataJson) as MediaMetadata;

    // Insert into database
    await this.database.upsertAttachment({
      id: attachmentId,
      sdId,
      filename: originalFilename,
      mimeType,
      type: 'video',
      size: data.length,
      created: metadata.created,
      deletedAt: null,
      width: videoMetadata.width ?? null,
      height: videoMetadata.height ?? null,
      pageCount: null,
      pdfTitle: null,
      pdfAuthor: null,
      duration: videoMetadata.duration ?? null,
      codec: videoMetadata.codec ?? null,
    });

    console.log(`[Video Storage] Inserted video into database: ${attachmentId}`);

    // Write activity log entry for sync
    if (this.getActivityLogger) {
      const logger = this.getActivityLogger(sdId);
      if (logger) {
        const activityType = itemType === 'note' ? 'media-note' : 'media-task';
        await logger.recordActivity(activityType, itemId, 0);
        console.log(
          `[Video Storage] Wrote activity log: ${activityType}|${itemId}|${attachmentId}`
        );
      }
    }

    return {
      attachmentId,
      filename: originalFilename,
      metadataFilename: saveResult.metadataFilename,
      width: videoMetadata.width,
      height: videoMetadata.height,
      duration: videoMetadata.duration,
      codec: videoMetadata.codec,
    };
  }

  /**
   * Delete a video attachment (soft delete)
   * @param attachmentId Attachment ID
   */
  async deleteVideo(attachmentId: string): Promise<void> {
    console.log(`[Video Storage] Soft deleting video: ${attachmentId}`);
    await this.database.markAttachmentDeleted(attachmentId);
  }

  /**
   * Permanently delete a video attachment
   * @param attachmentId Attachment ID
   * @param sdId Storage directory ID
   * @param itemId Note or task ID
   * @param itemType Item type ('note' or 'task')
   */
  async permanentlyDeleteVideo(
    itemType: MediaItemType,
    itemId: string,
    sdId: string,
    attachmentId: string
  ): Promise<void> {
    console.log(`[Video Storage] Permanently deleting video: ${attachmentId}`);

    // Get attachment info
    const attachment = await this.database.getAttachment(attachmentId);
    if (!attachment) {
      console.warn(`[Video Storage] Attachment not found: ${attachmentId}`);
      return;
    }

    // Get SD structure
    const sd = await this.database.getStorageDir(sdId);
    if (!sd) {
      throw new Error(`Storage directory not found: ${sdId}`);
    }

    const fsAdapter = new NodeFileSystemAdapter();
    const sdStructure = new SyncDirectoryStructure(fsAdapter, {
      id: sd.id,
      path: sd.path,
      label: sd.name,
    });

    // Delete video file and metadata
    const mediaStorage = new MediaStorage(fsAdapter, sdStructure);

    try {
      await mediaStorage.deleteMedia(itemType, itemId, attachmentId, attachment.mimeType);
      console.log(`[Video Storage] Deleted video file: ${attachmentId}`);
    } catch (error) {
      console.error(`[Video Storage] Failed to delete video file:`, error);
    }

    // Delete from database
    await this.database.deleteAttachment(attachmentId);
    console.log(`[Video Storage] Removed video from database: ${attachmentId}`);
  }
}
