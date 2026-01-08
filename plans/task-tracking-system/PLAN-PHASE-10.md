# Phase 10: New Attachments - Detailed Plan

**Status:** 🟥 To Do
**Parent:** [PLAN.md](./PLAN.md)
**Depends on:** [Phase 3](./PLAN-PHASE-3.md)

---

## Overview

This phase adds PDF and video attachment support:

- Generalize image storage to support multiple attachment types
- PDF storage, thumbnail generation, and viewing
- Video storage, thumbnail generation, and playback
- TipTap editor integration for inserting attachments
- iOS support for new attachment types

---

## 10.1: Attachment Data Model

### 10.1.1: Generalize Attachment Types

File: `packages/shared/src/types/attachment.ts`

```typescript
import { UUID } from './common';

/**
 * Attachment types supported by Notecove
 */
export enum AttachmentType {
  Image = 'image',
  PDF = 'pdf',
  Video = 'video',
}

/**
 * Base attachment interface
 */
export interface Attachment {
  id: UUID;
  type: AttachmentType;
  filename: string;
  mimeType: string;
  size: number; // File size in bytes
  hash: string; // Content hash for deduplication
  thumbnailPath?: string; // Path to thumbnail (if generated)
  created: number;
  sdId: UUID;
}

/**
 * Image attachment
 */
export interface ImageAttachment extends Attachment {
  type: AttachmentType.Image;
  width: number;
  height: number;
}

/**
 * PDF attachment
 */
export interface PDFAttachment extends Attachment {
  type: AttachmentType.PDF;
  pageCount: number;
  title?: string; // Extracted from PDF metadata
  author?: string; // Extracted from PDF metadata
}

/**
 * Video attachment
 */
export interface VideoAttachment extends Attachment {
  type: AttachmentType.Video;
  width: number;
  height: number;
  duration: number; // Duration in seconds
  codec?: string;
}

/**
 * Union type for all attachments
 */
export type AnyAttachment = ImageAttachment | PDFAttachment | VideoAttachment;

/**
 * MIME type to attachment type mapping
 */
export const MIME_TYPE_MAP: Record<string, AttachmentType> = {
  // Images
  'image/jpeg': AttachmentType.Image,
  'image/png': AttachmentType.Image,
  'image/gif': AttachmentType.Image,
  'image/webp': AttachmentType.Image,
  'image/svg+xml': AttachmentType.Image,

  // PDFs
  'application/pdf': AttachmentType.PDF,

  // Videos
  'video/mp4': AttachmentType.Video,
  'video/webm': AttachmentType.Video,
  'video/quicktime': AttachmentType.Video,
  'video/x-msvideo': AttachmentType.Video,
};

/**
 * Maximum file sizes per type (in bytes)
 */
export const MAX_FILE_SIZES: Record<AttachmentType, number> = {
  [AttachmentType.Image]: 50 * 1024 * 1024, // 50MB
  [AttachmentType.PDF]: 100 * 1024 * 1024, // 100MB
  [AttachmentType.Video]: 500 * 1024 * 1024, // 500MB
};

/**
 * Supported file extensions per type
 */
export const SUPPORTED_EXTENSIONS: Record<AttachmentType, string[]> = {
  [AttachmentType.Image]: ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg'],
  [AttachmentType.PDF]: ['.pdf'],
  [AttachmentType.Video]: ['.mp4', '.webm', '.mov', '.avi'],
};
```

- [ ] 🟥 Define AttachmentType enum
- [ ] 🟥 Define base Attachment interface
- [ ] 🟥 Define ImageAttachment interface
- [ ] 🟥 Define PDFAttachment interface
- [ ] 🟥 Define VideoAttachment interface
- [ ] 🟥 Define MIME type mapping
- [ ] 🟥 Define file size limits
- [ ] 🟥 Update plan docs

### 10.1.2: Update Database Schema

File: `packages/shared/src/database/migrations/v13-attachments.ts`

```typescript
export const migrationV13 = {
  version: 13,
  description: 'Add attachments table with support for PDFs and videos',

  up: (db: Database) => {
    // Rename images table to attachments if it exists
    // Or create new attachments table
    db.exec(`
      CREATE TABLE IF NOT EXISTS attachments (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        filename TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size INTEGER NOT NULL,
        hash TEXT NOT NULL,
        thumbnail_path TEXT,
        created INTEGER NOT NULL,
        sd_id TEXT NOT NULL,

        -- Image-specific
        width INTEGER,
        height INTEGER,

        -- PDF-specific
        page_count INTEGER,
        pdf_title TEXT,
        pdf_author TEXT,

        -- Video-specific
        duration REAL,
        codec TEXT,

        FOREIGN KEY (sd_id) REFERENCES storage_directories(id)
      );

      CREATE INDEX IF NOT EXISTS idx_attachments_sd
        ON attachments(sd_id);

      CREATE INDEX IF NOT EXISTS idx_attachments_hash
        ON attachments(hash);

      CREATE INDEX IF NOT EXISTS idx_attachments_type
        ON attachments(type);

      -- Migrate existing images if images table exists
      INSERT OR IGNORE INTO attachments (
        id, type, filename, mime_type, size, hash, created, sd_id, width, height
      )
      SELECT
        id, 'image', filename, mime_type, size, hash, created, sd_id, width, height
      FROM images
      WHERE EXISTS (SELECT 1 FROM sqlite_master WHERE type='table' AND name='images');
    `);
  },

  down: (db: Database) => {
    db.exec(`DROP TABLE IF EXISTS attachments`);
  },
};
```

