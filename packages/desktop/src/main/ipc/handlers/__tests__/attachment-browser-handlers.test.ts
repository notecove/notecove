/**
 * Tests for the attachmentBrowser:search IPC handler
 */

import type { HandlerContext } from '../types';
import type { Database, AttachmentBrowseResult } from '@notecove/shared';

jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
    removeHandler: jest.fn(),
  },
  app: { focus: jest.fn() },
  dialog: { showSaveDialog: jest.fn() },
}));

const mockGenerator = {
  getThumbnailDataUrl: jest.fn(),
  generateThumbnailForSd: jest.fn(),
};
jest.mock('../image-handlers', () => ({
  getThumbnailGenerator: () => mockGenerator,
}));

jest.mock('../../../services/image-attachment-indexer', () => ({
  indexImageAttachments: jest.fn().mockResolvedValue(0),
}));

import { indexImageAttachments } from '../../../services/image-attachment-indexer';
import {
  registerAttachmentBrowserHandlers,
  unregisterAttachmentBrowserHandlers,
} from '../attachment-browser-handlers';
import { ipcMain, app, dialog } from 'electron';
import { mkdtemp, readFile, rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { MediaStorage, SyncDirectoryStructure } from '@notecove/shared';
import { NodeFileSystemAdapter } from '../../../storage/node-fs-adapter';

const mockIpcMain = ipcMain as jest.Mocked<typeof ipcMain>;

let mockDatabase: jest.Mocked<Pick<Database, 'browseAttachments' | 'getNote'>> & {
  getTaskRepository: jest.Mock;
};
let mockGetTask: jest.Mock;
let mockCreateWindow: jest.Mock;
let mockWindow: { focus: jest.Mock; isDestroyed: jest.Mock };
let mockContext: HandlerContext;

type SearchHandler = (event: null, query?: unknown) => Promise<AttachmentBrowseResult>;

function getSearchHandler(): SearchHandler {
  registerAttachmentBrowserHandlers(mockContext);
  const calls = (mockIpcMain.handle as jest.Mock).mock.calls as [
    string,
    (...args: unknown[]) => unknown,
  ][];
  const call = calls.find(([channel]) => channel === 'attachmentBrowser:search');
  if (!call) throw new Error('attachmentBrowser:search handler not registered');
  return call[1] as SearchHandler;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockGetTask = jest.fn().mockResolvedValue(null);
  mockWindow = { focus: jest.fn(), isDestroyed: jest.fn().mockReturnValue(false) };
  mockCreateWindow = jest.fn().mockReturnValue(mockWindow);
  mockDatabase = {
    browseAttachments: jest.fn().mockResolvedValue({ items: [], total: 0 }),
    getNote: jest.fn().mockResolvedValue(null),
    getTaskRepository: jest.fn().mockReturnValue({ getTask: mockGetTask }),
  };
  mockContext = {
    database: mockDatabase,
    createWindowFn: mockCreateWindow,
  } as unknown as HandlerContext;
  (indexImageAttachments as jest.Mock).mockReset().mockResolvedValue(0);
  delete process.env['E2E_HEADLESS'];
  // Jest sets NODE_ENV=test, which is itself a headless signal
  process.env['NODE_ENV'] = 'development';
});

afterAll(() => {
  process.env['NODE_ENV'] = 'test';
});

describe('attachmentBrowser registration', () => {
  it('registers exactly the search, openOwner, exportImage and getImageThumbnail handlers', () => {
    registerAttachmentBrowserHandlers(mockContext);
    expect(mockIpcMain.handle).toHaveBeenCalledTimes(4);
    expect(mockIpcMain.handle).toHaveBeenCalledWith(
      'attachmentBrowser:getImageThumbnail',
      expect.any(Function)
    );
    expect(mockIpcMain.handle).toHaveBeenCalledWith(
      'attachmentBrowser:exportImage',
      expect.any(Function)
    );
    expect(mockIpcMain.handle).toHaveBeenCalledWith(
      'attachmentBrowser:search',
      expect.any(Function)
    );
    expect(mockIpcMain.handle).toHaveBeenCalledWith(
      'attachmentBrowser:openOwner',
      expect.any(Function)
    );
  });

  it('unregisters all handlers', () => {
    unregisterAttachmentBrowserHandlers();
    expect(mockIpcMain.removeHandler).toHaveBeenCalledTimes(4);
    expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('attachmentBrowser:getImageThumbnail');
    expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('attachmentBrowser:exportImage');
    expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('attachmentBrowser:search');
    expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('attachmentBrowser:openOwner');
  });
});

