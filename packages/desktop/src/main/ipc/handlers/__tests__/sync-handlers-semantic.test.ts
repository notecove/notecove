/**
 * Tests for semanticSearchEnabled feature flag handling in appState:set
 *
 * When semanticSearchEnabled is toggled to 'true', a background indexing run
 * should kick off to catch any notes that are missing embeddings.
 */

import type { HandlerContext } from '../types';

// Mock electron before importing handlers
jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
    removeHandler: jest.fn(),
  },
  BrowserWindow: {
    getAllWindows: jest.fn().mockReturnValue([]),
  },
  dialog: {},
}));

// Mock sd-embedding-utils
jest.mock('../../../sd-embedding-utils', () => ({
  indexNotesWithMissingEmbeddings: jest.fn().mockResolvedValue(undefined),
}));

import { registerSyncHandlers } from '../sync-handlers';
import { ipcMain } from 'electron';
import { indexNotesWithMissingEmbeddings } from '../../../sd-embedding-utils';

const mockIpcMain = ipcMain as jest.Mocked<typeof ipcMain>;
const mockIndexNotesWithMissingEmbeddings = indexNotesWithMissingEmbeddings as jest.MockedFunction<
  typeof indexNotesWithMissingEmbeddings
>;

function createMockDatabase(previousValue: string | null = null) {
  return {
    getState: jest.fn().mockResolvedValue(previousValue),
    setState: jest.fn().mockResolvedValue(undefined),
  };
}

function createMockEmbeddingIndexer() {
  return {
    indexNote: jest.fn().mockResolvedValue(undefined),
  };
}

function getHandler(ctx: HandlerContext, channel: string) {
  registerSyncHandlers(ctx);
  const calls = (mockIpcMain.handle as jest.Mock).mock.calls as [
    string,
    (...args: unknown[]) => unknown,
  ][];
  const call = calls.find(([ch]) => ch === channel);
  if (!call) throw new Error(`Handler not registered: ${channel}`);
  return call[1];
}

describe('appState:set — semanticSearchEnabled feature flag', () => {
  let mockDatabase: ReturnType<typeof createMockDatabase>;
  let mockEmbeddingIndexer: ReturnType<typeof createMockEmbeddingIndexer>;
  let mockContext: HandlerContext;

  beforeEach(() => {
    jest.clearAllMocks();
    mockDatabase = createMockDatabase();
    mockEmbeddingIndexer = createMockEmbeddingIndexer();
    mockContext = {
      database: mockDatabase,
      broadcastToAll: jest.fn(),
      embeddingIndexer: mockEmbeddingIndexer,
    } as unknown as HandlerContext;
  });

  it('triggers indexNotesWithMissingEmbeddings when semanticSearchEnabled is set to true', async () => {
    // Previous value was not 'true'
    mockDatabase.getState.mockResolvedValue(null);

    const handler = getHandler(mockContext, 'appState:set');
    await handler({} as Electron.IpcMainInvokeEvent, 'semanticSearchEnabled', 'true');

    // Wait for the fire-and-forget promise to settle
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(mockIndexNotesWithMissingEmbeddings).toHaveBeenCalledWith(
      mockDatabase,
      mockEmbeddingIndexer
    );
  });

  it('does NOT trigger indexNotesWithMissingEmbeddings when value is already true', async () => {
    // Previous value was already 'true'
    mockDatabase.getState.mockResolvedValue('true');

    const handler = getHandler(mockContext, 'appState:set');
    await handler({} as Electron.IpcMainInvokeEvent, 'semanticSearchEnabled', 'true');

    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(mockIndexNotesWithMissingEmbeddings).not.toHaveBeenCalled();
  });

  it('does NOT trigger indexNotesWithMissingEmbeddings when value is set to false', async () => {
    mockDatabase.getState.mockResolvedValue('true');

    const handler = getHandler(mockContext, 'appState:set');
    await handler({} as Electron.IpcMainInvokeEvent, 'semanticSearchEnabled', 'false');

    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(mockIndexNotesWithMissingEmbeddings).not.toHaveBeenCalled();
  });

  it('does NOT trigger indexing when embeddingIndexer is not available', async () => {
    mockDatabase.getState.mockResolvedValue(null);
    mockContext = {
      database: mockDatabase,
      broadcastToAll: jest.fn(),
      // no embeddingIndexer
    } as unknown as HandlerContext;

    const handler = getHandler(mockContext, 'appState:set');
    await handler({} as Electron.IpcMainInvokeEvent, 'semanticSearchEnabled', 'true');

    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(mockIndexNotesWithMissingEmbeddings).not.toHaveBeenCalled();
  });

  it('does NOT trigger indexing for unrelated keys', async () => {
    mockDatabase.getState.mockResolvedValue(null);

    const handler = getHandler(mockContext, 'appState:set');
    await handler({} as Electron.IpcMainInvokeEvent, 'someOtherKey', 'true');

    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(mockIndexNotesWithMissingEmbeddings).not.toHaveBeenCalled();
  });
});
