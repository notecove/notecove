/**
 * Tests for attachment types, type guards, and utility functions
 */

import {
  AttachmentType,
  MIME_TYPE_TO_ATTACHMENT_TYPE,
  ATTACHMENT_TYPE_TO_MIME_TYPES,
  EXTENSION_TO_MIME_TYPE,
  MIME_TYPE_TO_EXTENSION,
  SUPPORTED_EXTENSIONS,
  isImageAttachment,
  isPDFAttachment,
  isVideoAttachment,
  getAttachmentTypeFromMimeType,
  getAttachmentTypeFromExtension,
  isSupportedMimeType,
  isSupportedExtension,
  getExtensionFromMimeType,
  getMimeTypeFromExtension,
  type ImageAttachment,
  type PDFAttachment,
  type VideoAttachment,
  type Attachment,
} from '../attachment.js';

describe('attachment types', () => {
  describe('AttachmentType enum', () => {
    it('should have correct string values', () => {
      expect(AttachmentType.Image).toBe('image');
      expect(AttachmentType.PDF).toBe('pdf');
      expect(AttachmentType.Video).toBe('video');
    });
  });

  describe('MIME_TYPE_TO_ATTACHMENT_TYPE', () => {
    it('should map image MIME types correctly', () => {
      expect(MIME_TYPE_TO_ATTACHMENT_TYPE['image/jpeg']).toBe(AttachmentType.Image);
      expect(MIME_TYPE_TO_ATTACHMENT_TYPE['image/png']).toBe(AttachmentType.Image);
      expect(MIME_TYPE_TO_ATTACHMENT_TYPE['image/gif']).toBe(AttachmentType.Image);
      expect(MIME_TYPE_TO_ATTACHMENT_TYPE['image/webp']).toBe(AttachmentType.Image);
      expect(MIME_TYPE_TO_ATTACHMENT_TYPE['image/svg+xml']).toBe(AttachmentType.Image);
      expect(MIME_TYPE_TO_ATTACHMENT_TYPE['image/heic']).toBe(AttachmentType.Image);
    });

    it('should map PDF MIME type correctly', () => {
      expect(MIME_TYPE_TO_ATTACHMENT_TYPE['application/pdf']).toBe(AttachmentType.PDF);
    });

    it('should map video MIME types correctly', () => {
      expect(MIME_TYPE_TO_ATTACHMENT_TYPE['video/mp4']).toBe(AttachmentType.Video);
      expect(MIME_TYPE_TO_ATTACHMENT_TYPE['video/webm']).toBe(AttachmentType.Video);
      expect(MIME_TYPE_TO_ATTACHMENT_TYPE['video/quicktime']).toBe(AttachmentType.Video);
    });

    it('should not contain unsupported MIME types', () => {
      expect(MIME_TYPE_TO_ATTACHMENT_TYPE['application/zip']).toBeUndefined();
      expect(MIME_TYPE_TO_ATTACHMENT_TYPE['text/plain']).toBeUndefined();
    });
  });

  describe('ATTACHMENT_TYPE_TO_MIME_TYPES', () => {
    it('should have array of MIME types for each attachment type', () => {
      expect(ATTACHMENT_TYPE_TO_MIME_TYPES[AttachmentType.Image]).toBeInstanceOf(Array);
      expect(ATTACHMENT_TYPE_TO_MIME_TYPES[AttachmentType.PDF]).toBeInstanceOf(Array);
      expect(ATTACHMENT_TYPE_TO_MIME_TYPES[AttachmentType.Video]).toBeInstanceOf(Array);
    });

    it('should include all standard image formats', () => {
      const imageMimes = ATTACHMENT_TYPE_TO_MIME_TYPES[AttachmentType.Image];
      expect(imageMimes).toContain('image/jpeg');
      expect(imageMimes).toContain('image/png');
      expect(imageMimes).toContain('image/gif');
      expect(imageMimes).toContain('image/webp');
    });

    it('should include PDF format', () => {
      const pdfMimes = ATTACHMENT_TYPE_TO_MIME_TYPES[AttachmentType.PDF];
      expect(pdfMimes).toContain('application/pdf');
      expect(pdfMimes).toHaveLength(1);
    });

    it('should include video formats', () => {
      const videoMimes = ATTACHMENT_TYPE_TO_MIME_TYPES[AttachmentType.Video];
      expect(videoMimes).toContain('video/mp4');
      expect(videoMimes).toContain('video/webm');
      expect(videoMimes).toContain('video/quicktime');
    });
  });

  describe('EXTENSION_TO_MIME_TYPE', () => {
    it('should map image extensions correctly', () => {
      expect(EXTENSION_TO_MIME_TYPE['.jpg']).toBe('image/jpeg');
      expect(EXTENSION_TO_MIME_TYPE['.jpeg']).toBe('image/jpeg');
      expect(EXTENSION_TO_MIME_TYPE['.png']).toBe('image/png');
      expect(EXTENSION_TO_MIME_TYPE['.gif']).toBe('image/gif');
      expect(EXTENSION_TO_MIME_TYPE['.webp']).toBe('image/webp');
    });

    it('should map PDF extension correctly', () => {
      expect(EXTENSION_TO_MIME_TYPE['.pdf']).toBe('application/pdf');
    });

    it('should map video extensions correctly', () => {
      expect(EXTENSION_TO_MIME_TYPE['.mp4']).toBe('video/mp4');
      expect(EXTENSION_TO_MIME_TYPE['.webm']).toBe('video/webm');
      expect(EXTENSION_TO_MIME_TYPE['.mov']).toBe('video/quicktime');
    });
  });

  describe('MIME_TYPE_TO_EXTENSION', () => {
    it('should map image MIME types to extensions', () => {
      expect(MIME_TYPE_TO_EXTENSION['image/jpeg']).toBe('.jpg');
      expect(MIME_TYPE_TO_EXTENSION['image/png']).toBe('.png');
      expect(MIME_TYPE_TO_EXTENSION['image/gif']).toBe('.gif');
    });

    it('should map PDF MIME type to extension', () => {
      expect(MIME_TYPE_TO_EXTENSION['application/pdf']).toBe('.pdf');
    });

    it('should map video MIME types to extensions', () => {
      expect(MIME_TYPE_TO_EXTENSION['video/mp4']).toBe('.mp4');
      expect(MIME_TYPE_TO_EXTENSION['video/webm']).toBe('.webm');
      expect(MIME_TYPE_TO_EXTENSION['video/quicktime']).toBe('.mov');
    });
  });

  describe('SUPPORTED_EXTENSIONS', () => {
    it('should list image extensions', () => {
      const imageExts = SUPPORTED_EXTENSIONS[AttachmentType.Image];
      expect(imageExts).toContain('.jpg');
      expect(imageExts).toContain('.jpeg');
      expect(imageExts).toContain('.png');
      expect(imageExts).toContain('.gif');
    });

    it('should list PDF extension', () => {
      const pdfExts = SUPPORTED_EXTENSIONS[AttachmentType.PDF];
      expect(pdfExts).toContain('.pdf');
      expect(pdfExts).toHaveLength(1);
    });

    it('should list video extensions', () => {
      const videoExts = SUPPORTED_EXTENSIONS[AttachmentType.Video];
      expect(videoExts).toContain('.mp4');
      expect(videoExts).toContain('.webm');
      expect(videoExts).toContain('.mov');
    });
  });

  describe('Type guards', () => {
    const imageAttachment: ImageAttachment = {
      id: 'test-image-id',
      type: AttachmentType.Image,
      filename: 'test.jpg',
      mimeType: 'image/jpeg',
      size: 1024,
      created: Date.now(),
      sdId: 'test-sd-id',
      width: 800,
      height: 600,
    };

    const pdfAttachment: PDFAttachment = {
      id: 'test-pdf-id',
      type: AttachmentType.PDF,
      filename: 'test.pdf',
      mimeType: 'application/pdf',
      size: 2048,
      created: Date.now(),
      sdId: 'test-sd-id',
      pageCount: 10,
    };

    const videoAttachment: VideoAttachment = {
      id: 'test-video-id',
      type: AttachmentType.Video,
      filename: 'test.mp4',
      mimeType: 'video/mp4',
      size: 4096,
      created: Date.now(),
      sdId: 'test-sd-id',
      duration: 120,
      width: 1920,
      height: 1080,
    };

    describe('isImageAttachment', () => {
      it('should return true for image attachments', () => {
        expect(isImageAttachment(imageAttachment)).toBe(true);
      });

      it('should return false for non-image attachments', () => {
        expect(isImageAttachment(pdfAttachment)).toBe(false);
        expect(isImageAttachment(videoAttachment)).toBe(false);
      });

      it('should narrow type correctly', () => {
        const attachment: Attachment = imageAttachment;
        if (isImageAttachment(attachment)) {
          // TypeScript should now know this has width/height
          expect(attachment.width).toBe(800);
          expect(attachment.height).toBe(600);
        }
      });
    });

    describe('isPDFAttachment', () => {
      it('should return true for PDF attachments', () => {
        expect(isPDFAttachment(pdfAttachment)).toBe(true);
      });

      it('should return false for non-PDF attachments', () => {
        expect(isPDFAttachment(imageAttachment)).toBe(false);
        expect(isPDFAttachment(videoAttachment)).toBe(false);
      });

      it('should narrow type correctly', () => {
        const attachment: Attachment = pdfAttachment;
        if (isPDFAttachment(attachment)) {
          // TypeScript should now know this has pageCount
          expect(attachment.pageCount).toBe(10);
        }
      });
    });

    describe('isVideoAttachment', () => {
      it('should return true for video attachments', () => {
        expect(isVideoAttachment(videoAttachment)).toBe(true);
      });

      it('should return false for non-video attachments', () => {
        expect(isVideoAttachment(imageAttachment)).toBe(false);
        expect(isVideoAttachment(pdfAttachment)).toBe(false);
      });

      it('should narrow type correctly', () => {
        const attachment: Attachment = videoAttachment;
        if (isVideoAttachment(attachment)) {
          // TypeScript should now know this has duration
          expect(attachment.duration).toBe(120);
        }
      });
    });
  });

  describe('Utility functions', () => {
    describe('getAttachmentTypeFromMimeType', () => {
      it('should return correct type for image MIME types', () => {
        expect(getAttachmentTypeFromMimeType('image/jpeg')).toBe(AttachmentType.Image);
        expect(getAttachmentTypeFromMimeType('image/png')).toBe(AttachmentType.Image);
      });

      it('should return correct type for PDF MIME type', () => {
        expect(getAttachmentTypeFromMimeType('application/pdf')).toBe(AttachmentType.PDF);
      });

      it('should return correct type for video MIME types', () => {
        expect(getAttachmentTypeFromMimeType('video/mp4')).toBe(AttachmentType.Video);
        expect(getAttachmentTypeFromMimeType('video/webm')).toBe(AttachmentType.Video);
      });

      it('should return null for unsupported MIME types', () => {
        expect(getAttachmentTypeFromMimeType('application/zip')).toBeNull();
        expect(getAttachmentTypeFromMimeType('text/plain')).toBeNull();
      });
    });

    describe('getAttachmentTypeFromExtension', () => {
      it('should return correct type for image extensions', () => {
        expect(getAttachmentTypeFromExtension('.jpg')).toBe(AttachmentType.Image);
        expect(getAttachmentTypeFromExtension('.png')).toBe(AttachmentType.Image);
      });

      it('should return correct type for PDF extension', () => {
        expect(getAttachmentTypeFromExtension('.pdf')).toBe(AttachmentType.PDF);
      });

      it('should return correct type for video extensions', () => {
        expect(getAttachmentTypeFromExtension('.mp4')).toBe(AttachmentType.Video);
        expect(getAttachmentTypeFromExtension('.webm')).toBe(AttachmentType.Video);
      });

      it('should be case-insensitive', () => {
        expect(getAttachmentTypeFromExtension('.JPG')).toBe(AttachmentType.Image);
        expect(getAttachmentTypeFromExtension('.PDF')).toBe(AttachmentType.PDF);
        expect(getAttachmentTypeFromExtension('.MP4')).toBe(AttachmentType.Video);
      });

      it('should return null for unsupported extensions', () => {
        expect(getAttachmentTypeFromExtension('.zip')).toBeNull();
        expect(getAttachmentTypeFromExtension('.txt')).toBeNull();
      });
    });

    describe('isSupportedMimeType', () => {
      it('should return true for supported MIME types', () => {
        expect(isSupportedMimeType('image/jpeg')).toBe(true);
        expect(isSupportedMimeType('application/pdf')).toBe(true);
        expect(isSupportedMimeType('video/mp4')).toBe(true);
      });

      it('should return false for unsupported MIME types', () => {
        expect(isSupportedMimeType('application/zip')).toBe(false);
        expect(isSupportedMimeType('text/plain')).toBe(false);
      });
    });

    describe('isSupportedExtension', () => {
      it('should return true for supported extensions', () => {
        expect(isSupportedExtension('.jpg')).toBe(true);
        expect(isSupportedExtension('.pdf')).toBe(true);
        expect(isSupportedExtension('.mp4')).toBe(true);
      });

      it('should be case-insensitive', () => {
        expect(isSupportedExtension('.JPG')).toBe(true);
        expect(isSupportedExtension('.PDF')).toBe(true);
        expect(isSupportedExtension('.MP4')).toBe(true);
      });

      it('should return false for unsupported extensions', () => {
        expect(isSupportedExtension('.zip')).toBe(false);
        expect(isSupportedExtension('.txt')).toBe(false);
      });
    });

    describe('getExtensionFromMimeType', () => {
      it('should return correct extension for image MIME types', () => {
        expect(getExtensionFromMimeType('image/jpeg')).toBe('.jpg');
        expect(getExtensionFromMimeType('image/png')).toBe('.png');
      });

      it('should return correct extension for PDF MIME type', () => {
        expect(getExtensionFromMimeType('application/pdf')).toBe('.pdf');
      });

      it('should return correct extension for video MIME types', () => {
        expect(getExtensionFromMimeType('video/mp4')).toBe('.mp4');
        expect(getExtensionFromMimeType('video/quicktime')).toBe('.mov');
      });

      it('should return null for unsupported MIME types', () => {
        expect(getExtensionFromMimeType('application/zip')).toBeNull();
        expect(getExtensionFromMimeType('text/plain')).toBeNull();
      });
    });

    describe('getMimeTypeFromExtension', () => {
      it('should return correct MIME type for image extensions', () => {
        expect(getMimeTypeFromExtension('.jpg')).toBe('image/jpeg');
        expect(getMimeTypeFromExtension('.png')).toBe('image/png');
      });

      it('should return correct MIME type for PDF extension', () => {
        expect(getMimeTypeFromExtension('.pdf')).toBe('application/pdf');
      });

      it('should return correct MIME type for video extensions', () => {
        expect(getMimeTypeFromExtension('.mp4')).toBe('video/mp4');
        expect(getMimeTypeFromExtension('.mov')).toBe('video/quicktime');
      });

      it('should be case-insensitive', () => {
        expect(getMimeTypeFromExtension('.JPG')).toBe('image/jpeg');
        expect(getMimeTypeFromExtension('.PDF')).toBe('application/pdf');
        expect(getMimeTypeFromExtension('.MP4')).toBe('video/mp4');
      });

      it('should return null for unsupported extensions', () => {
        expect(getMimeTypeFromExtension('.zip')).toBeNull();
        expect(getMimeTypeFromExtension('.txt')).toBeNull();
      });
    });
  });
});