describe('attachmentBrowser:search handler', () => {
  it('returns what the database returns (items carry sdName and ownerTitle)', async () => {
    const result: AttachmentBrowseResult = {
      total: 1,
      items: [
        {
          id: 'a1',
          sdId: 'sd-1',
          itemId: 'note-1',
          filename: 'photo.jpg',
          mimeType: 'image/jpeg',
          type: 'image',
          size: 10,
          created: 1,
          deletedAt: null,
          width: 1,
          height: 1,
          pageCount: null,
          pdfTitle: null,
          pdfAuthor: null,
          duration: null,
          codec: null,
          sdName: 'Work',
          ownerTitle: 'My Note',
          ownerType: 'note',
        },
      ],
    };
    mockDatabase.browseAttachments.mockResolvedValue(result);

    expect(await getSearchHandler()(null, {})).toEqual(result);
  });

  it('forwards valid query fields', async () => {
    await getSearchHandler()(null, {
      search: 'invoice',
      types: ['pdf', 'image'],
      sdId: 'sd-1',
      sortBy: 'size',
      sortDir: 'asc',
      limit: 25,
      offset: 50,
    });

    expect(mockDatabase.browseAttachments).toHaveBeenCalledWith({
      search: 'invoice',
      types: ['pdf', 'image'],
      sdId: 'sd-1',
      sortBy: 'size',
      sortDir: 'asc',
      limit: 25,
      offset: 50,
    });
  });

  it('applies a default page size when limit is omitted', async () => {
    await getSearchHandler()(null, {});
    expect(mockDatabase.browseAttachments).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 100, offset: 0 })
    );
  });

  it('works with no query argument at all', async () => {
    await getSearchHandler()(null, undefined);
    expect(mockDatabase.browseAttachments).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 100, offset: 0 })
    );
  });

  it('clamps limit to [1, 500] and offset to >= 0', async () => {
    const handler = getSearchHandler();
    await handler(null, { limit: 100000, offset: -5 });
    expect(mockDatabase.browseAttachments).toHaveBeenLastCalledWith(
      expect.objectContaining({ limit: 500, offset: 0 })
    );
    await handler(null, { limit: 0 });
    expect(mockDatabase.browseAttachments).toHaveBeenLastCalledWith(
      expect.objectContaining({ limit: 1 })
    );
  });

  it('drops unknown types, sort fields and directions rather than passing them to SQL', async () => {
    await getSearchHandler()(null, {
      types: ['pdf', 'bogus; DROP TABLE attachments'],
      sortBy: 'filename; DROP TABLE x',
      sortDir: 'sideways',
    });
    const arg = mockDatabase.browseAttachments.mock.calls[0]![0];
    expect(arg.types).toEqual(['pdf']);
    expect(arg.sortBy).toBeUndefined();
    expect(arg.sortDir).toBeUndefined();
  });

  it('ignores non-string search and non-array types', async () => {
    await getSearchHandler()(null, { search: 42, types: 'pdf', sdId: 7 });
    const arg = mockDatabase.browseAttachments.mock.calls[0]![0];
    expect(arg.search).toBeUndefined();
    expect(arg.types).toBeUndefined();
    expect(arg.sdId).toBeUndefined();
  });

  it('propagates database errors', async () => {
    mockDatabase.browseAttachments.mockRejectedValue(new Error('DB error'));
    await expect(getSearchHandler()(null, {})).rejects.toThrow('DB error');
  });
});

type OpenOwnerHandler = (
  event: null,
  itemId: unknown
) => Promise<{ success: boolean; error?: string }>;

function getOpenOwnerHandler(): OpenOwnerHandler {
  registerAttachmentBrowserHandlers(mockContext);
  const calls = (mockIpcMain.handle as jest.Mock).mock.calls as [
    string,
    (...args: unknown[]) => unknown,
  ][];
  const call = calls.find(([channel]) => channel === 'attachmentBrowser:openOwner');
  if (!call) throw new Error('attachmentBrowser:openOwner handler not registered');
  return call[1] as OpenOwnerHandler;
}

