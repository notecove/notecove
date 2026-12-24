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
  BLOCKED_EXTENSIONS,
  isImageAttachment,
  isPDFAttachment,
  isVideoAttachment,
  isFileAttachment,
  isBlockedExtension,
  getFileIconCategory,
  getAttachmentTypeFromMimeType,
  getAttachmentTypeFromExtension,
  isSupportedMimeType,
  isSupportedExtension,
  getExtensionFromMimeType,
  getMimeTypeFromExtension,
  type ImageAttachment,
  type PDFAttachment,
  type VideoAttachment,
  type FileAttachment,
  type FileIconCategory,
  type Attachment,
} from '../attachment.js';

describe('attachment types', () => {
  describe('AttachmentType enum', () => {
    it('should have correct string values', () => {
      expect(AttachmentType.Image).toBe('image');
      expect(AttachmentType.PDF).toBe('pdf');
      expect(AttachmentType.Video).toBe('video');
      expect(AttachmentType.File).toBe('file');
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

    it('should map common file MIME types to File', () => {
      expect(MIME_TYPE_TO_ATTACHMENT_TYPE['application/zip']).toBe(AttachmentType.File);
      expect(MIME_TYPE_TO_ATTACHMENT_TYPE['text/plain']).toBe(AttachmentType.File);
      expect(
        MIME_TYPE_TO_ATTACHMENT_TYPE[
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        ]
      ).toBe(AttachmentType.File);
      expect(MIME_TYPE_TO_ATTACHMENT_TYPE['audio/mpeg']).toBe(AttachmentType.File);
    });

    it('should not contain truly unsupported MIME types', () => {
      expect(MIME_TYPE_TO_ATTACHMENT_TYPE['application/x-msdownload']).toBeUndefined();
      expect(MIME_TYPE_TO_ATTACHMENT_TYPE['application/x-sh']).toBeUndefined();
    });
  });

  describe('ATTACHMENT_TYPE_TO_MIME_TYPES', () => {
    it('should have array of MIME types for each attachment type', () => {
      expect(ATTACHMENT_TYPE_TO_MIME_TYPES[AttachmentType.Image]).toBeInstanceOf(Array);
      expect(ATTACHMENT_TYPE_TO_MIME_TYPES[AttachmentType.PDF]).toBeInstanceOf(Array);
      expect(ATTACHMENT_TYPE_TO_MIME_TYPES[AttachmentType.Video]).toBeInstanceOf(Array);
      expect(ATTACHMENT_TYPE_TO_MIME_TYPES[AttachmentType.File]).toBeInstanceOf(Array);
    });

    it('should include common file MIME types', () => {
      const fileMimes = ATTACHMENT_TYPE_TO_MIME_TYPES[AttachmentType.File];
      expect(fileMimes).toContain('application/zip');
      expect(fileMimes).toContain('text/plain');
      expect(fileMimes).toContain('audio/mpeg');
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

      it('should return File for common file MIME types', () => {
        expect(getAttachmentTypeFromMimeType('application/zip')).toBe(AttachmentType.File);
        expect(getAttachmentTypeFromMimeType('text/plain')).toBe(AttachmentType.File);
        expect(getAttachmentTypeFromMimeType('audio/mpeg')).toBe(AttachmentType.File);
      });

      it('should return null for blocked/unknown MIME types', () => {
        expect(getAttachmentTypeFromMimeType('application/x-msdownload')).toBeNull();
        expect(getAttachmentTypeFromMimeType('totally/fake')).toBeNull();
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

      it('should return File for common file extensions', () => {
        expect(getAttachmentTypeFromExtension('.zip')).toBe(AttachmentType.File);
        expect(getAttachmentTypeFromExtension('.txt')).toBe(AttachmentType.File);
        expect(getAttachmentTypeFromExtension('.docx')).toBe(AttachmentType.File);
        expect(getAttachmentTypeFromExtension('.mp3')).toBe(AttachmentType.File);
      });

      it('should return null for blocked/unknown extensions', () => {
        expect(getAttachmentTypeFromExtension('.exe')).toBeNull();
        expect(getAttachmentTypeFromExtension('.xyz_unknown')).toBeNull();
      });
    });

    describe('isSupportedMimeType', () => {
      it('should return true for supported MIME types', () => {
        expect(isSupportedMimeType('image/jpeg')).toBe(true);
        expect(isSupportedMimeType('application/pdf')).toBe(true);
        expect(isSupportedMimeType('video/mp4')).toBe(true);
      });

      it('should return true for common file MIME types', () => {
        expect(isSupportedMimeType('application/zip')).toBe(true);
        expect(isSupportedMimeType('text/plain')).toBe(true);
        expect(isSupportedMimeType('audio/mpeg')).toBe(true);
      });

      it('should return false for blocked/unknown MIME types', () => {
        expect(isSupportedMimeType('application/x-msdownload')).toBe(false);
        expect(isSupportedMimeType('totally/fake')).toBe(false);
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

      it('should return true for common file extensions', () => {
        expect(isSupportedExtension('.zip')).toBe(true);
        expect(isSupportedExtension('.txt')).toBe(true);
        expect(isSupportedExtension('.docx')).toBe(true);
      });

      it('should return false for blocked/unknown extensions', () => {
        expect(isSupportedExtension('.exe')).toBe(false);
        expect(isSupportedExtension('.xyz_unknown')).toBe(false);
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

      it('should return extension for common file MIME types', () => {
        expect(getExtensionFromMimeType('application/zip')).toBe('.zip');
        expect(getExtensionFromMimeType('text/plain')).toBe('.txt');
        expect(getExtensionFromMimeType('audio/mpeg')).toBe('.mp3');
      });

      it('should return null for blocked/unknown MIME types', () => {
        expect(getExtensionFromMimeType('totally/fake')).toBeNull();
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

      it('should return MIME type for common file extensions', () => {
        expect(getMimeTypeFromExtension('.zip')).toBe('application/zip');
        expect(getMimeTypeFromExtension('.txt')).toBe('text/plain');
        expect(getMimeTypeFromExtension('.docx')).toBe(
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        );
      });

      it('should return null for blocked/unknown extensions', () => {
        expect(getMimeTypeFromExtension('.exe')).toBeNull();
        expect(getMimeTypeFromExtension('.xyz_unknown')).toBeNull();
      });
    });
  });

  describe('FileAttachment type guard', () => {
    const fileAttachment: FileAttachment = {
      id: 'test-file-id',
      type: AttachmentType.File,
      filename: 'report.zip',
      mimeType: 'application/zip',
      size: 8192,
      created: Date.now(),
      sdId: 'test-sd-id',
    };

    it('isFileAttachment should return true for file attachments', () => {
      expect(isFileAttachment(fileAttachment)).toBe(true);
    });

    it('isFileAttachment should return false for non-file attachments', () => {
      const image: ImageAttachment = {
        id: 'img',
        type: AttachmentType.Image,
        filename: 'photo.jpg',
        mimeType: 'image/jpeg',
        size: 1024,
        created: Date.now(),
        sdId: 'sd',
      };
      expect(isFileAttachment(image)).toBe(false);
    });

    it('FileAttachment should be included in the Attachment union', () => {
      const attachment: Attachment = fileAttachment;
      expect(attachment.type).toBe(AttachmentType.File);
    });
  });

  describe('BLOCKED_EXTENSIONS', () => {
    it('should be a Set', () => {
      expect(BLOCKED_EXTENSIONS).toBeInstanceOf(Set);
    });

    it('should contain Windows executables', () => {
      expect(BLOCKED_EXTENSIONS.has('.exe')).toBe(true);
      expect(BLOCKED_EXTENSIONS.has('.bat')).toBe(true);
      expect(BLOCKED_EXTENSIONS.has('.cmd')).toBe(true);
      expect(BLOCKED_EXTENSIONS.has('.com')).toBe(true);
      expect(BLOCKED_EXTENSIONS.has('.scr')).toBe(true);
    });

    it('should contain shell scripts', () => {
      expect(BLOCKED_EXTENSIONS.has('.sh')).toBe(true);
      expect(BLOCKED_EXTENSIONS.has('.bash')).toBe(true);
      expect(BLOCKED_EXTENSIONS.has('.zsh')).toBe(true);
      expect(BLOCKED_EXTENSIONS.has('.command')).toBe(true);
    });

    it('should contain macOS application types', () => {
      expect(BLOCKED_EXTENSIONS.has('.app')).toBe(true);
      expect(BLOCKED_EXTENSIONS.has('.dmg')).toBe(true);
      expect(BLOCKED_EXTENSIONS.has('.pkg')).toBe(true);
    });

    it('should contain PowerShell and Windows scripting', () => {
      expect(BLOCKED_EXTENSIONS.has('.ps1')).toBe(true);
      expect(BLOCKED_EXTENSIONS.has('.vbs')).toBe(true);
      expect(BLOCKED_EXTENSIONS.has('.msi')).toBe(true);
    });

    it('should not contain safe file types', () => {
      expect(BLOCKED_EXTENSIONS.has('.zip')).toBe(false);
      expect(BLOCKED_EXTENSIONS.has('.pdf')).toBe(false);
      expect(BLOCKED_EXTENSIONS.has('.docx')).toBe(false);
      expect(BLOCKED_EXTENSIONS.has('.txt')).toBe(false);
    });
  });

  describe('isBlockedExtension', () => {
    it('should return true for blocked extensions', () => {
      expect(isBlockedExtension('.exe')).toBe(true);
      expect(isBlockedExtension('.sh')).toBe(true);
      expect(isBlockedExtension('.app')).toBe(true);
      expect(isBlockedExtension('.dmg')).toBe(true);
      expect(isBlockedExtension('.ps1')).toBe(true);
    });

    it('should return true for blocked extensions regardless of case', () => {
      expect(isBlockedExtension('.EXE')).toBe(true);
      expect(isBlockedExtension('.SH')).toBe(true);
      expect(isBlockedExtension('.DMG')).toBe(true);
    });

    it('should return false for safe extensions', () => {
      expect(isBlockedExtension('.zip')).toBe(false);
      expect(isBlockedExtension('.pdf')).toBe(false);
      expect(isBlockedExtension('.docx')).toBe(false);
      expect(isBlockedExtension('.mp3')).toBe(false);
      expect(isBlockedExtension('.txt')).toBe(false);
    });
  });

  describe('getFileIconCategory', () => {
    it('should return correct category for document types', () => {
      const category: FileIconCategory = getFileIconCategory(
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      expect(category).toBe('document');
      expect(getFileIconCategory('application/vnd.oasis.opendocument.text')).toBe('document');
      expect(getFileIconCategory('text/rtf')).toBe('document');
    });

    it('should return correct category for spreadsheet types', () => {
      expect(
        getFileIconCategory('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      ).toBe('spreadsheet');
      expect(getFileIconCategory('text/csv')).toBe('spreadsheet');
    });

    it('should return correct category for presentation types', () => {
      expect(
        getFileIconCategory(
          'application/vnd.openxmlformats-officedocument.presentationml.presentation'
        )
      ).toBe('presentation');
    });

    it('should return correct category for archive types', () => {
      expect(getFileIconCategory('application/zip')).toBe('archive');
      expect(getFileIconCategory('application/x-tar')).toBe('archive');
      expect(getFileIconCategory('application/gzip')).toBe('archive');
    });

    it('should return correct category for audio types', () => {
      expect(getFileIconCategory('audio/mpeg')).toBe('audio');
      expect(getFileIconCategory('audio/wav')).toBe('audio');
      expect(getFileIconCategory('audio/flac')).toBe('audio');
    });

    it('should return correct category for text types', () => {
      expect(getFileIconCategory('text/plain')).toBe('text');
      expect(getFileIconCategory('text/markdown')).toBe('text');
    });

    it('should return correct category for code types', () => {
      expect(getFileIconCategory('text/javascript')).toBe('code');
      expect(getFileIconCategory('application/typescript')).toBe('code');
      expect(getFileIconCategory('text/x-python')).toBe('code');
    });

    it('should return generic for unknown types', () => {
      expect(getFileIconCategory('application/octet-stream')).toBe('generic');
      expect(getFileIconCategory('totally/unknown')).toBe('generic');
    });
  });
});
