/**
 * oEmbed Data Types
 *
 * Extracted from electron.d.ts for reuse across APIs.
 */

/**
 * oEmbed data
 */
export interface OEmbedData {
  type: 'photo' | 'video' | 'link' | 'rich';
  version: '1.0';
  title?: string;
  author_name?: string;
  author_url?: string;
  provider_name?: string;
  provider_url?: string;
  cache_age?: number;
  thumbnail_url?: string;
  thumbnail_width?: number;
  thumbnail_height?: number;
  url?: string;
  html?: string;
  width?: number;
  height?: number;
}

/**
 * oEmbed unfurl result
 */
export interface OEmbedUnfurlResult {
  success: boolean;
  data?: OEmbedData;
  error?: string;
  errorType?: string;
  fromCache?: boolean;
}

/**
 * oEmbed unfurl options
 */
export interface OEmbedUnfurlOptions {
  maxWidth?: number;
  maxHeight?: number;
  skipCache?: boolean;
  skipDiscovery?: boolean;
}

/**
 * oEmbed cache stats
 */
export interface OEmbedCacheStats {
  fetchCacheCount: number;
  faviconCount: number;
  thumbnailCount: number;
  thumbnailTotalSizeBytes: number;
  providerCount: number;
}

/**
 * Cached favicon
 */
export interface CachedFavicon {
  domain: string;
  dataUrl: string;
  fetchedAt: number;
}

/**
 * Cached thumbnail
 */
export interface CachedThumbnail {
  url: string;
  dataUrl: string;
  sizeBytes: number;
  fetchedAt: number;
}

/**
 * Cached fetch entry
 */
export interface CachedFetchEntry {
  url: string;
  rawJson: string;
  fetchedAt: number;
}