describe('attachmentBrowser:openOwner handler', () => {
  it('opens a task owner in a window routed by taskId and raises it', async () => {
    mockGetTask.mockResolvedValue({ noteId: 'task-1' });

    const result = await getOpenOwnerHandler()(null, 'task-1');

    expect(result).toEqual({ success: true });
    expect(mockCreateWindow).toHaveBeenCalledWith({ minimal: true, taskId: 'task-1' });
    expect(app.focus).toHaveBeenCalledWith({ steal: true });
    expect(mockWindow.focus).toHaveBeenCalled();
  });

  it('opens a note owner in a window routed by noteId', async () => {
    mockDatabase.getNote.mockResolvedValue({ id: 'note-1' } as never);

    const result = await getOpenOwnerHandler()(null, 'note-1');

    expect(result).toEqual({ success: true });
    expect(mockCreateWindow).toHaveBeenCalledWith({ minimal: true, noteId: 'note-1' });
  });

  it('prefers the task route when the id is both a task and a note row', async () => {
    mockGetTask.mockResolvedValue({ noteId: 'x' });
    mockDatabase.getNote.mockResolvedValue({ id: 'x' } as never);

    await getOpenOwnerHandler()(null, 'x');

    expect(mockCreateWindow).toHaveBeenCalledWith({ minimal: true, taskId: 'x' });
  });

  it('fails without opening a window when the owner does not exist', async () => {
    const result = await getOpenOwnerHandler()(null, 'ghost');

    expect(result.success).toBe(false);
    expect(mockCreateWindow).not.toHaveBeenCalled();
  });

  it('rejects a non-string or empty itemId', async () => {
    const handler = getOpenOwnerHandler();
    expect((await handler(null, null)).success).toBe(false);
    expect((await handler(null, '')).success).toBe(false);
    expect((await handler(null, 42)).success).toBe(false);
    expect(mockCreateWindow).not.toHaveBeenCalled();
  });

  it('fails gracefully when there is no window factory', async () => {
    mockContext = { database: mockDatabase } as unknown as HandlerContext;
    mockGetTask.mockResolvedValue({ noteId: 'task-1' });

    const result = await getOpenOwnerHandler()(null, 'task-1');

    expect(result.success).toBe(false);
  });

  it('does not steal focus under NODE_ENV=test alone', async () => {
    process.env['NODE_ENV'] = 'test';
    mockGetTask.mockResolvedValue({ noteId: 'task-1' });

    await getOpenOwnerHandler()(null, 'task-1');

    expect(mockCreateWindow).toHaveBeenCalled();
    expect(app.focus).not.toHaveBeenCalled();
    expect(mockWindow.focus).not.toHaveBeenCalled();
  });

  it('does not steal focus under E2E_HEADLESS', async () => {
    process.env['E2E_HEADLESS'] = '1';
    mockGetTask.mockResolvedValue({ noteId: 'task-1' });

    await getOpenOwnerHandler()(null, 'task-1');

    expect(mockCreateWindow).toHaveBeenCalled();
    expect(app.focus).not.toHaveBeenCalled();
    expect(mockWindow.focus).not.toHaveBeenCalled();
  });
});

describe('attachmentBrowser:search image indexing', () => {
  const indexMock = indexImageAttachments as jest.Mock;

  it('indexes images before the first search so they are listed', async () => {
    const order: string[] = [];
    indexMock.mockImplementation(async () => {
      order.push('index');
      return 1;
    });
    mockDatabase.browseAttachments.mockImplementation(() => {
      order.push('browse');
      return Promise.resolve({ items: [], total: 0 });
    });

    await getSearchHandler()(null, {});

    expect(order).toEqual(['index', 'browse']);
    expect(indexMock).toHaveBeenCalledWith(mockDatabase);
  });

  it('does not re-index on every query within the throttle window', async () => {
    const handler = getSearchHandler();
    await handler(null, {});
    await handler(null, { search: 'a' });
    await handler(null, { search: 'ab' });
    expect(indexMock).toHaveBeenCalledTimes(1);
  });

  it('does not index when loading further pages', async () => {
    const handler = getSearchHandler();
    await handler(null, { offset: 60 });
    expect(indexMock).not.toHaveBeenCalled();
  });

  it('re-indexes in the background after the throttle window, without delaying results', async () => {
    const now = jest.spyOn(Date, 'now');
    now.mockReturnValue(1_000_000);
    const handler = getSearchHandler();
    await handler(null, {});
    expect(indexMock).toHaveBeenCalledTimes(1);

    let finishIndex: () => void = () => undefined;
    indexMock.mockImplementation(
      () =>
        new Promise<number>((resolve) => {
          finishIndex = () => {
            resolve(0);
          };
        })
    );
    now.mockReturnValue(1_000_000 + 60_000);
    // Resolves even though indexing hasn't finished
    await handler(null, {});
    expect(indexMock).toHaveBeenCalledTimes(2);
    finishIndex();
    now.mockRestore();
  });

  it('still returns results when indexing fails', async () => {
    indexMock.mockRejectedValue(new Error('disk gone'));
    mockDatabase.browseAttachments.mockResolvedValue({ items: [], total: 0 });

    await expect(getSearchHandler()(null, {})).resolves.toEqual({ items: [], total: 0 });
  });
});

