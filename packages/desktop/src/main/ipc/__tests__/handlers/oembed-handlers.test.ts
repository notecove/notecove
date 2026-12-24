/**
 * oEmbed Handlers Tests
 *
 * Tests for oEmbed link unfurling IPC handlers.
 */

import {
  createAllMocks,
  castMocksToReal,
  buildHandlerDeps,
  resetUuidCounter,
  clearHandlerRegistry,
  invokeHandler,
  createMockEvent,
  type AllMocks,
} from './test-utils';

// Mock OEmbedService instance methods
const mockOEmbedService = {
  unfurl: jest.fn(),
  clearCache: jest.fn(),
  clearAllCache: jest.fn().mockResolvedValue(undefined),
  getCacheStats: jest.fn(),
  getFavicon: jest.fn(),
  getRegistryUpdateStatus: jest.fn(),
  checkForRegistryUpdate: jest.fn(),
  debugListFavicons: jest.fn(),
  debugListThumbnails: jest.fn(),
  debugListFetchCache: jest.fn(),
  debugDeleteFavicon: jest.fn().mockResolvedValue(undefined),
  debugDeleteThumbnail: jest.fn().mockResolvedValue(undefined),
  debugClearAllFavicons: jest.fn().mockResolvedValue(undefined),
  debugClearAllThumbnails: jest.fn().mockResolvedValue(undefined),
};

/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('electron', () => ({
  ipcMain: require('./test-utils').createMockIpcMain(),
  BrowserWindow: {
    getAllWindows: jest.fn(() => []),
  },
  app: {
    getPath: jest.fn((name: string) => `/mock/${name}`),
  },
}));

jest.mock('crypto', () => ({
  ...jest.requireActual('crypto'),
  randomUUID: jest.fn(() => {
    const { nextUuid } = require('./test-utils');
    return nextUuid();
  }),
}));

jest.mock('uuid', () => ({
  v4: jest.fn(() => {
    const { nextUuid } = require('./test-utils');
    return nextUuid();
  }),
}));
/* eslint-enable @typescript-eslint/no-require-imports */

jest.mock('fs/promises', () => ({
  readdir: jest.fn().mockResolvedValue([]),
  readFile: jest.fn().mockRejectedValue({ code: 'ENOENT' }),
  writeFile: jest.fn().mockResolvedValue(undefined),
  unlink: jest.fn().mockResolvedValue(undefined),
  mkdir: jest.fn().mockResolvedValue(undefined),
  access: jest.fn().mockRejectedValue({ code: 'ENOENT' }),
}));

jest.mock('../../../storage/node-fs-adapter', () => ({
  NodeFileSystemAdapter: jest.fn().mockImplementation(() => ({
    exists: jest.fn().mockResolvedValue(false),
    mkdir: jest.fn().mockResolvedValue(undefined),
    readFile: jest.fn().mockRejectedValue(new Error('ENOENT')),
    writeFile: jest.fn().mockResolvedValue(undefined),
    deleteFile: jest.fn().mockResolvedValue(undefined),
    listFiles: jest.fn().mockResolvedValue([]),
    listDirectories: jest.fn().mockResolvedValue([]),
  })),
}));

// Mock OEmbedService constructor to return our mock
jest.mock('../../../oembed', () => ({
  OEmbedService: jest.fn().mockImplementation(() => mockOEmbedService),
}));

// Mock OEmbedRepository
jest.mock('../../../database/oembed-repository', () => ({
  OEmbedRepository: jest.fn().mockImplementation(() => ({})),
}));

import { IPCHandlers } from '../../handlers';

