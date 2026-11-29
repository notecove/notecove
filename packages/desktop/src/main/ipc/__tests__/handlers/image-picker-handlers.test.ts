/**
 * Image Picker Handlers Tests
 *
 * Tests for image pick, download, clipboard, save-as, open-external, and copy-to-SD handlers.
 * Heavy Electron API mocking (dialog, clipboard, net, shell, nativeImage).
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

const mockShowOpenDialog = jest.fn();
const mockShowSaveDialog = jest.fn();
const mockOpenPath = jest.fn().mockResolvedValue('');
const mockClipboardWrite = jest.fn();
const mockCreateFromBuffer = jest.fn();
const mockNetRequest = jest.fn();

/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('../../../storage/sd-file-system', () => ({
  getSdFileSystem: () => require('../../../__tests__/helpers/sd-fs-over-fs').sdFsOverFs(),
  getSdKeyRegistry: () => ({ resolve: () => null }),
}));

jest.mock('electron', () => ({
  ipcMain: require('./test-utils').createMockIpcMain(),
  BrowserWindow: {
    getAllWindows: jest.fn(() => []),
  },
  app: {
    getPath: jest.fn((name: string) => `/mock/${name}`),
  },
  dialog: {
    showOpenDialog: (...args: unknown[]) => mockShowOpenDialog(...args),
    showSaveDialog: (...args: unknown[]) => mockShowSaveDialog(...args),
  },
  shell: {
    openPath: (...args: unknown[]) => mockOpenPath(...args),
  },
  clipboard: {
    write: (...args: unknown[]) => mockClipboardWrite(...args),
  },
  ClipboardItem: class MockClipboardItem {
    items: Record<string, unknown>;
    constructor(items: Record<string, unknown>) {
      this.items = items;
    }
  },
  nativeImage: {
    createFromBuffer: (...args: unknown[]) => mockCreateFromBuffer(...args),
  },
  net: {
    request: (...args: unknown[]) => mockNetRequest(...args),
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

const mockFsReadFile = jest.fn();
const mockFsCopyFile = jest.fn();
const mockFsWriteFile = jest.fn();
const mockFsReaddir = jest.fn();
const mockFsAccess = jest.fn();

jest.mock('fs/promises', () => ({
  readFile: (...args: unknown[]) => mockFsReadFile(...args),
  readdir: (...args: unknown[]) => mockFsReaddir(...args),
  writeFile: (...args: unknown[]) => mockFsWriteFile(...args),
  copyFile: (...args: unknown[]) => mockFsCopyFile(...args),
  access: (...args: unknown[]) => mockFsAccess(...args),
  unlink: jest.fn().mockResolvedValue(undefined),
  mkdir: jest.fn().mockResolvedValue(undefined),
}));

// Mock ImageStorage
const mockSaveImage = jest.fn();
const mockInitializeMediaDir = jest.fn().mockResolvedValue(undefined);

jest.mock('@notecove/shared', () => {
  const actual = jest.requireActual('@notecove/shared');
  return {
    ...actual,
    ImageStorage: jest.fn().mockImplementation(() => ({
      saveImage: mockSaveImage,
      initializeMediaDir: mockInitializeMediaDir,
    })),
    SyncDirectoryStructure: jest.fn().mockImplementation(() => ({})),
  };
});

jest.mock('../../../storage/node-fs-adapter', () => ({
  NodeFileSystemAdapter: jest.fn().mockImplementation(() => ({})),
}));

jest.mock('../../../oembed', () => ({
  OEmbedService: jest.fn().mockImplementation(() => ({})),
}));

jest.mock('../../../database/oembed-repository', () => ({
  OEmbedRepository: jest.fn().mockImplementation(() => ({})),
}));

import { IPCHandlers } from '../../handlers';
import * as nodePath from 'path';

/** Converts a POSIX-style literal to the host path format (a no-op on macOS/Linux). */
const nativePath = (p: string): string => nodePath.normalize(p);