describe('attachmentBrowser:exportImage handler', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9, 8, 7]);
  const showSaveDialog = dialog.showSaveDialog as jest.Mock;
  let sdPath: string;
  let outDir: string;
  let attachmentId: string;

  type ExportHandler = (event: null, id: unknown) => Promise<string | null>;
  function getExportHandler(): ExportHandler {
    registerAttachmentBrowserHandlers(mockContext);
    const calls = (mockIpcMain.handle as jest.Mock).mock.calls as [
      string,
      (...args: unknown[]) => unknown,
    ][];
    const call = calls.find(([channel]) => channel === 'attachmentBrowser:exportImage');
    if (!call) throw new Error('attachmentBrowser:exportImage handler not registered');
    return call[1] as ExportHandler;
  }

  function imageRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      id: attachmentId,
      sdId: 'sd-1',
      itemId: 'note-1',
      filename: 'holiday.png',
      mimeType: 'image/png',
      type: 'image',
      deletedAt: null,
      ...overrides,
    };
  }

  beforeEach(async () => {
    sdPath = await mkdtemp(join(tmpdir(), 'nc-export-sd-'));
    outDir = await mkdtemp(join(tmpdir(), 'nc-export-out-'));
    const fsAdapter = new NodeFileSystemAdapter();
    const media = new MediaStorage(
      fsAdapter,
      new SyncDirectoryStructure(fsAdapter, { id: 'sd-1', path: sdPath, label: 'Work' })
    );
    const saved = await media.saveMedia('note', 'note-1', PNG, 'image/png', 'holiday.png');
    attachmentId = saved.attachmentId;

    Object.assign(mockDatabase, {
      getAttachment: jest.fn().mockImplementation(() => Promise.resolve(imageRow())),
      getStorageDir: jest.fn().mockResolvedValue({ id: 'sd-1', path: sdPath, name: 'Work' }),
    });
    showSaveDialog.mockReset();
  });

  afterEach(async () => {
    await rm(sdPath, { recursive: true, force: true });
    await rm(outDir, { recursive: true, force: true });
  });

  it('copies a media image to the chosen path, defaulting to the original filename', async () => {
    const dest = join(outDir, 'copy.png');
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: dest });

    const result = await getExportHandler()(null, attachmentId);

    expect(result).toBe(dest);
    expect(showSaveDialog).toHaveBeenCalledWith(
      expect.objectContaining({ defaultPath: 'holiday.png' })
    );
    expect(new Uint8Array(await readFile(dest))).toEqual(PNG);
  });

  it('returns null and writes nothing when the dialog is cancelled', async () => {
    showSaveDialog.mockResolvedValue({ canceled: true });
    expect(await getExportHandler()(null, attachmentId)).toBeNull();
  });

  it('finds images owned by tasks under the task media path', async () => {
    const fsAdapter = new NodeFileSystemAdapter();
    const media = new MediaStorage(
      fsAdapter,
      new SyncDirectoryStructure(fsAdapter, { id: 'sd-1', path: sdPath, label: 'Work' })
    );
    const saved = await media.saveMedia('task', 'task-1', PNG, 'image/png', 'shot.png');
    mockGetTask.mockResolvedValue({ noteId: 'task-1' });
    (mockDatabase as unknown as { getAttachment: jest.Mock }).getAttachment.mockResolvedValue(
      imageRow({ id: saved.attachmentId, itemId: 'task-1', filename: 'shot.png' })
    );
    const dest = join(outDir, 'shot.png');
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: dest });

    expect(await getExportHandler()(null, saved.attachmentId)).toBe(dest);
    expect(new Uint8Array(await readFile(dest))).toEqual(PNG);
  });

  it('rejects unknown, deleted, non-image and ownerless attachments', async () => {
    const getAttachment = (mockDatabase as unknown as { getAttachment: jest.Mock }).getAttachment;
    const handler = getExportHandler();

    getAttachment.mockResolvedValue(null);
    await expect(handler(null, 'nope')).rejects.toThrow();
    getAttachment.mockResolvedValue(imageRow({ deletedAt: 5 }));
    await expect(handler(null, attachmentId)).rejects.toThrow();
    getAttachment.mockResolvedValue(imageRow({ type: 'pdf' }));
    await expect(handler(null, attachmentId)).rejects.toThrow();
    getAttachment.mockResolvedValue(imageRow({ itemId: null }));
    await expect(handler(null, attachmentId)).rejects.toThrow();
    await expect(handler(null, 42)).rejects.toThrow();
    expect(showSaveDialog).not.toHaveBeenCalled();
  });

  it('rejects when the media file is missing on disk', async () => {
    (mockDatabase as unknown as { getAttachment: jest.Mock }).getAttachment.mockResolvedValue(
      imageRow({ id: 'gone-id' })
    );
    await expect(getExportHandler()(null, 'gone-id')).rejects.toThrow();
    expect(showSaveDialog).not.toHaveBeenCalled();
  });
});