- [ ] 🟥 Create attachments table
- [ ] 🟥 Add indexes
- [ ] 🟥 Migrate existing images data
- [ ] 🟥 Write migration tests
- [ ] 🟥 Update plan docs

### 10.1.3: Update SD Structure

Storage directory structure for attachments:

```
{SD}/
  attachments/
    {hash[0:2]}/
      {hash}.{ext}       # Original file
      {hash}_thumb.jpg   # Thumbnail (for images, PDFs, videos)
```

- [ ] 🟥 Document SD structure
- [ ] 🟥 Update SD types
- [ ] 🟥 Update plan docs

### 10.1.4: Write Tests

- [ ] 🟥 Write attachment type tests
- [ ] 🟥 Write MIME type mapping tests
- [ ] 🟥 Write migration tests
- [ ] 🟥 Update plan docs

---

## 10.2: PDF Support

### 10.2.1: PDF Storage Service

File: `packages/desktop/src/main/services/pdf-storage.ts`

```typescript
import * as fs from 'fs/promises';
import * as path from 'path';
import { createHash } from 'crypto';
import { PDFDocument } from 'pdf-lib';
import { pdfToPng } from 'pdf-to-png-converter';
import { PDFAttachment, AttachmentType, MAX_FILE_SIZES } from '@notecove/shared';

export class PDFStorageService {
  private attachmentDir: string;

  constructor(sdPath: string) {
    this.attachmentDir = path.join(sdPath, 'attachments');
  }

  /**
   * Store a PDF file
   */
  async storePDF(filePath: string, filename: string): Promise<PDFAttachment> {
    // Read file
    const buffer = await fs.readFile(filePath);

    // Validate size
    if (buffer.length > MAX_FILE_SIZES[AttachmentType.PDF]) {
      throw new Error(
        `PDF exceeds maximum size of ${MAX_FILE_SIZES[AttachmentType.PDF] / 1024 / 1024}MB`
      );
    }

    // Calculate hash
    const hash = createHash('sha256').update(buffer).digest('hex');

    // Check for duplicate
    const existingPath = await this.getAttachmentPath(hash, '.pdf');
    if (existingPath) {
      // Return existing attachment info
      return this.getExistingAttachment(hash);
    }

    // Extract PDF metadata
    const pdfDoc = await PDFDocument.load(buffer);
    const pageCount = pdfDoc.getPageCount();
    const title = pdfDoc.getTitle();
    const author = pdfDoc.getAuthor();

    // Determine storage path
    const storageDir = path.join(this.attachmentDir, hash.substring(0, 2));
    await fs.mkdir(storageDir, { recursive: true });

    const pdfPath = path.join(storageDir, `${hash}.pdf`);
    const thumbnailPath = path.join(storageDir, `${hash}_thumb.jpg`);

    // Store PDF
    await fs.writeFile(pdfPath, buffer);

    // Generate thumbnail from first page
    await this.generatePDFThumbnail(buffer, thumbnailPath);

    // Create attachment record
    const attachment: PDFAttachment = {
      id: generateUUID(),
      type: AttachmentType.PDF,
      filename,
      mimeType: 'application/pdf',
      size: buffer.length,
      hash,
      thumbnailPath: thumbnailPath,
      created: Date.now(),
      sdId: this.sdId,
      pageCount,
      title: title || undefined,
      author: author || undefined,
    };

    return attachment;
  }

  /**
   * Generate thumbnail from PDF first page
   */
  private async generatePDFThumbnail(pdfBuffer: Buffer, outputPath: string): Promise<void> {
    const pages = await pdfToPng(pdfBuffer, {
      pages: [1],
      width: 400,
      height: 566, // Approximate A4 ratio
    });

    if (pages.length > 0) {
      await fs.writeFile(outputPath, pages[0].content);
    }
  }

  /**
   * Get PDF file path by hash
   */
  async getPDFPath(hash: string): Promise<string | null> {
    const pdfPath = path.join(this.attachmentDir, hash.substring(0, 2), `${hash}.pdf`);

    try {
      await fs.access(pdfPath);
      return pdfPath;
    } catch {
      return null;
    }
  }

  /**
   * Get PDF buffer by hash
   */
  async getPDFBuffer(hash: string): Promise<Buffer | null> {
    const pdfPath = await this.getPDFPath(hash);
    if (!pdfPath) return null;
    return fs.readFile(pdfPath);
  }
}
```

