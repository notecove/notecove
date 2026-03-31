/**
 * @jest-environment node
 *
 * Tests for POST /instance/open-file endpoint.
 *
 * Covers:
 * - 503 when handler context not ready
 * - 400 when filePath missing or empty
 * - 200 + broadcasts import:openFile + focuses windows (no auth required)
 * - Skips destroyed windows when focusing
 */

// Mock electron before any imports
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: {
    getVersion: () => '0.3.0',
    focus: jest.fn(),
  },
  BrowserWindow: {
    getAllWindows: jest.fn(),
  },
}));

import { createCLIServer, setCLIServerContext } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';

const { app: mockApp, BrowserWindow: MockBrowserWindow } = jest.requireMock<{
  app: { focus: jest.Mock };
  BrowserWindow: { getAllWindows: jest.Mock };
}>('electron');

function makeMockWin(destroyed = false) {
  return {
    isDestroyed: jest.fn().mockReturnValue(destroyed),
    show: jest.fn(),
    focus: jest.fn(),
  };
}

function buildMockContext() {
  const broadcastToAll = jest.fn();
  const ctx = {
    database: {},
    crdtManager: {},
    broadcastToAll,
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
    createWindowFn: jest.fn(),
  } as unknown as HandlerContext;
  return { ctx, broadcastToAll };
}

describe('POST /instance/open-file', () => {
  let server: FastifyInstance;
  let mockWin: ReturnType<typeof makeMockWin>;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    mockWin = makeMockWin();
    MockBrowserWindow.getAllWindows.mockReturnValue([mockWin]);
    const socketPath = `/tmp/test-instance-open-file-${Date.now()}.sock`;
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('returns 503 when context not ready', async () => {
    // No setCLIServerContext call — context is null
    const res = await server.inject({
      method: 'POST',
      url: '/instance/open-file',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ filePath: '/tmp/x.md' }),
    });
    expect(res.statusCode).toBe(503);
  });

  it('returns 400 when filePath is missing', async () => {
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/instance/open-file',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 when filePath is empty string', async () => {
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/instance/open-file',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ filePath: '' }),
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 200 and broadcasts import:openFile without any auth header', async () => {
    const { ctx, broadcastToAll } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/instance/open-file',
      // Intentionally no Authorization header
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ filePath: '/Users/drew/x.md' }),
    });

    expect(res.statusCode).toBe(200);
    expect(broadcastToAll).toHaveBeenCalledWith('import:openFile', '/Users/drew/x.md');
  });

  it('focuses the app and each non-destroyed window on success', async () => {
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    await server.inject({
      method: 'POST',
      url: '/instance/open-file',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ filePath: '/Users/drew/x.md' }),
    });

    expect(mockApp.focus).toHaveBeenCalledWith({ steal: true });
    expect(mockWin.show).toHaveBeenCalled();
    expect(mockWin.focus).toHaveBeenCalled();
  });

  it('skips destroyed windows when focusing', async () => {
    const destroyedWin = makeMockWin(true);
    MockBrowserWindow.getAllWindows.mockReturnValueOnce([destroyedWin]);

    const { ctx, broadcastToAll } = buildMockContext();
    setCLIServerContext(ctx);

    await server.inject({
      method: 'POST',
      url: '/instance/open-file',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ filePath: '/Users/drew/x.md' }),
    });

    expect(destroyedWin.show).not.toHaveBeenCalled();
    expect(destroyedWin.focus).not.toHaveBeenCalled();
    // Still broadcasts even with no live windows
    expect(broadcastToAll).toHaveBeenCalledWith('import:openFile', '/Users/drew/x.md');
  });
});