describe('attachmentBrowser:getImageThumbnail handler', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9, 8, 7]);
  let sdPath: string;
  let attachmentId: string;

  type ThumbHandler = (event: null, id: unknown) => Promise<string | null>;
  function getThumbHandler(): ThumbHandler {
    registerAttachmentBrowserHandlers(mockContext);
    const calls = (mockIpcMain.handle as jest.Mock).mock.calls as [
      string,
      (...args: unknown[]) => unknown,
    ][];
    const call = calls.find(([channel]) => channel === 'attachmentBrowser:getImageThumbnail');
    if (!call) throw new Error('attachmentBrowser:getImageThumbnail handler not registered');
    return call[1] as ThumbHandler;
  }

  beforeEach(async () => {
    sdPath = await mkdtemp(join(tmpdir(), 'nc-thumb-sd-'));
    const fsAdapter = new NodeFileSystemAdapter();
    const media = new MediaStorage(
      fsAdapter,
      new SyncDirectoryStructure(fsAdapter, { id: 'sd-1', path: sdPath, label: 'Work' })
    );
    attachmentId = (await media.saveMedia('note', 'note-1', PNG, 'image/png', 'a.png'))
      .attachmentId;
    Object.assign(mockDatabase, {
      getAttachment: jest.fn().mockResolvedValue({
        id: attachmentId,
        sdId: 'sd-1',
        itemId: 'note-1',
        filename: 'a.png',
        mimeType: 'image/png',
        type: 'image',
        deletedAt: null,
      }),
      getStorageDir: jest.fn().mockResolvedValue({ id: 'sd-1', path: sdPath, name: 'Work' }),
    });
    mockGenerator.getThumbnailDataUrl.mockReset().mockResolvedValue(null);
    mockGenerator.generateThumbnailForSd.mockReset().mockResolvedValue({});
  });

  afterEach(async () => {
    await rm(sdPath, { recursive: true, force: true });
  });

  it('returns the cached thumbnail without regenerating', async () => {
    mockGenerator.getThumbnailDataUrl.mockResolvedValue('data:image/jpeg;base64,CACHED');

    expect(await getThumbHandler()(null, attachmentId)).toBe('data:image/jpeg;base64,CACHED');
    expect(mockGenerator.getThumbnailDataUrl).toHaveBeenCalledWith('sd-1', attachmentId);
    expect(mockGenerator.generateThumbnailForSd).not.toHaveBeenCalled();
  });

  it('generates a downscaled thumbnail from the media file on a cache miss', async () => {
    mockGenerator.getThumbnailDataUrl
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce('data:image/jpeg;base64,NEW');

    expect(await getThumbHandler()(null, attachmentId)).toBe('data:image/jpeg;base64,NEW');
    const [data, mime, sdId, id] = mockGenerator.generateThumbnailForSd.mock.calls[0] as [
      Buffer,
      string,
      string,
      string,
    ];
    expect(new Uint8Array(data)).toEqual(PNG);
    expect([mime, sdId, id]).toEqual(['image/png', 'sd-1', attachmentId]);
  });

  it('returns null when the image cannot be decoded', async () => {
    mockGenerator.generateThumbnailForSd.mockRejectedValue(new Error('unsupported'));
    expect(await getThumbHandler()(null, attachmentId)).toBeNull();
  });

  it('rejects unknown attachments and missing media files', async () => {
    const getAttachment = (mockDatabase as unknown as { getAttachment: jest.Mock }).getAttachment;
    const handler = getThumbHandler();
    getAttachment.mockResolvedValue(null);
    await expect(handler(null, 'nope')).rejects.toThrow();
    await expect(handler(null, 42)).rejects.toThrow();
    getAttachment.mockResolvedValue({
      id: 'gone',
      sdId: 'sd-1',
      itemId: 'note-1',
      filename: 'x.png',
      mimeType: 'image/png',
      type: 'image',
      deletedAt: null,
    });
    await expect(handler(null, 'gone')).rejects.toThrow();
    expect(mockGenerator.generateThumbnailForSd).not.toHaveBeenCalled();
  });
});
