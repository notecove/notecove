/**
 * @jest-environment node
 *
 * Tests that POST /cli/open brings NoteCove to the foreground: every branch
 * (note, explicit task, smart-routed task, folder) calls app.focus({ steal: true })
 * and focuses the window returned by createWindowFn. Under E2E_HEADLESS=1 neither
 * happens, so playwright workers don't steal OS focus.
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
jest.mock('../../headless', () => ({ isHeadlessTestRun: () => mockHeadless }));

import { createCLIServer, setCLIServerContext } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const ID = 'item-abc123';

type Branch = 'note' | 'task' | 'smartTask' | 'folder';

const BODIES: Record<Branch, Record<string, string>> = {
  note: { noteId: ID },
  task: { taskId: ID },
  smartTask: { noteId: ID },
  folder: { folderId: ID },
};

function makeMockWindow() {
  return { isDestroyed: jest.fn().mockReturnValue(false), focus: jest.fn() };
}

function buildContext(branch: Branch, createWindowFn: jest.Mock): HandlerContext {
  const isTask = branch === 'task' || branch === 'smartTask';
  const note = {
    id: ID,
    sdId: 'sd-1',
    folderId: 'folder-1',
    deleted: false,
  };
  const task = { id: ID, sdId: 'sd-1', projectId: 'proj-1', folderId: 'folder-1', deleted: false };
  const taskRepo = { getTask: jest.fn().mockResolvedValue(isTask ? task : null) };
  const database = {
    getNote: jest.fn().mockResolvedValue(branch === 'folder' ? null : note),
    getFolder: jest.fn().mockResolvedValue(branch === 'folder' ? { id: ID } : null),
    getTaskRepository: jest.fn().mockReturnValue(taskRepo),
  };
  return {
    database,
    crdtManager: {},
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
    createWindowFn,
    openedEventDebouncer: { shouldEmit: jest.fn().mockReturnValue(false), clear: jest.fn() },
    eventBus: { emit: jest.fn(), on: jest.fn() },
  } as unknown as HandlerContext;
}

async function postOpen(server: FastifyInstance, branch: Branch) {
  return server.inject({
    method: 'POST',
    url: '/cli/open',
    headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
    body: JSON.stringify(BODIES[branch]),
  });
}

describe('POST /cli/open — raises the window', () => {
  let server: FastifyInstance;
  let savedE2EHeadless: string | undefined;

  beforeEach(async () => {
    savedE2EHeadless = process.env['E2E_HEADLESS'];
    delete process.env['E2E_HEADLESS'];
    mockHeadless = false;
    server = await createCLIServer({ socketPath: testSocketPath(`open-focus-${Date.now()}`) });
    await server.ready();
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

  const branches: Branch[] = ['note', 'task', 'smartTask', 'folder'];

  describe.each(branches)('%s branch', (branch) => {
    it('steals app focus and focuses the created window', async () => {
      const win = makeMockWindow();
      setCLIServerContext(buildContext(branch, jest.fn().mockReturnValue(win)));

      const res = await postOpen(server, branch);

      expect(res.statusCode).toBe(200);
      expect(mockAppFocus).toHaveBeenCalledWith({ steal: true });
      expect(win.focus).toHaveBeenCalled();
    });

    it('does not throw when createWindowFn returns no window', async () => {
      setCLIServerContext(buildContext(branch, jest.fn()));

      const res = await postOpen(server, branch);

      expect(res.statusCode).toBe(200);
      expect(mockAppFocus).toHaveBeenCalledWith({ steal: true });
    });

    it('does not focus a destroyed window', async () => {
      const win = makeMockWindow();
      win.isDestroyed.mockReturnValue(true);
      setCLIServerContext(buildContext(branch, jest.fn().mockReturnValue(win)));

      const res = await postOpen(server, branch);

      expect(res.statusCode).toBe(200);
      expect(win.focus).not.toHaveBeenCalled();
    });

    it('does NOT steal focus or focus the window in a headless test run', async () => {
      mockHeadless = true;
      const win = makeMockWindow();
      setCLIServerContext(buildContext(branch, jest.fn().mockReturnValue(win)));

      const res = await postOpen(server, branch);

      expect(res.statusCode).toBe(200);
      expect(mockAppFocus).not.toHaveBeenCalled();
      expect(win.focus).not.toHaveBeenCalled();
    });
  });
});