- [ ] 🟥 Create PDFStorageService class
- [ ] 🟥 Implement storePDF with deduplication
- [ ] 🟥 Extract PDF metadata (page count, title, author)
- [ ] 🟥 Generate thumbnails from first page
- [ ] 🟥 Content-addressable storage
- [ ] 🟥 Update plan docs

### 10.2.2: PDF Viewer Component

File: `packages/desktop/src/renderer/components/PDFViewer.tsx`

```tsx
import React, { useState, useEffect, useRef } from 'react';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';

// Set up PDF.js worker
pdfjs.GlobalWorkerOptions.workerSrc = `//cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjs.version}/pdf.worker.min.js`;

interface Props {
  attachmentId: string;
  initialPage?: number;
  onClose?: () => void;
}

export function PDFViewer({ attachmentId, initialPage = 1, onClose }: Props) {
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [numPages, setNumPages] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState(initialPage);
  const [scale, setScale] = useState(1.0);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Load PDF URL
    const url = `notecove://attachment/${attachmentId}`;
    setPdfUrl(url);
  }, [attachmentId]);

  const onDocumentLoadSuccess = ({ numPages }: { numPages: number }) => {
    setNumPages(numPages);
  };

  const goToPreviousPage = () => {
    setCurrentPage((p) => Math.max(1, p - 1));
  };

  const goToNextPage = () => {
    setCurrentPage((p) => Math.min(numPages, p + 1));
  };

  const zoomIn = () => {
    setScale((s) => Math.min(3.0, s + 0.25));
  };

  const zoomOut = () => {
    setScale((s) => Math.max(0.5, s - 0.25));
  };

  if (!pdfUrl) {
    return <div className="pdf-viewer-loading">Loading PDF...</div>;
  }

  return (
    <div className="pdf-viewer" ref={containerRef}>
      {/* Toolbar */}
      <div className="pdf-viewer-toolbar">
        <div className="pdf-toolbar-left">
          <button onClick={goToPreviousPage} disabled={currentPage <= 1}>
            ← Previous
          </button>
          <span className="page-indicator">
            Page {currentPage} of {numPages}
          </span>
          <button onClick={goToNextPage} disabled={currentPage >= numPages}>
            Next →
          </button>
        </div>

        <div className="pdf-toolbar-center">
          <input
            type="number"
            value={currentPage}
            onChange={(e) => {
              const page = parseInt(e.target.value);
              if (page >= 1 && page <= numPages) {
                setCurrentPage(page);
              }
            }}
            min={1}
            max={numPages}
          />
        </div>

        <div className="pdf-toolbar-right">
          <button onClick={zoomOut}>−</button>
          <span>{Math.round(scale * 100)}%</span>
          <button onClick={zoomIn}>+</button>
          {onClose && (
            <button onClick={onClose} className="close-btn">
              ✕
            </button>
          )}
        </div>
      </div>

      {/* PDF Content */}
      <div className="pdf-viewer-content">
        <Document
          file={pdfUrl}
          onLoadSuccess={onDocumentLoadSuccess}
          loading={<div className="pdf-loading">Loading PDF...</div>}
          error={<div className="pdf-error">Failed to load PDF</div>}
        >
          <Page
            pageNumber={currentPage}
            scale={scale}
            renderTextLayer={true}
            renderAnnotationLayer={true}
          />
        </Document>
      </div>
    </div>
  );
}
```

- [ ] 🟥 Create PDFViewer component
- [ ] 🟥 Page navigation
- [ ] 🟥 Zoom controls
- [ ] 🟥 Page number input
- [ ] 🟥 Text selection support
- [ ] 🟥 Update plan docs

### 10.2.3: PDF Insertion in TipTap

File: `packages/desktop/src/renderer/editor/extensions/pdf-extension.ts`

```typescript
import { Node, mergeAttributes } from '@tiptap/core';
import { ReactNodeViewRenderer } from '@tiptap/react';
import { PDFNodeView } from './PDFNodeView';

export interface PDFOptions {
  HTMLAttributes: Record<string, any>;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    pdf: {
      insertPDF: (options: {
        attachmentId: string;
        filename: string;
        pageCount: number;
      }) => ReturnType;
    };
  }
}

