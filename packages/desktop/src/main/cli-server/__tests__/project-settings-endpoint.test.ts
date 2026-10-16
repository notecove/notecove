/**
 * @jest-environment node
 *
 * Tests for the updateProject and setFieldVisibility operations on
 * PATCH /cli/projects/:slugPrefix (GH #51). Mirrors the desktop IPC handlers
 * project:update and project:setFieldVisibility.
 */

jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

import { ProjectsDoc } from '@shared/crdt';
import { createCLIServer, setCLIServerContext } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const SD_ID = 'sd-1';

function buildContext() {
  const doc = new ProjectsDoc(SD_ID);
  const created = doc.createProject({ name: 'Test', slugPrefix: 'TEST', sdId: SD_ID });
  const projectId = created.id;

  // Mirrors the cache: re-derived from the doc on every read
  const cached = () => {
    const p = doc.extractProject(projectId)!;
    return { ...p, fieldVisibility: doc.extractFieldVisibility(projectId) };
  };
  const projectRepo = {
    getProject: jest.fn().mockImplementation(() => Promise.resolve(cached())),
    listProjects: jest.fn().mockImplementation(() => Promise.resolve([cached()])),
    getStates: jest.fn().mockResolvedValue([]),
    getTypes: jest.fn().mockResolvedValue([]),
  };
  const folders: Record<string, { id: string; sdId: string }> = {
    'folder-ok': { id: 'folder-ok', sdId: SD_ID },
    'folder-other-sd': { id: 'folder-other-sd', sdId: 'sd-2' },
  };
  const database = {
    getProjectRepository: jest.fn().mockReturnValue(projectRepo),
    getFolder: jest.fn().mockImplementation((id: string) => Promise.resolve(folders[id] ?? null)),
  };
  const projectWindowManager = {
    hasProjectWindow: jest.fn().mockReturnValue(true),
    updateProjectWindowTitle: jest.fn(),
  };
  const ctx = {
    database,
    crdtManager: {
      loadProjectsDoc: jest.fn().mockResolvedValue(doc),
      syncProjectsToCache: jest.fn().mockResolvedValue(undefined),
    },
    broadcastToAll: jest.fn(),
    eventBus: { emit: jest.fn() },
    projectWindowManager,
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;
  return { ctx, doc, projectId, projectWindowManager };
}

describe('PATCH /cli/projects/:slugPrefix — project settings', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    server = await createCLIServer({
      socketPath: testSocketPath(`project-settings-${Date.now()}`),
    });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  const patch = (body: Record<string, unknown>) =>
    server.inject({
      method: 'PATCH',
      url: '/cli/projects/TEST',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  describe('updateProject', () => {
    it('renames, sets description and default folder via CRDT', async () => {
      const { ctx, doc, projectId } = buildContext();
      setCLIServerContext(ctx);
      const res = await patch({
        operation: 'updateProject',
        updates: { name: 'Renamed', description: 'Desc', defaultFolderId: 'folder-ok' },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().project).toMatchObject({
        name: 'Renamed',
        description: 'Desc',
        defaultFolderId: 'folder-ok',
      });
      expect(doc.extractProject(projectId)).toMatchObject({ name: 'Renamed' });
      expect(ctx.crdtManager.syncProjectsToCache).toHaveBeenCalledWith(SD_ID);
    });

    it('clears description and default folder with null', async () => {
      const { ctx, doc, projectId } = buildContext();
      setCLIServerContext(ctx);
      await patch({
        operation: 'updateProject',
        updates: { description: 'x', defaultFolderId: 'folder-ok' },
      });
      const res = await patch({
        operation: 'updateProject',
        updates: { description: null, defaultFolderId: null },
      });
      expect(res.statusCode).toBe(200);
      expect(doc.extractProject(projectId)!.defaultFolderId).toBeNull();
    });

    it('updates the open project window title on rename', async () => {
      const { ctx, projectWindowManager, projectId } = buildContext();
      setCLIServerContext(ctx);
      await patch({ operation: 'updateProject', updates: { name: 'New Title' } });
      expect(projectWindowManager.updateProjectWindowTitle).toHaveBeenCalledWith(
        projectId,
        'New Title'
      );
    });

    it('broadcasts project.modified with the updated project', async () => {
      const { ctx } = buildContext();
      setCLIServerContext(ctx);
      await patch({ operation: 'updateProject', updates: { name: 'Again' } });
      expect(ctx.broadcastToAll).toHaveBeenCalledWith(
        'project.modified',
        expect.objectContaining({ project: expect.objectContaining({ name: 'Again' }) })
      );
    });

    it.each([
      ['missing updates', {}],
      ['empty updates', { updates: {} }],
      ['blank name', { updates: { name: '   ' } }],
      ['non-string name', { updates: { name: 5 } }],
      ['non-string description', { updates: { description: 5 } }],
    ])('returns 400 for %s', async (_l, extra) => {
      const { ctx } = buildContext();
      setCLIServerContext(ctx);
      expect((await patch({ operation: 'updateProject', ...extra })).statusCode).toBe(400);
    });

    it('returns 404 for an unknown default folder and 400 for one in another SD', async () => {
      const { ctx } = buildContext();
      setCLIServerContext(ctx);
      expect(
        (await patch({ operation: 'updateProject', updates: { defaultFolderId: 'nope' } }))
          .statusCode
      ).toBe(404);
      expect(
        (
          await patch({
            operation: 'updateProject',
            updates: { defaultFolderId: 'folder-other-sd' },
          })
        ).statusCode
      ).toBe(400);
    });
  });

  describe('setFieldVisibility', () => {
    it('sets a field and returns the resulting config', async () => {
      const { ctx, doc, projectId } = buildContext();
      setCLIServerContext(ctx);
      const res = await patch({
        operation: 'setFieldVisibility',
        field: 'assignee',
        visible: true,
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().fieldVisibility.assignee).toBe(true);
      expect(doc.extractFieldVisibility(projectId).assignee).toBe(true);

      const off = await patch({ operation: 'setFieldVisibility', field: 'tags', visible: false });
      expect(off.json().fieldVisibility.tags).toBe(false);
    });

    it('broadcasts project:fieldVisibilityChanged and project.modified', async () => {
      const { ctx, projectId } = buildContext();
      setCLIServerContext(ctx);
      await patch({ operation: 'setFieldVisibility', field: 'slug', visible: false });
      expect(ctx.broadcastToAll).toHaveBeenCalledWith(
        'project:fieldVisibilityChanged',
        expect.objectContaining({ projectId })
      );
      expect(ctx.broadcastToAll).toHaveBeenCalledWith('project.modified', expect.anything());
    });

    it.each([
      ['unknown field', { field: 'bogus', visible: true }],
      ['missing field', { visible: true }],
      ['non-boolean visible', { field: 'slug', visible: 'yes' }],
      ['missing visible', { field: 'slug' }],
    ])('returns 400 for %s', async (_l, extra) => {
      const { ctx } = buildContext();
      setCLIServerContext(ctx);
      const res = await patch({ operation: 'setFieldVisibility', ...extra });
      expect(res.statusCode).toBe(400);
    });
  });
});