describe('Image Picker Handlers', () => {
  let handlers: IPCHandlers;
  let mocks: AllMocks;
  const mockEvent = createMockEvent();

  beforeEach(async () => {
    resetUuidCounter();
    jest.clearAllMocks();

    mocks = createAllMocks();
    mocks.database.getStorageDir.mockResolvedValue({
      id: 'sd-1',
      path: '/mock/sd',
      name: 'Test SD',
    });

    const realMocks = castMocksToReal(mocks);
    handlers = new IPCHandlers(buildHandlerDeps(realMocks));
  });

  afterEach(() => {
    handlers.destroy();
    clearHandlerRegistry();
  });

  describe('image:pickAndSave', () => {
    it('returns empty array when dialog is canceled', async () => {
      mockShowOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] });

      const result = await invokeHandler('image:pickAndSave', mockEvent, 'sd-1');

      expect(result).toEqual([]);
    });

    it('saves selected images and returns IDs', async () => {
      mockShowOpenDialog.mockResolvedValue({
        canceled: false,
        filePaths: ['/tmp/photo.png'],
      });
      mockFsReadFile.mockResolvedValue(Buffer.from('fake-image-data'));
      mockSaveImage.mockResolvedValue({ imageId: 'img-123', filename: 'img-123.png' });
      mocks.database.getImage!.mockResolvedValue(null); // Not a duplicate

      const result = await invokeHandler<string[]>('image:pickAndSave', mockEvent, 'sd-1');

      expect(result).toEqual(['img-123']);
      expect(mocks.database.upsertImage).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'img-123', sdId: 'sd-1', mimeType: 'image/png' })
      );
    });

    it('deduplicates when image already exists in database', async () => {
      mockShowOpenDialog.mockResolvedValue({
        canceled: false,
        filePaths: ['/tmp/photo.png'],
      });
      mockFsReadFile.mockResolvedValue(Buffer.from('data'));
      mockSaveImage.mockResolvedValue({ imageId: 'img-dup', filename: 'img-dup.png' });
      mocks.database.getImage!.mockResolvedValue({ id: 'img-dup', sdId: 'sd-1' }); // Already exists

      const result = await invokeHandler<string[]>('image:pickAndSave', mockEvent, 'sd-1');

      expect(result).toEqual(['img-dup']);
      // Should NOT insert a new record
      expect(mocks.database.upsertImage).not.toHaveBeenCalled();
    });

    it('throws when storage directory not found', async () => {
      mocks.database.getStorageDir.mockResolvedValue(null);

      await expect(invokeHandler('image:pickAndSave', mockEvent, 'nonexistent')).rejects.toThrow(
        'Storage directory not found'
      );
    });
  });

  describe('image:downloadAndSave', () => {
    it('downloads from file:// URL and saves', async () => {
      mockFsReadFile.mockResolvedValue(Buffer.from('local-image'));
      mockSaveImage.mockResolvedValue({ imageId: 'img-local', filename: 'img-local.png' });
      mocks.database.getImage!.mockResolvedValue(null);

      const result = await invokeHandler(
        'image:downloadAndSave',
        mockEvent,
        'sd-1',
        'file:///tmp/photo.png'
      );

      expect(result).toBe('img-local');
      expect(mockFsReadFile).toHaveBeenCalledWith('/tmp/photo.png');
    });

    it('throws on unsupported MIME type', async () => {
      mockFsReadFile.mockResolvedValue(Buffer.from('data'));

      await expect(
        invokeHandler('image:downloadAndSave', mockEvent, 'sd-1', 'file:///tmp/doc.pdf')
      ).rejects.toThrow('Unsupported image type');
    });
  });

  describe('image:copyToClipboard', () => {
    it('copies image to clipboard', async () => {
      mocks.database.getImage!.mockResolvedValue({
        id: 'img-1',
        filename: 'img-1.png',
        sdId: 'sd-1',
      });
      const pngBytes = Buffer.from([1, 2, 3]);
      const mockImg = {
        isEmpty: jest.fn().mockReturnValue(false),
        toPNG: jest.fn().mockReturnValue(pngBytes),
      };
      mockCreateFromBuffer.mockReturnValue(mockImg);

      await invokeHandler('image:copyToClipboard', mockEvent, 'sd-1', 'img-1');

      expect(mockCreateFromBuffer).toHaveBeenCalledWith(expect.any(Buffer));
      expect(mockClipboardWrite).toHaveBeenCalledTimes(1);
      const [clipboardItems] = mockClipboardWrite.mock.calls[0] as [
        { items: Record<string, unknown> }[],
      ];
      expect(clipboardItems[0]?.items['image/png']).toBeInstanceOf(Blob);
    });

    it('throws when image not found in database', async () => {
      mocks.database.getImage!.mockResolvedValue(null);

      await expect(
        invokeHandler('image:copyToClipboard', mockEvent, 'sd-1', 'nonexistent')
      ).rejects.toThrow('Image not found');
    });

    it('throws when nativeImage is empty', async () => {
      mocks.database.getImage!.mockResolvedValue({ id: 'img-1', filename: 'img-1.png' });
      mockCreateFromBuffer.mockReturnValue({ isEmpty: jest.fn().mockReturnValue(true) });

      await expect(
        invokeHandler('image:copyToClipboard', mockEvent, 'sd-1', 'img-1')
      ).rejects.toThrow('Failed to load image');
    });
  });

  describe('image:saveAs', () => {
    it('copies image to user-selected location', async () => {
      mocks.database.getImage!.mockResolvedValue({ id: 'img-1', filename: 'img-1.png' });
      mockShowSaveDialog.mockResolvedValue({ canceled: false, filePath: '/home/user/photo.png' });
      const bytes = Buffer.from('sd-image');
      mockFsReadFile.mockResolvedValue(bytes);
      mockFsWriteFile.mockResolvedValue(undefined);

      const result = await invokeHandler('image:saveAs', mockEvent, 'sd-1', 'img-1');

      expect(result).toBe('/home/user/photo.png');
      // Read through the SD adapter (decrypts), written plain to the user's location
      expect(mockFsReadFile).toHaveBeenCalledWith(nativePath('/mock/sd/media/img-1.png'));
      expect(mockFsWriteFile).toHaveBeenCalledWith('/home/user/photo.png', bytes);
    });

    it('returns null when dialog is canceled', async () => {
      mocks.database.getImage!.mockResolvedValue({ id: 'img-1', filename: 'img-1.png' });
      mockShowSaveDialog.mockResolvedValue({ canceled: true });

      const result = await invokeHandler('image:saveAs', mockEvent, 'sd-1', 'img-1');

      expect(result).toBeNull();
    });
  });

  describe('image:openExternal', () => {
    it('opens image in default application', async () => {
      mocks.database.getImage!.mockResolvedValue({ id: 'img-1', filename: 'img-1.png' });
      mockFsAccess.mockResolvedValue(undefined);

      await invokeHandler('image:openExternal', mockEvent, 'sd-1', 'img-1');

      expect(mockOpenPath).toHaveBeenCalledWith(nativePath('/mock/sd/media/img-1.png'));
    });

    it('throws when file does not exist on disk', async () => {
      mocks.database.getImage!.mockResolvedValue({ id: 'img-1', filename: 'img-1.png' });
      mockFsAccess.mockRejectedValue(new Error('ENOENT'));

      await expect(invokeHandler('image:openExternal', mockEvent, 'sd-1', 'img-1')).rejects.toThrow(
        'Image file not found'
      );
    });
  });

  describe('image:copyToSD', () => {
    it('copies image between storage directories', async () => {
      mocks.database.getStorageDir
        .mockResolvedValueOnce({ id: 'sd-1', path: '/mock/sd1', name: 'SD1' })
        .mockResolvedValueOnce({ id: 'sd-2', path: '/mock/sd2', name: 'SD2' });
      mocks.database.getImage!.mockResolvedValue({
        id: 'img-1',
        mimeType: 'image/png',
        width: 100,
        height: 100,
      });
      mockFsReaddir.mockResolvedValue(['img-1.png']);
      mockFsReadFile.mockResolvedValue(Buffer.from('image-data'));
      mockFsWriteFile.mockResolvedValue(undefined);

      const result = await invokeHandler<any>('image:copyToSD', mockEvent, 'sd-1', 'sd-2', 'img-1');

      expect(result.success).toBe(true);
      expect(result.imageId).toBe('img-1');
      expect(mocks.database.upsertImage).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'img-1', sdId: 'sd-2' })
      );
    });

    it('returns alreadyExists when image is already in target SD', async () => {
      mocks.database.getStorageDir.mockResolvedValue({
        id: 'sd-2',
        path: '/mock/sd2',
        name: 'SD2',
      });
      mocks.database.getImage!.mockResolvedValue({ id: 'img-1', sdId: 'sd-2' }); // Already in target

      const result = await invokeHandler<any>('image:copyToSD', mockEvent, 'sd-1', 'sd-2', 'img-1');

      expect(result.success).toBe(true);
      expect(result.alreadyExists).toBe(true);
    });

    it('returns error when source image not found on disk', async () => {
      mocks.database.getStorageDir
        .mockResolvedValueOnce({ id: 'sd-1', path: '/mock/sd1', name: 'SD1' })
        .mockResolvedValueOnce({ id: 'sd-2', path: '/mock/sd2', name: 'SD2' });
      mocks.database.getImage!.mockResolvedValue(null);
      mockFsReaddir.mockResolvedValue([]); // No matching files

      const result = await invokeHandler<any>('image:copyToSD', mockEvent, 'sd-1', 'sd-2', 'img-1');

      expect(result.success).toBe(false);
      expect(result.error).toBe('Source image not found');
    });

    it('throws when source SD not found', async () => {
      mocks.database.getStorageDir.mockResolvedValue(null);

      await expect(
        invokeHandler('image:copyToSD', mockEvent, 'nonexistent', 'sd-2', 'img-1')
      ).rejects.toThrow('Source storage directory not found');
    });
  });
});