export const PDFExtension = Node.create<PDFOptions>({
  name: 'pdf',

  group: 'block',

  atom: true,

  addAttributes() {
    return {
      attachmentId: {
        default: null,
      },
      filename: {
        default: null,
      },
      pageCount: {
        default: 0,
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-type="pdf"]',
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes({ 'data-type': 'pdf' }, HTMLAttributes)];
  },

  addNodeView() {
    return ReactNodeViewRenderer(PDFNodeView);
  },

  addCommands() {
    return {
      insertPDF:
        (options) =>
        ({ commands }) => {
          return commands.insertContent({
            type: this.name,
            attrs: options,
          });
        },
    };
  },
});
```

File: `packages/desktop/src/renderer/editor/extensions/PDFNodeView.tsx`

```tsx
import React, { useState } from 'react';
import { NodeViewWrapper } from '@tiptap/react';
import { PDFViewer } from '../../components/PDFViewer';

export function PDFNodeView({ node }: { node: any }) {
  const { attachmentId, filename, pageCount } = node.attrs;
  const [showViewer, setShowViewer] = useState(false);

  const thumbnailUrl = `notecove://attachment/${attachmentId}/thumbnail`;

  return (
    <NodeViewWrapper>
      <div className="pdf-embed" onClick={() => setShowViewer(true)}>
        <div className="pdf-thumbnail">
          <img src={thumbnailUrl} alt={filename} />
          <div className="pdf-overlay">
            <span className="pdf-icon">📄</span>
            <span className="pdf-pages">{pageCount} pages</span>
          </div>
        </div>
        <div className="pdf-filename">{filename}</div>
      </div>

      {showViewer && (
        <div className="pdf-viewer-modal">
          <PDFViewer attachmentId={attachmentId} onClose={() => setShowViewer(false)} />
        </div>
      )}
    </NodeViewWrapper>
  );
}
```

- [ ] 🟥 Create PDFExtension for TipTap
- [ ] 🟥 Create PDFNodeView component
- [ ] 🟥 Show thumbnail with page count
- [ ] 🟥 Click to open full viewer
- [ ] 🟥 Update plan docs

### 10.2.4: Write Playwright E2E Tests

File: `packages/desktop/e2e/pdf-attachments.spec.ts`

```typescript
import { test, expect } from '@playwright/test';
import { TestHelper } from './helpers';
import * as path from 'path';

test.describe('PDF Attachments', () => {
  let helper: TestHelper;

  test.beforeEach(async ({ page }) => {
    helper = new TestHelper(page);
    await helper.launch();
  });

  test('can insert PDF into note', async ({ page }) => {
    // Create note
    await helper.createNote({ title: 'Test Note' });

    // Insert PDF
    await helper.insertAttachment(path.join(__dirname, 'fixtures', 'sample.pdf'));

    // Verify PDF embed appears
    await expect(page.locator('.pdf-embed')).toBeVisible();
    await expect(page.locator('.pdf-filename')).toContainText('sample.pdf');
  });

  test('can open PDF viewer', async ({ page }) => {
    await helper.createNote({ title: 'Test Note' });
    await helper.insertAttachment(path.join(__dirname, 'fixtures', 'sample.pdf'));

    // Click to open viewer
    await page.click('.pdf-embed');

    // Verify viewer opens
    await expect(page.locator('.pdf-viewer')).toBeVisible();
    await expect(page.locator('.page-indicator')).toContainText('Page 1');
  });

  test('can navigate PDF pages', async ({ page }) => {
    await helper.createNote({ title: 'Test Note' });
    await helper.insertAttachment(path.join(__dirname, 'fixtures', 'multi-page.pdf'));
    await page.click('.pdf-embed');

    // Go to next page
    await page.click('button:has-text("Next")');
    await expect(page.locator('.page-indicator')).toContainText('Page 2');

    // Go to previous page
    await page.click('button:has-text("Previous")');
    await expect(page.locator('.page-indicator')).toContainText('Page 1');
  });

  test('can zoom PDF', async ({ page }) => {
    await helper.createNote({ title: 'Test Note' });
    await helper.insertAttachment(path.join(__dirname, 'fixtures', 'sample.pdf'));
    await page.click('.pdf-embed');

    // Zoom in
    await page.click('button:has-text("+")');
    await expect(page.locator('.pdf-toolbar-right')).toContainText('125%');
  });
});
```

- [ ] 🟥 Write test for inserting PDF
- [ ] 🟥 Write test for opening viewer
- [ ] 🟥 Write test for page navigation
- [ ] 🟥 Write test for zoom
- [ ] 🟥 Update plan docs

---

## 10.3: Video Support

### 10.3.1: Video Storage Service

File: `packages/desktop/src/main/services/video-storage.ts`

```typescript
import * as fs from 'fs/promises';
import * as path from 'path';
import { createHash } from 'crypto';
import ffmpeg from 'fluent-ffmpeg';
import { VideoAttachment, AttachmentType, MAX_FILE_SIZES } from '@notecove/shared';

