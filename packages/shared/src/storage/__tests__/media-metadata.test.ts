/**
 * Tests for MediaMetadata interface and extended fields
 */

import { describe, it, expect } from '@jest/globals';
import type { MediaMetadata } from '../media-storage.js';

describe('MediaMetadata', () => {
  describe('Core fields', () => {
    it('should have required core fields', () => {
      const metadata: MediaMetadata = {
        filename: 'photo.jpg',
        mimeType: 'image/jpeg',
        size: 1024,
        created: Date.now(),
      };

      expect(metadata.filename).toBe('photo.jpg');
      expect(metadata.mimeType).toBe('image/jpeg');
      expect(metadata.size).toBe(1024);
      expect(metadata.created).toBeGreaterThan(0);
    });
  });

  describe('Image-specific fields', () => {
    it('should support width and height for images', () => {
      const metadata: MediaMetadata = {
        filename: 'photo.jpg',
        mimeType: 'image/jpeg',
        size: 1024,
        created: Date.now(),
        width: 1920,
        height: 1080,
      };

      expect(metadata.width).toBe(1920);
      expect(metadata.height).toBe(1080);
    });

    it('should allow optional width and height', () => {
      const metadata: MediaMetadata = {
        filename: 'photo.jpg',
        mimeType: 'image/jpeg',
        size: 1024,
        created: Date.now(),
      };

      expect(metadata.width).toBeUndefined();
      expect(metadata.height).toBeUndefined();
    });
  });

  describe('PDF-specific fields', () => {
    it('should support PDF metadata fields', () => {
      const metadata: MediaMetadata = {
        filename: 'document.pdf',
        mimeType: 'application/pdf',
        size: 524288,
        created: Date.now(),
        pageCount: 12,
        pdfTitle: 'Annual Report 2024',
        pdfAuthor: 'John Doe',
      };

      expect(metadata.pageCount).toBe(12);
      expect(metadata.pdfTitle).toBe('Annual Report 2024');
      expect(metadata.pdfAuthor).toBe('John Doe');
    });

    it('should allow optional PDF fields', () => {
      const metadata: MediaMetadata = {
        filename: 'document.pdf',
        mimeType: 'application/pdf',
        size: 524288,
        created: Date.now(),
        pageCount: 5,
      };

      expect(metadata.pageCount).toBe(5);
      expect(metadata.pdfTitle).toBeUndefined();
      expect(metadata.pdfAuthor).toBeUndefined();
    });

    it('should handle PDF without any extended fields', () => {
      const metadata: MediaMetadata = {
        filename: 'document.pdf',
        mimeType: 'application/pdf',
        size: 524288,
        created: Date.now(),
      };

      expect(metadata.pageCount).toBeUndefined();
      expect(metadata.pdfTitle).toBeUndefined();
      expect(metadata.pdfAuthor).toBeUndefined();
    });
  });

  describe('Video-specific fields', () => {
    it('should support video metadata fields', () => {
      const metadata: MediaMetadata = {
        filename: 'video.mp4',
        mimeType: 'video/mp4',
        size: 10485760,
        created: Date.now(),
        width: 1920,
        height: 1080,
        duration: 120.5,
        codec: 'h264',
      };

      expect(metadata.width).toBe(1920);
      expect(metadata.height).toBe(1080);
      expect(metadata.duration).toBe(120.5);
      expect(metadata.codec).toBe('h264');
    });

    it('should allow optional video fields', () => {
      const metadata: MediaMetadata = {
        filename: 'video.mp4',
        mimeType: 'video/mp4',
        size: 10485760,
        created: Date.now(),
        duration: 60.0,
      };

      expect(metadata.duration).toBe(60.0);
      expect(metadata.width).toBeUndefined();
      expect(metadata.height).toBeUndefined();
      expect(metadata.codec).toBeUndefined();
    });

    it('should support different video codecs', () => {
      const codecs = ['h264', 'hevc', 'vp9', 'av1'];

      codecs.forEach((codec) => {
        const metadata: MediaMetadata = {
          filename: `video_${codec}.mp4`,
          mimeType: 'video/mp4',
          size: 1024,
          created: Date.now(),
          codec,
        };

        expect(metadata.codec).toBe(codec);
      });
    });
  });

  describe('Serialization', () => {
    it('should serialize to JSON correctly', () => {
      const metadata: MediaMetadata = {
        filename: 'document.pdf',
        mimeType: 'application/pdf',
        size: 524288,
        created: 1706745600000,
        pageCount: 12,
        pdfTitle: 'Test Document',
        pdfAuthor: 'Test Author',
      };

      const json = JSON.stringify(metadata);
      const parsed: MediaMetadata = JSON.parse(json);

      expect(parsed.filename).toBe(metadata.filename);
      expect(parsed.mimeType).toBe(metadata.mimeType);
      expect(parsed.size).toBe(metadata.size);
      expect(parsed.created).toBe(metadata.created);
      expect(parsed.pageCount).toBe(metadata.pageCount);
      expect(parsed.pdfTitle).toBe(metadata.pdfTitle);
      expect(parsed.pdfAuthor).toBe(metadata.pdfAuthor);
    });

    it('should serialize with pretty formatting', () => {
      const metadata: MediaMetadata = {
        filename: 'video.mp4',
        mimeType: 'video/mp4',
        size: 1024,
        created: 1706745600000,
        width: 1920,
        height: 1080,
        duration: 120.5,
        codec: 'h264',
      };

      const json = JSON.stringify(metadata, null, 2);

      expect(json).toContain('"filename": "video.mp4"');
      expect(json).toContain('"mimeType": "video/mp4"');
      expect(json).toContain('"width": 1920');
      expect(json).toContain('"height": 1080');
      expect(json).toContain('"duration": 120.5');
      expect(json).toContain('"codec": "h264"');
    });

    it('should not include undefined fields in JSON', () => {
      const metadata: MediaMetadata = {
        filename: 'image.jpg',
        mimeType: 'image/jpeg',
        size: 1024,
        created: 1706745600000,
      };

      const json = JSON.stringify(metadata);

      expect(json).not.toContain('width');
      expect(json).not.toContain('height');
      expect(json).not.toContain('pageCount');
      expect(json).not.toContain('duration');
    });
  });

  describe('Backward compatibility', () => {
    it('should parse old metadata without extended fields', () => {
      const oldJson = JSON.stringify({
        filename: 'old-image.jpg',
        mimeType: 'image/jpeg',
        size: 2048,
        created: 1706745600000,
      });

      const parsed: MediaMetadata = JSON.parse(oldJson);

      expect(parsed.filename).toBe('old-image.jpg');
      expect(parsed.mimeType).toBe('image/jpeg');
      expect(parsed.size).toBe(2048);
      expect(parsed.created).toBe(1706745600000);
      expect(parsed.width).toBeUndefined();
      expect(parsed.pageCount).toBeUndefined();
    });

    it('should handle metadata with some extended fields', () => {
      const partialJson = JSON.stringify({
        filename: 'image.jpg',
        mimeType: 'image/jpeg',
        size: 1024,
        created: 1706745600000,
        width: 800,
        // height missing
      });

      const parsed: MediaMetadata = JSON.parse(partialJson);

      expect(parsed.width).toBe(800);
      expect(parsed.height).toBeUndefined();
    });
  });

  describe('Mixed type scenarios', () => {
    it('should allow multiple type-specific fields (though discouraged)', () => {
      // Edge case: metadata could theoretically have fields from multiple types
      // This shouldn't happen in practice, but the type system allows it
      const metadata: MediaMetadata = {
        filename: 'weird.file',
        mimeType: 'application/octet-stream',
        size: 1024,
        created: Date.now(),
        width: 1920,
        pageCount: 5,
        duration: 60,
      };

      expect(metadata.width).toBe(1920);
      expect(metadata.pageCount).toBe(5);
      expect(metadata.duration).toBe(60);
    });
  });
});
