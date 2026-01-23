// Jest is the test framework used in this package
import {
  type OEmbedResponse,
  type OEmbedPhotoResponse,
  type OEmbedVideoResponse,
  type OEmbedLinkResponse,
  type OEmbedRichResponse,
  type OEmbedProvider,
  type OEmbedResult,
  type OEmbedNodeAttrs,
  type OEmbedErrorType,
  DEFAULT_OEMBED_NODE_ATTRS,
  isRetryableError,
  getOEmbedErrorMessage,
} from '../types.js';

describe('oEmbed types', () => {
  describe('OEmbedResponse types', () => {
    it('should accept valid photo response', () => {
      const photo: OEmbedPhotoResponse = {
        type: 'photo',
        version: '1.0',
        url: 'https://example.com/image.jpg',
        width: 800,
        height: 600,
        title: 'Test Image',
      };
      expect(photo.type).toBe('photo');
      expect(photo.url).toBeDefined();
    });

    it('should accept valid video response', () => {
      const video: OEmbedVideoResponse = {
        type: 'video',
        version: '1.0',
        html: '<iframe src="..."></iframe>',
        width: 640,
        height: 360,
        title: 'Test Video',
        provider_name: 'YouTube',
      };
      expect(video.type).toBe('video');
      expect(video.html).toBeDefined();
    });

    it('should accept valid link response', () => {
      const link: OEmbedLinkResponse = {
        type: 'link',
        version: '1.0',
        title: 'Example Page',
        thumbnail_url: 'https://example.com/thumb.jpg',
      };
      expect(link.type).toBe('link');
    });

    it('should accept valid rich response', () => {
      const rich: OEmbedRichResponse = {
        type: 'rich',
        version: '1.0',
        html: '<div>Rich content</div>',
        width: 500,
        height: 300,
      };
      expect(rich.type).toBe('rich');
      expect(rich.html).toBeDefined();
    });

    it('should narrow type based on type field', () => {
      const response: OEmbedResponse = {
        type: 'video',
        version: '1.0',
        html: '<iframe></iframe>',
        width: 640,
        height: 360,
      };

      if (response.type === 'video') {
        // TypeScript should narrow this to OEmbedVideoResponse
        expect(response.html).toBeDefined();
      }
    });
  });

  describe('OEmbedProvider type', () => {
    it('should accept valid provider definition', () => {
      const provider: OEmbedProvider = {
        provider_name: 'YouTube',
        provider_url: 'https://www.youtube.com/',
        endpoints: [
          {
            schemes: ['https://*.youtube.com/watch*', 'https://youtu.be/*'],
            url: 'https://www.youtube.com/oembed',
            discovery: true,
            formats: ['json'],
          },
        ],
      };
      expect(provider.provider_name).toBe('YouTube');
      expect(provider.endpoints).toHaveLength(1);
      expect(provider.endpoints[0].schemes).toHaveLength(2);
    });

    it('should accept provider without optional fields', () => {
      const provider: OEmbedProvider = {
        provider_name: 'Simple Provider',
        provider_url: 'https://example.com',
        endpoints: [
          {
            url: 'https://example.com/oembed',
          },
        ],
      };
      expect(provider.endpoints[0].schemes).toBeUndefined();
      expect(provider.endpoints[0].discovery).toBeUndefined();
    });
  });

  describe('OEmbedResult type', () => {
    it('should accept successful result', () => {
      const result: OEmbedResult = {
        success: true,
        data: {
          type: 'link',
          version: '1.0',
          title: 'Test',
        },
        fromCache: true,
      };
      expect(result.success).toBe(true);
      expect(result.data).toBeDefined();
    });

    it('should accept error result', () => {
      const result: OEmbedResult = {
        success: false,
        error: 'Network error',
        errorType: 'NETWORK_ERROR',
      };
      expect(result.success).toBe(false);
      expect(result.errorType).toBe('NETWORK_ERROR');
    });
  });

  describe('OEmbedNodeAttrs', () => {
    it('should have correct default values', () => {
      expect(DEFAULT_OEMBED_NODE_ATTRS.displayMode).toBe('unfurl');
      expect(DEFAULT_OEMBED_NODE_ATTRS.title).toBeNull();
      expect(DEFAULT_OEMBED_NODE_ATTRS.fetchedAt).toBeNull();
    });

    it('should accept full node attributes', () => {
      const attrs: OEmbedNodeAttrs = {
        url: 'https://youtube.com/watch?v=abc',
        displayMode: 'unfurl',
        oembedType: 'video',
        title: 'Test Video',
        description: 'A test video',
        thumbnailUrl: 'https://img.youtube.com/vi/abc/0.jpg',
        thumbnailDataUrl: 'data:image/jpeg;base64,/9j/4AAQ...',
        providerName: 'YouTube',
        providerUrl: 'https://www.youtube.com/',
        authorName: 'Test Author',
        html: '<iframe></iframe>',
        width: 640,
        height: 360,
        fetchedAt: Date.now(),
      };
      expect(attrs.oembedType).toBe('video');
      expect(attrs.displayMode).toBe('unfurl');
    });
  });

  describe('isRetryableError', () => {
    it('should return true for retryable errors', () => {
      expect(isRetryableError('NETWORK_ERROR')).toBe(true);
      expect(isRetryableError('TIMEOUT')).toBe(true);
      expect(isRetryableError('RATE_LIMITED')).toBe(true);
      expect(isRetryableError('OFFLINE')).toBe(true);
    });

    it('should return false for non-retryable errors', () => {
      expect(isRetryableError('PROVIDER_ERROR')).toBe(false);
      expect(isRetryableError('INVALID_RESPONSE')).toBe(false);
      expect(isRetryableError('NOT_FOUND')).toBe(false);
    });

    it('should return false for undefined', () => {
      expect(isRetryableError(undefined)).toBe(false);
    });

    it('should handle invalid error types', () => {
      expect(isRetryableError('INVALID' as OEmbedErrorType)).toBe(false);
    });
  });

  describe('getOEmbedErrorMessage', () => {
    it('should return correct message for NETWORK_ERROR', () => {
      expect(getOEmbedErrorMessage('NETWORK_ERROR')).toBe(
        'Unable to connect. Check your internet connection.'
      );
    });

    it('should return correct message for TIMEOUT', () => {
      expect(getOEmbedErrorMessage('TIMEOUT')).toBe('Request timed out. The site may be slow.');
    });

    it('should return correct message for PROVIDER_ERROR', () => {
      expect(getOEmbedErrorMessage('PROVIDER_ERROR')).toBe('The site returned an error.');
    });

    it('should return correct message for INVALID_RESPONSE', () => {
      expect(getOEmbedErrorMessage('INVALID_RESPONSE')).toBe(
        "This site doesn't support link previews."
      );
    });

    it('should return correct message for NOT_FOUND', () => {
      expect(getOEmbedErrorMessage('NOT_FOUND')).toBe('Preview not available for this link.');
    });

    it('should return correct message for RATE_LIMITED', () => {
      expect(getOEmbedErrorMessage('RATE_LIMITED')).toBe('Too many requests. Try again later.');
    });

    it('should return correct message for OFFLINE', () => {
      expect(getOEmbedErrorMessage('OFFLINE')).toBe(
        'You are offline. Preview will load when connected.'
      );
    });

    it('should return default message for undefined', () => {
      expect(getOEmbedErrorMessage(undefined)).toBe('Something went wrong.');
    });

    it('should return default message for unknown error type', () => {
      expect(getOEmbedErrorMessage('UNKNOWN' as OEmbedErrorType)).toBe('Something went wrong.');
    });
  });
});