export class VideoStorageService {
  private attachmentDir: string;

  constructor(sdPath: string) {
    this.attachmentDir = path.join(sdPath, 'attachments');
  }

  /**
   * Store a video file
   */
  async storeVideo(filePath: string, filename: string): Promise<VideoAttachment> {
    // Get file stats
    const stats = await fs.stat(filePath);

    // Validate size
    if (stats.size > MAX_FILE_SIZES[AttachmentType.Video]) {
      throw new Error(
        `Video exceeds maximum size of ${MAX_FILE_SIZES[AttachmentType.Video] / 1024 / 1024}MB`
      );
    }

    // Calculate hash (stream-based for large files)
    const hash = await this.calculateFileHash(filePath);

    // Check for duplicate
    const ext = path.extname(filename).toLowerCase();
    const existingPath = await this.getAttachmentPath(hash, ext);
    if (existingPath) {
      return this.getExistingAttachment(hash);
    }

    // Extract video metadata
    const metadata = await this.getVideoMetadata(filePath);

    // Determine storage path
    const storageDir = path.join(this.attachmentDir, hash.substring(0, 2));
    await fs.mkdir(storageDir, { recursive: true });

    const videoPath = path.join(storageDir, `${hash}${ext}`);
    const thumbnailPath = path.join(storageDir, `${hash}_thumb.jpg`);

    // Copy video file
    await fs.copyFile(filePath, videoPath);

    // Generate thumbnail from middle of video
    await this.generateVideoThumbnail(videoPath, thumbnailPath, metadata.duration);

    // Determine MIME type
    const mimeType = this.getMimeType(ext);

    // Create attachment record
    const attachment: VideoAttachment = {
      id: generateUUID(),
      type: AttachmentType.Video,
      filename,
      mimeType,
      size: stats.size,
      hash,
      thumbnailPath,
      created: Date.now(),
      sdId: this.sdId,
      width: metadata.width,
      height: metadata.height,
      duration: metadata.duration,
      codec: metadata.codec,
    };

    return attachment;
  }

  /**
   * Extract video metadata using ffprobe
   */
  private getVideoMetadata(filePath: string): Promise<{
    width: number;
    height: number;
    duration: number;
    codec?: string;
  }> {
    return new Promise((resolve, reject) => {
      ffmpeg.ffprobe(filePath, (err, metadata) => {
        if (err) {
          reject(err);
          return;
        }

        const videoStream = metadata.streams.find((s) => s.codec_type === 'video');

        resolve({
          width: videoStream?.width || 0,
          height: videoStream?.height || 0,
          duration: metadata.format.duration || 0,
          codec: videoStream?.codec_name,
        });
      });
    });
  }

  /**
   * Generate thumbnail from video
   */
  private generateVideoThumbnail(
    videoPath: string,
    outputPath: string,
    duration: number
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const timestamp = Math.min(duration / 2, 3); // Middle or 3 seconds, whichever is less

      ffmpeg(videoPath)
        .screenshots({
          timestamps: [timestamp],
          filename: path.basename(outputPath),
          folder: path.dirname(outputPath),
          size: '400x?', // 400px wide, maintain aspect ratio
        })
        .on('end', () => resolve())
        .on('error', reject);
    });
  }

  /**
   * Stream-based hash calculation for large files
   */
  private async calculateFileHash(filePath: string): Promise<string> {
    const hash = createHash('sha256');
    const stream = fs.createReadStream(filePath);

    return new Promise((resolve, reject) => {
      stream.on('data', (chunk) => hash.update(chunk));
      stream.on('end', () => resolve(hash.digest('hex')));
      stream.on('error', reject);
    });
  }

  private getMimeType(ext: string): string {
    const mimeTypes: Record<string, string> = {
      '.mp4': 'video/mp4',
      '.webm': 'video/webm',
      '.mov': 'video/quicktime',
      '.avi': 'video/x-msvideo',
    };
    return mimeTypes[ext] || 'video/mp4';
  }
}
```

- [ ] 🟥 Create VideoStorageService class
- [ ] 🟥 Implement storeVideo with deduplication
- [ ] 🟥 Extract video metadata (dimensions, duration, codec)
- [ ] 🟥 Generate thumbnails using ffmpeg
- [ ] 🟥 Stream-based hash for large files
- [ ] 🟥 Update plan docs

### 10.3.2: Video Player Component

File: `packages/desktop/src/renderer/components/VideoPlayer.tsx`

```tsx
import React, { useRef, useState, useEffect } from 'react';

interface Props {
  attachmentId: string;
  poster?: string;
  onClose?: () => void;
}

