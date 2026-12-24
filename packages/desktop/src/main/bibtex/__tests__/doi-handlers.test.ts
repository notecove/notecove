/**
 * Tests for DOI IPC handler
 *
 * Tests that doi:lookup invokes the CrossRef service and returns its result.
 */

import type { HandlerContext } from '../../ipc/handlers/types';

jest.mock('electron', () => ({
  ipcMain: { handle: jest.fn(), removeHandler: jest.fn() },
}));

// Mock the crossref service so tests don't hit the network
jest.mock('../crossref-service', () => ({
  lookupDOI: jest.fn(),
}));

import { ipcMain } from 'electron';
import { lookupDOI } from '../crossref-service';
import {
  registerBibtexHandlers,
  unregisterBibtexHandlers,
} from '../../ipc/handlers/bibtex-handlers';
import type { CrossRefResult } from '../crossref-service';

const SAMPLE_RESULT: CrossRefResult = {
  doi: '10.1038/nature12373',
  title: 'The genomic landscape of HeLa',
  authors: ['Jonathan N. Adey'],
  year: 2013,
  journal: 'Nature',
  abstract: 'Abstract text.',
  url: 'https://doi.org/10.1038/nature12373',
  type: 'article',
  suggestedCitekey: 'adey2013',
};

function createMockContext(): HandlerContext {
  return {
    database: { getAdapter: jest.fn().mockReturnValue({ get: jest.fn(), exec: jest.fn() }) },
    crdtManager: {},
    storageManager: {},
    broadcastToAll: jest.fn(),
    configManager: {},
    diagnosticsManager: {},
    profileId: 'test-profile',
    createWindow: jest.fn(),
    discoverImageAcrossSDs: jest.fn(),
    bibTeXWatcher: {
      updateWatcher: jest.fn(),
      triggerExport: jest.fn(),
      startAll: jest.fn().mockResolvedValue(undefined),
      stopAll: jest.fn().mockReturnValue(undefined),
    },
    openedEventDebouncer: { shouldEmit: jest.fn().mockReturnValue(true), clear: jest.fn() },
    eventBus: { on: jest.fn(), emit: jest.fn() } as never,
  } as unknown as HandlerContext;
}

function getRegisteredHandler(channel: string): (...args: unknown[]) => Promise<unknown> {
  const calls = (ipcMain.handle as jest.Mock).mock.calls;
  const match = calls.find((c: unknown[]) => c[0] === channel);
  if (!match) throw new Error(`No handler for channel: ${channel}`);
  return match[1] as (...args: unknown[]) => Promise<unknown>;
}

describe('doi:lookup handler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('registers doi:lookup channel', () => {
    const ctx = createMockContext();
    registerBibtexHandlers(ctx);
    expect(ipcMain.handle).toHaveBeenCalledWith('doi:lookup', expect.any(Function));
  });

  it('unregisters doi:lookup channel', () => {
    unregisterBibtexHandlers();
    expect(ipcMain.removeHandler).toHaveBeenCalledWith('doi:lookup');
  });

  it('returns CrossRefResult from lookupDOI', async () => {
    (lookupDOI as jest.Mock).mockResolvedValue(SAMPLE_RESULT);
    const ctx = createMockContext();
    registerBibtexHandlers(ctx);

    const handler = getRegisteredHandler('doi:lookup');
    const result = await handler({}, '10.1038/nature12373');

    expect(lookupDOI).toHaveBeenCalledWith('10.1038/nature12373');
    expect(result).toEqual(SAMPLE_RESULT);
  });

  it('returns null when DOI is not found', async () => {
    (lookupDOI as jest.Mock).mockResolvedValue(null);
    const ctx = createMockContext();
    registerBibtexHandlers(ctx);

    const handler = getRegisteredHandler('doi:lookup');
    const result = await handler({}, '10.9999/doesnotexist');

    expect(result).toBeNull();
  });
});