describe('oEmbed Handlers', () => {
  let handlers: IPCHandlers;
  let mocks: AllMocks;
  const mockEvent = createMockEvent();

  beforeEach(async () => {
    resetUuidCounter();
    jest.clearAllMocks();

    mocks = createAllMocks();
    const realMocks = castMocksToReal(mocks);
    handlers = new IPCHandlers(buildHandlerDeps(realMocks));
  });

  afterEach(() => {
    handlers.destroy();
    clearHandlerRegistry();
  });

  // =========================================================================
  // Core handlers
  // =========================================================================

  describe('oembed:unfurl', () => {
    it('calls oembedService.unfurl with URL', async () => {
      const mockResult = { success: true, data: { title: 'Test' } };
      mockOEmbedService.unfurl.mockResolvedValue(mockResult);
      mocks.database.getState.mockResolvedValue(null);

      const result = await invokeHandler('oembed:unfurl', mockEvent, 'https://example.com');

      expect(mockOEmbedService.unfurl).toHaveBeenCalledWith('https://example.com', undefined);
      expect(result).toEqual(mockResult);
    });

    it('passes skipDiscovery when discovery is disabled in settings', async () => {
      mockOEmbedService.unfurl.mockResolvedValue({ success: true });
      mocks.database.getState.mockResolvedValue('false');

      await invokeHandler('oembed:unfurl', mockEvent, 'https://example.com');

      expect(mockOEmbedService.unfurl).toHaveBeenCalledWith(
        'https://example.com',
        expect.objectContaining({ skipDiscovery: true })
      );
    });

    it('does not override skipDiscovery if already set in options', async () => {
      mockOEmbedService.unfurl.mockResolvedValue({ success: true });
      mocks.database.getState.mockResolvedValue('false');

      await invokeHandler('oembed:unfurl', mockEvent, 'https://example.com', {
        skipDiscovery: true,
      });

      // Should not call getState since skipDiscovery is already set
      expect(mockOEmbedService.unfurl).toHaveBeenCalled();
    });
  });

  describe('oembed:refresh', () => {
    it('calls oembedService.unfurl with skipCache=true', async () => {
      mockOEmbedService.unfurl.mockResolvedValue({ success: true });
      mocks.database.getState.mockResolvedValue(null);

      await invokeHandler('oembed:refresh', mockEvent, 'https://example.com');

      expect(mockOEmbedService.unfurl).toHaveBeenCalledWith(
        'https://example.com',
        expect.objectContaining({ skipCache: true })
      );
    });

    it('includes skipDiscovery when disabled in settings', async () => {
      mockOEmbedService.unfurl.mockResolvedValue({ success: true });
      mocks.database.getState.mockResolvedValue('false');

      await invokeHandler('oembed:refresh', mockEvent, 'https://example.com');

      expect(mockOEmbedService.unfurl).toHaveBeenCalledWith(
        'https://example.com',
        expect.objectContaining({ skipCache: true, skipDiscovery: true })
      );
    });
  });

  describe('oembed:clearCache', () => {
    it('clears cache for specific URL', async () => {
      await invokeHandler('oembed:clearCache', mockEvent, 'https://example.com');

      expect(mockOEmbedService.clearCache).toHaveBeenCalledWith('https://example.com');
    });

    it('clears all cache when no URL provided', async () => {
      await invokeHandler('oembed:clearCache', mockEvent);

      expect(mockOEmbedService.clearAllCache).toHaveBeenCalled();
    });
  });

  describe('oembed:getCacheStats', () => {
    it('returns cache statistics', async () => {
      const stats = {
        fetchCacheCount: 10,
        faviconCount: 5,
        thumbnailCount: 3,
        thumbnailTotalSizeBytes: 1024,
        providerCount: 20,
      };
      mockOEmbedService.getCacheStats.mockResolvedValue(stats);

      const result = await invokeHandler('oembed:getCacheStats', mockEvent);

      expect(result).toEqual(stats);
    });
  });

  describe('oembed:getFavicon', () => {
    it('returns favicon data URL for domain', async () => {
      mockOEmbedService.getFavicon.mockResolvedValue('data:image/png;base64,abc');

      const result = await invokeHandler('oembed:getFavicon', mockEvent, 'example.com');

      expect(mockOEmbedService.getFavicon).toHaveBeenCalledWith('example.com');
      expect(result).toBe('data:image/png;base64,abc');
    });

    it('returns null when no favicon found', async () => {
      mockOEmbedService.getFavicon.mockResolvedValue(null);

      const result = await invokeHandler('oembed:getFavicon', mockEvent, 'unknown.com');

      expect(result).toBeNull();
    });
  });

  // =========================================================================
  // Registry handlers
  // =========================================================================

  describe('oembed:getRegistryStatus', () => {
    it('returns registry update status', async () => {
      const status = {
        lastCheck: Date.now(),
        storedHash: 'abc123',
        storedProviderCount: 100,
        currentProviderCount: 100,
        needsCheck: false,
      };
      mockOEmbedService.getRegistryUpdateStatus.mockResolvedValue(status);

      const result = await invokeHandler('oembed:getRegistryStatus', mockEvent);

      expect(result).toEqual(status);
    });
  });

  describe('oembed:checkRegistryUpdate', () => {
    it('checks for registry updates', async () => {
      const updateResult = { result: 'NO_CHANGE' as const };
      mockOEmbedService.checkForRegistryUpdate.mockResolvedValue(updateResult);

      const result = await invokeHandler('oembed:checkRegistryUpdate', mockEvent);

      expect(mockOEmbedService.checkForRegistryUpdate).toHaveBeenCalledWith(false);
      expect(result).toEqual(updateResult);
    });

    it('passes force=true when specified', async () => {
      mockOEmbedService.checkForRegistryUpdate.mockResolvedValue({ result: 'UPDATED' });

      await invokeHandler('oembed:checkRegistryUpdate', mockEvent, true);

      expect(mockOEmbedService.checkForRegistryUpdate).toHaveBeenCalledWith(true);
    });
  });

  // =========================================================================
  // Debug handlers
  // =========================================================================

  describe('oembed:debug:listFavicons', () => {
    it('returns list of cached favicons', async () => {
      const favicons = [{ domain: 'example.com', dataUrl: 'data:...', fetchedAt: 1000 }];
      mockOEmbedService.debugListFavicons.mockResolvedValue(favicons);

      const result = await invokeHandler('oembed:debug:listFavicons', mockEvent);

      expect(result).toEqual(favicons);
    });
  });

  describe('oembed:debug:listThumbnails', () => {
    it('returns list of cached thumbnails', async () => {
      const thumbnails = [
        { url: 'https://img.com/1.jpg', dataUrl: 'data:...', sizeBytes: 512, fetchedAt: 1000 },
      ];
      mockOEmbedService.debugListThumbnails.mockResolvedValue(thumbnails);

      const result = await invokeHandler('oembed:debug:listThumbnails', mockEvent);

      expect(result).toEqual(thumbnails);
    });
  });

  describe('oembed:debug:listFetchCache', () => {
    it('returns list of fetch cache entries', async () => {
      const entries = [{ url: 'https://example.com', rawJson: '{}', fetchedAt: 1000 }];
      mockOEmbedService.debugListFetchCache.mockResolvedValue(entries);

      const result = await invokeHandler('oembed:debug:listFetchCache', mockEvent);

      expect(result).toEqual(entries);
    });
  });

  describe('oembed:debug:deleteFavicon', () => {
    it('deletes favicon for domain', async () => {
      await invokeHandler('oembed:debug:deleteFavicon', mockEvent, 'example.com');

      expect(mockOEmbedService.debugDeleteFavicon).toHaveBeenCalledWith('example.com');
    });
  });

  describe('oembed:debug:deleteThumbnail', () => {
    it('deletes thumbnail for URL', async () => {
      await invokeHandler('oembed:debug:deleteThumbnail', mockEvent, 'https://img.com/1.jpg');

      expect(mockOEmbedService.debugDeleteThumbnail).toHaveBeenCalledWith('https://img.com/1.jpg');
    });
  });

  describe('oembed:debug:clearAllFavicons', () => {
    it('clears all cached favicons', async () => {
      await invokeHandler('oembed:debug:clearAllFavicons', mockEvent);

      expect(mockOEmbedService.debugClearAllFavicons).toHaveBeenCalled();
    });
  });

  describe('oembed:debug:clearAllThumbnails', () => {
    it('clears all cached thumbnails', async () => {
      await invokeHandler('oembed:debug:clearAllThumbnails', mockEvent);

      expect(mockOEmbedService.debugClearAllThumbnails).toHaveBeenCalled();
    });
  });
});