export function VideoPlayer({ attachmentId, poster, onClose }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const videoUrl = `notecove://attachment/${attachmentId}`;

  const togglePlay = () => {
    if (videoRef.current) {
      if (isPlaying) {
        videoRef.current.pause();
      } else {
        videoRef.current.play();
      }
      setIsPlaying(!isPlaying);
    }
  };

  const handleTimeUpdate = () => {
    if (videoRef.current) {
      setCurrentTime(videoRef.current.currentTime);
    }
  };

  const handleLoadedMetadata = () => {
    if (videoRef.current) {
      setDuration(videoRef.current.duration);
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const time = parseFloat(e.target.value);
    if (videoRef.current) {
      videoRef.current.currentTime = time;
      setCurrentTime(time);
    }
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const vol = parseFloat(e.target.value);
    if (videoRef.current) {
      videoRef.current.volume = vol;
      setVolume(vol);
      setIsMuted(vol === 0);
    }
  };

  const toggleMute = () => {
    if (videoRef.current) {
      videoRef.current.muted = !isMuted;
      setIsMuted(!isMuted);
    }
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      videoRef.current?.parentElement?.requestFullscreen();
      setIsFullscreen(true);
    } else {
      document.exitFullscreen();
      setIsFullscreen(false);
    }
  };

  const formatTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <div className="video-player">
      <video
        ref={videoRef}
        src={videoUrl}
        poster={poster}
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onEnded={() => setIsPlaying(false)}
        onClick={togglePlay}
      />

      <div className="video-controls">
        {/* Play/pause button */}
        <button className="control-btn" onClick={togglePlay}>
          {isPlaying ? '⏸' : '▶'}
        </button>

        {/* Progress bar */}
        <div className="progress-container">
          <input
            type="range"
            min={0}
            max={duration}
            value={currentTime}
            onChange={handleSeek}
            className="progress-bar"
          />
          <span className="time-display">
            {formatTime(currentTime)} / {formatTime(duration)}
          </span>
        </div>

        {/* Volume */}
        <button className="control-btn" onClick={toggleMute}>
          {isMuted ? '🔇' : '🔊'}
        </button>
        <input
          type="range"
          min={0}
          max={1}
          step={0.1}
          value={isMuted ? 0 : volume}
          onChange={handleVolumeChange}
          className="volume-slider"
        />

        {/* Fullscreen */}
        <button className="control-btn" onClick={toggleFullscreen}>
          {isFullscreen ? '⛶' : '⛶'}
        </button>

        {/* Close button */}
        {onClose && (
          <button className="control-btn close-btn" onClick={onClose}>
            ✕
          </button>
        )}
      </div>
    </div>
  );
}
```

- [ ] 🟥 Create VideoPlayer component
- [ ] 🟥 Play/pause controls
- [ ] 🟥 Progress bar with seeking
- [ ] 🟥 Volume control
- [ ] 🟥 Fullscreen support
- [ ] 🟥 Update plan docs

### 10.3.3: Video Insertion in TipTap

File: `packages/desktop/src/renderer/editor/extensions/video-extension.ts`

```typescript
import { Node, mergeAttributes } from '@tiptap/core';
import { ReactNodeViewRenderer } from '@tiptap/react';
import { VideoNodeView } from './VideoNodeView';

export interface VideoOptions {
  HTMLAttributes: Record<string, any>;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    video: {
      insertVideo: (options: {
        attachmentId: string;
        filename: string;
        duration: number;
      }) => ReturnType;
    };
  }
}

export const VideoExtension = Node.create<VideoOptions>({
  name: 'video',

  group: 'block',

  atom: true,

  addAttributes() {
    return {
      attachmentId: {
        default: null,
      },
      filename: {
        default: null,
      },
      duration: {
        default: 0,
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-type="video"]',
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes({ 'data-type': 'video' }, HTMLAttributes)];
  },

  addNodeView() {
    return ReactNodeViewRenderer(VideoNodeView);
  },

  addCommands() {
    return {
      insertVideo:
        (options) =>
        ({ commands }) => {
          return commands.insertContent({
            type: this.name,
            attrs: options,
          });
        },
    };
  },
});
```

- [ ] 🟥 Create VideoExtension for TipTap
- [ ] 🟥 Create VideoNodeView component
- [ ] 🟥 Show thumbnail with duration
- [ ] 🟥 Click to play inline
- [ ] 🟥 Update plan docs

### 10.3.4: Write Playwright E2E Tests

- [ ] 🟥 Write test for inserting video
- [ ] 🟥 Write test for video playback
- [ ] 🟥 Write test for video controls
- [ ] 🟥 Update plan docs

---

## 10.4: iOS Attachment Support

### 10.4.1: Bridge Extensions

File: `packages/ios/NoteCove/Storage/AttachmentBridge.swift`

```swift
extension NoteEditorBridge {
    // MARK: - Attachment Operations

