/**
 * @jest-environment node
 *
 * Tests that /instance/open-file respects E2E_HEADLESS=1 by not calling
 * app.focus({ steal: true }), target.show(), or target.focus() — preventing
 * playwright e2e test workers from stealing OS focus during test runs.
 */

// Must appear before any imports that transitively import electron.
const mockAppFocus = jest.fn();
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0', focus: mockAppFocus },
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
import type { BrowserWindow } from 'electron';
import { testSocketPath } from './test-socket-path';

function makeMockWindow(): BrowserWindow & {
  show: jest.Mock;
  focus: jest.Mock;
  isDestroyed: jest.Mock;
  webContents: { send: jest.Mock };
} {
  return {
    isDestroyed: jest.fn().mockReturnValue(false),
    show: jest.fn(),
    focus: jest.fn(),
    webContents: { send: jest.fn() },
  } as unknown as ReturnType<typeof makeMockWindow>;
}

function buildMockContext(): HandlerContext {
  return {
    database: {},
    crdtManager: {},
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;
}

describe('/instance/open-file — E2E_HEADLESS guard', () => {
  let server: FastifyInstance;
  let mockWindow: ReturnType<typeof makeMockWindow>;
  let savedE2EHeadless: string | undefined;

  beforeEach(async () => {
    savedE2EHeadless = process.env['E2E_HEADLESS'];
    delete process.env['E2E_HEADLESS'];
    mockHeadless = false;

    const socketPath = testSocketPath(`open-file-headless-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();

    mockWindow = makeMockWindow();
    setCLIServerOpenFileTarget(() => mockWindow);
    setCLIServerContext(buildMockContext());
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
    if (savedE2EHeadless !== undefined) {
      process.env['E2E_HEADLESS'] = savedE2EHeadless;
    } else {
      delete process.env['E2E_HEADLESS'];
    }
  });

  describe('without E2E_HEADLESS (normal mode)', () => {
    it('calls app.focus({ steal: true })', async () => {
      const res = await server.inject({
        method: 'POST',
        url: '/instance/open-file',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ filePath: '/Users/drew/notes/test.md' }),
      });

      expect(res.statusCode).toBe(200);
      expect(mockAppFocus).toHaveBeenCalledWith({ steal: true });
    });

    it('shows and focuses the target window', async () => {
      await server.inject({
        method: 'POST',
        url: '/instance/open-file',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ filePath: '/Users/drew/notes/test.md' }),
      });

      expect(mockWindow.show).toHaveBeenCalled();
      expect(mockWindow.focus).toHaveBeenCalled();
    });
  });

  describe('in a headless test run', () => {
    beforeEach(() => {
      mockHeadless = true;
    });

    it('does NOT call app.focus', async () => {
      const res = await server.inject({
        method: 'POST',
        url: '/instance/open-file',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ filePath: '/Users/drew/notes/test.md' }),
      });

      expect(res.statusCode).toBe(200);
      expect(mockAppFocus).not.toHaveBeenCalled();
    });

    it('does NOT show or focus the window', async () => {
      await server.inject({
        method: 'POST',
        url: '/instance/open-file',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ filePath: '/Users/drew/notes/test.md' }),
      });

      expect(mockWindow.show).not.toHaveBeenCalled();
      expect(mockWindow.focus).not.toHaveBeenCalled();
    });

    it('still delivers the import:openFile IPC message to the renderer', async () => {
      await server.inject({
        method: 'POST',
        url: '/instance/open-file',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ filePath: '/Users/drew/notes/test.md' }),
      });

      expect(mockWindow.webContents.send).toHaveBeenCalledWith(
        'import:openFile',
        '/Users/drew/notes/test.md'
      );
    });
  });
});
