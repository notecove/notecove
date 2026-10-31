/**
 * @jest-environment node
 *
 * Tests for POST /instance/open-file endpoint.
 *
 * Covers:
 * - 503 when handler context not ready
 * - 400 when filePath missing or empty
 * - 200 + sends import:openFile to the target main window (no auth required)
 * - Creates a new window when no main window is available
 * - Skips destroyed target windows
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
    getFocusedWindow: jest.fn(),
  },
}));

// Jest runs with NODE_ENV=test (the CLI server's test auth needs it), and the real helper treats
// that as headless. Drive the headless decision explicitly; the helper itself is covered in
// headless.test.ts.
let mockHeadless = false;
jest.mock('../../headless', () => ({
  isHeadlessTestRun: () => mockHeadless,
  isHeadlessDaemon: () => false,
}));

import { createCLIServer, setCLIServerContext, setCLIServerOpenFileTarget } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const { app: mockApp } = jest.requireMock<{
  app: { focus: jest.Mock };
}>('electron');

function makeMockWin(destroyed = false) {
  return {
    isDestroyed: jest.fn().mockReturnValue(destroyed),
    show: jest.fn(),
    focus: jest.fn(),
    webContents: {
      send: jest.fn(),
      isDestroyed: jest.fn().mockReturnValue(false),
    },
  };
}

function buildMockContext(overrides?: Partial<HandlerContext>) {
  const broadcastToAll = jest.fn();
  const createWindow = jest.fn();
  const ctx = {
    database: {},
    crdtManager: {},
    broadcastToAll,
    createWindow,
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
    createWindowFn: jest.fn(),
    ...overrides,
  } as unknown as HandlerContext;
  return { ctx, broadcastToAll, createWindow };
}

describe('POST /instance/open-file', () => {
  let server: FastifyInstance;
  let targetWin: ReturnType<typeof makeMockWin>;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    mockHeadless = false;
    targetWin = makeMockWin();
    setCLIServerOpenFileTarget(() => targetWin as never);
    const socketPath = testSocketPath(`instance-open-file-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    setCLIServerOpenFileTarget(() => null);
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

  it('returns 200 and sends import:openFile to target window without any auth header', async () => {
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/instance/open-file',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ filePath: '/Users/drew/x.md' }),
    });

    expect(res.statusCode).toBe(200);
    expect(targetWin.webContents.send).toHaveBeenCalledWith('import:openFile', '/Users/drew/x.md');
  });

  it('focuses the app and the target window on success', async () => {
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    await server.inject({
      method: 'POST',
      url: '/instance/open-file',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ filePath: '/Users/drew/x.md' }),
    });

    expect(mockApp.focus).toHaveBeenCalledWith({ steal: true });
    expect(targetWin.show).toHaveBeenCalled();
    expect(targetWin.focus).toHaveBeenCalled();
  });

  it('creates a new window when no target main window is available', async () => {
    const newWin = makeMockWin();
    const { ctx, createWindow } = buildMockContext();
    createWindow.mockReturnValue(newWin);
    setCLIServerContext(ctx);
    setCLIServerOpenFileTarget(() => null);

    const res = await server.inject({
      method: 'POST',
      url: '/instance/open-file',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ filePath: '/Users/drew/x.md' }),
    });

    expect(res.statusCode).toBe(200);
    expect(createWindow).toHaveBeenCalled();
    expect(newWin.webContents.send).toHaveBeenCalledWith('import:openFile', '/Users/drew/x.md');
  });

  it('skips destroyed target window', async () => {
    const destroyedWin = makeMockWin(true);
    setCLIServerOpenFileTarget(() => destroyedWin as never);

    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    await server.inject({
      method: 'POST',
      url: '/instance/open-file',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ filePath: '/Users/drew/x.md' }),
    });

    expect(destroyedWin.show).not.toHaveBeenCalled();
    expect(destroyedWin.webContents.send).not.toHaveBeenCalled();
  });
});