    /// Get attachment by ID
    func getAttachment(_ attachmentId: String, completion: @escaping (Result<Attachment, Error>) -> Void) {
        evaluateJSAsync("window.bridge.getAttachment('\(attachmentId)')") { result in
            switch result {
            case .success(let data):
                completion(.success(Attachment.from(json: data)))
            case .failure(let error):
                completion(.failure(error))
            }
        }
    }

    /// Get attachment data URL for display
    func getAttachmentURL(_ attachmentId: String) -> URL {
        // Return URL that can be loaded by WKWebView
        return URL(string: "notecove://attachment/\(attachmentId)")!
    }

    /// Get thumbnail URL
    func getThumbnailURL(_ attachmentId: String) -> URL {
        return URL(string: "notecove://attachment/\(attachmentId)/thumbnail")!
    }

    /// Insert attachment into current note
    func insertAttachment(_ filePath: String, completion: @escaping (Result<Attachment, Error>) -> Void) {
        evaluateJSAsync("window.bridge.insertAttachment('\(filePath)')") { result in
            switch result {
            case .success(let data):
                completion(.success(Attachment.from(json: data)))
            case .failure(let error):
                completion(.failure(error))
            }
        }
    }
}
```

- [ ] 🟥 Add getAttachment method
- [ ] 🟥 Add getAttachmentURL method
- [ ] 🟥 Add insertAttachment method
- [ ] 🟥 Update plan docs

### 10.4.2: Swift Attachment Models

File: `packages/ios/NoteCove/Models/Attachment.swift`

```swift
import Foundation

enum AttachmentType: String, Codable {
    case image
    case pdf
    case video
}

protocol AttachmentProtocol {
    var id: String { get }
    var type: AttachmentType { get }
    var filename: String { get }
    var mimeType: String { get }
    var size: Int { get }
    var thumbnailPath: String? { get }
    var created: Date { get }
}

struct ImageAttachment: AttachmentProtocol, Codable {
    let id: String
    let type: AttachmentType = .image
    let filename: String
    let mimeType: String
    let size: Int
    let thumbnailPath: String?
    let created: Date
    let width: Int
    let height: Int
}

struct PDFAttachment: AttachmentProtocol, Codable {
    let id: String
    let type: AttachmentType = .pdf
    let filename: String
    let mimeType: String
    let size: Int
    let thumbnailPath: String?
    let created: Date
    let pageCount: Int
    let pdfTitle: String?
    let pdfAuthor: String?
}

struct VideoAttachment: AttachmentProtocol, Codable {
    let id: String
    let type: AttachmentType = .video
    let filename: String
    let mimeType: String
    let size: Int
    let thumbnailPath: String?
    let created: Date
    let width: Int
    let height: Int
    let duration: Double
    let codec: String?
}

enum Attachment {
    case image(ImageAttachment)
    case pdf(PDFAttachment)
    case video(VideoAttachment)

    static func from(json: Any) -> Attachment {
        guard let dict = json as? [String: Any],
              let typeString = dict["type"] as? String else {
            fatalError("Invalid attachment JSON")
        }

        switch typeString {
        case "image":
            return .image(ImageAttachment.from(json: dict))
        case "pdf":
            return .pdf(PDFAttachment.from(json: dict))
        case "video":
            return .video(VideoAttachment.from(json: dict))
        default:
            fatalError("Unknown attachment type: \(typeString)")
        }
    }
}
```

- [ ] 🟥 Define AttachmentType enum
- [ ] 🟥 Define AttachmentProtocol
- [ ] 🟥 Define ImageAttachment
- [ ] 🟥 Define PDFAttachment
- [ ] 🟥 Define VideoAttachment
- [ ] 🟥 JSON parsing
- [ ] 🟥 Update plan docs

### 10.4.3: PDF Viewer for iOS

File: `packages/ios/NoteCove/Views/PDFViewerView.swift`

```swift
import SwiftUI
import PDFKit

struct PDFViewerView: View {
    let attachmentId: String
    @StateObject private var viewModel: PDFViewerViewModel
    @Environment(\.dismiss) private var dismiss

    init(attachmentId: String) {
        self.attachmentId = attachmentId
        _viewModel = StateObject(wrappedValue: PDFViewerViewModel(attachmentId: attachmentId))
    }

    var body: some View {
        NavigationStack {
            PDFKitView(document: viewModel.document)
                .ignoresSafeArea(edges: .bottom)
                .navigationTitle(viewModel.filename)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .navigationBarLeading) {
                        Button("Done") { dismiss() }
                    }
                    ToolbarItem(placement: .navigationBarTrailing) {
                        Menu {
                            Button {
                                viewModel.shareDocument()
                            } label: {
                                Label("Share", systemImage: "square.and.arrow.up")
                            }
                        } label: {
                            Image(systemName: "ellipsis.circle")
                        }
                    }
                }
        }
        .task {
            await viewModel.loadDocument()
        }
    }
}

