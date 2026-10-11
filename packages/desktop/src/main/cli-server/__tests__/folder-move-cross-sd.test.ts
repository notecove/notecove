/**
 * @jest-environment node
 *
 * Tests for POST /cli/folders/:id/move cross-SD rejection.
 *
 * Verifies that when source folder and target parent live in different SDs,
 * the endpoint returns 400 with a descriptive error that includes the SD names.
 */

// Mock electron before any imports
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

jest.mock('../../sync-note-indexes.js', () => ({
  syncNoteIndexes: jest.fn().mockResolvedValue(undefined),
}));

import { createCLIServer, setCLIServerContext } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const SOURCE_FOLDER_ID = 'folder-source-001';
const TARGET_FOLDER_ID = 'folder-target-002';
const SOURCE_SD_ID = 'sd-source';
const TARGET_SD_ID = 'sd-target';

function buildMockContext() {
  const sourceFolderTree = {
    getFolder: jest.fn().mockImplementation((id: string) => {
      if (id === SOURCE_FOLDER_ID)
        return {
          id: SOURCE_FOLDER_ID,
          deleted: false,
          parentId: null,
          name: 'Source Folder',
          order: 0,
        };
      return null;
    }),
  };
  const targetFolderTree = {
    getFolder: jest.fn().mockImplementation((id: string) => {
      if (id === TARGET_FOLDER_ID)
        return {
          id: TARGET_FOLDER_ID,
          deleted: false,
          parentId: null,
          name: 'Target Folder',
          order: 0,
        };
      return null;
    }),
  };

  const crdtManager = {
    loadFolderTree: jest.fn().mockImplementation(async (sdId: string) => {
      if (sdId === SOURCE_SD_ID) return sourceFolderTree;
      if (sdId === TARGET_SD_ID) return targetFolderTree;
      return null;
    }),
  };

  const database = {
    getProjectRepository: jest.fn().mockReturnValue({
      listProjects: jest.fn().mockResolvedValue([]),
    }),
    getAllStorageDirs: jest.fn().mockResolvedValue([
      {
        id: SOURCE_SD_ID,
        name: 'Source SD',
        path: '/tmp/source',
        uuid: null,
        created: 0,
        isActive: false,
      },
      {
        id: TARGET_SD_ID,
        name: 'Target SD',
        path: '/tmp/target',
        uuid: null,
        created: 0,
        isActive: false,
      },
    ]),
    getFolder: jest.fn().mockImplementation(async (id: string) => {
      if (id === SOURCE_FOLDER_ID) return { id, sdId: SOURCE_SD_ID, deleted: false };
      if (id === TARGET_FOLDER_ID) return { id, sdId: TARGET_SD_ID, deleted: false };
      return null;
    }),
    getStorageDir: jest.fn().mockImplementation(async (sdId: string) => {
      if (sdId === SOURCE_SD_ID) return { id: SOURCE_SD_ID, name: 'Source SD' };
      if (sdId === TARGET_SD_ID) return { id: TARGET_SD_ID, name: 'Target SD' };
      return null;
    }),
  };

  const ctx = {
    database,
    crdtManager,
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'test-profile',
  } as unknown as HandlerContext;

  return { ctx };
}

describe('POST /cli/folders/:id/move cross-SD rejection', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`folder-move-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('returns 400 with SD names when moving across SD boundary', async () => {
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/folders/${SOURCE_FOLDER_ID}/move`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ newParentId: TARGET_FOLDER_ID }),
    });

    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body) as { error: string; context?: string };
    expect(body.error).toBe('Cannot move folder across storage directory boundaries.');
    expect(body.context).toContain('Source SD: Source SD');
    expect(body.context).toContain('Target SD: Target SD');
    expect(body.context).toContain("'folder create'");
  });
});