struct PDFKitView: UIViewRepresentable {
    let document: PDFDocument?

    func makeUIView(context: Context) -> PDFView {
        let pdfView = PDFView()
        pdfView.autoScales = true
        pdfView.displayMode = .singlePageContinuous
        pdfView.displayDirection = .vertical
        return pdfView
    }

    func updateUIView(_ uiView: PDFView, context: Context) {
        uiView.document = document
    }
}
```

- [ ] 🟥 Create PDFViewerView
- [ ] 🟥 Use PDFKit for rendering
- [ ] 🟥 Add share functionality
- [ ] 🟥 Update plan docs

### 10.4.4: Video Player for iOS

File: `packages/ios/NoteCove/Views/VideoPlayerView.swift`

```swift
import SwiftUI
import AVKit

struct VideoPlayerView: View {
    let attachmentId: String
    @StateObject private var viewModel: VideoPlayerViewModel
    @Environment(\.dismiss) private var dismiss

    init(attachmentId: String) {
        self.attachmentId = attachmentId
        _viewModel = StateObject(wrappedValue: VideoPlayerViewModel(attachmentId: attachmentId))
    }

    var body: some View {
        NavigationStack {
            VideoPlayer(player: viewModel.player)
                .ignoresSafeArea(edges: .bottom)
                .navigationTitle(viewModel.filename)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .navigationBarLeading) {
                        Button("Done") {
                            viewModel.player?.pause()
                            dismiss()
                        }
                    }
                }
                .onAppear {
                    viewModel.player?.play()
                }
                .onDisappear {
                    viewModel.player?.pause()
                }
        }
        .task {
            await viewModel.loadVideo()
        }
    }
}

@MainActor
class VideoPlayerViewModel: ObservableObject {
    let attachmentId: String
    @Published var player: AVPlayer?
    @Published var filename: String = ""

    private let bridge: NoteEditorBridge

    init(attachmentId: String, bridge: NoteEditorBridge = .shared) {
        self.attachmentId = attachmentId
        self.bridge = bridge
    }

    func loadVideo() async {
        let url = bridge.getAttachmentURL(attachmentId)
        player = AVPlayer(url: url)

        bridge.getAttachment(attachmentId) { [weak self] result in
            if case .success(.video(let attachment)) = result {
                self?.filename = attachment.filename
            }
        }
    }
}
```

- [ ] 🟥 Create VideoPlayerView
- [ ] 🟥 Use AVKit for playback
- [ ] 🟥 Handle play/pause lifecycle
- [ ] 🟥 Update plan docs

### 10.4.5: Write XCTest UI Tests

- [ ] 🟥 Write test for PDF viewer
- [ ] 🟥 Write test for video player
- [ ] 🟥 Write test for attachment insertion
- [ ] 🟥 Update plan docs

---

## File Summary

New files:

**Shared:**

- `packages/shared/src/types/attachment.ts`
- `packages/shared/src/database/migrations/v13-attachments.ts`

**Desktop:**

- `packages/desktop/src/main/services/pdf-storage.ts`
- `packages/desktop/src/main/services/video-storage.ts`
- `packages/desktop/src/renderer/components/PDFViewer.tsx`
- `packages/desktop/src/renderer/components/VideoPlayer.tsx`
- `packages/desktop/src/renderer/editor/extensions/pdf-extension.ts`
- `packages/desktop/src/renderer/editor/extensions/PDFNodeView.tsx`
- `packages/desktop/src/renderer/editor/extensions/video-extension.ts`
- `packages/desktop/src/renderer/editor/extensions/VideoNodeView.tsx`
- `packages/desktop/e2e/pdf-attachments.spec.ts`
- `packages/desktop/e2e/video-attachments.spec.ts`

**iOS:**

- `packages/ios/NoteCove/Models/Attachment.swift`
- `packages/ios/NoteCove/Views/PDFViewerView.swift`
- `packages/ios/NoteCove/Views/VideoPlayerView.swift`
- `packages/ios/NoteCove/ViewModels/PDFViewerViewModel.swift`
- `packages/ios/NoteCove/ViewModels/VideoPlayerViewModel.swift`
- `packages/ios/NoteCoveUITests/AttachmentUITests.swift`

---

## Completion Checklist

- [ ] Attachment data model generalized
- [ ] PDF storage and deduplication working
- [ ] PDF thumbnail generation working
- [ ] PDF viewer complete with navigation
- [ ] Video storage working
- [ ] Video thumbnail generation working
- [ ] Video player complete with controls
- [ ] TipTap integration for both types
- [ ] iOS PDF viewer working
- [ ] iOS video player working
- [ ] All unit tests pass
- [ ] All E2E tests pass
- [ ] PLAN.md updated with progress
