/**
 * @jest-environment node
 *
 * Column sort over PATCH /cli/projects/:slugPrefix (GH #54).
 *
 * Sort is accepted as an object (or JSON string), validated strictly, stored as a JSON string,
 * and works on both state-based and custom boards. null clears it. A column replacement
 * (updateBoard.columns) clears the sort of columns that omit it, like it does for filters.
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
  const states = doc.extractStates(projectId);
  const cached = () => ({
    id: projectId,
    name: 'Test',
    slugPrefix: 'TEST',
    sdId: SD_ID,
    defaultFolderId: null,
  });
  const projectRepo = {
    getProject: jest.fn().mockImplementation(() => Promise.resolve(cached())),
    listProjects: jest.fn().mockImplementation(() => Promise.resolve([cached()])),
    getStates: jest.fn().mockImplementation(() => Promise.resolve(doc.extractStates(projectId))),
    getTypes: jest.fn().mockImplementation(() => Promise.resolve(doc.extractTypes(projectId))),
  };
  const ctx = {
    database: { getProjectRepository: jest.fn().mockReturnValue(projectRepo) },
    crdtManager: {
      loadProjectsDoc: jest.fn().mockResolvedValue(doc),
      syncProjectsToCache: jest.fn().mockResolvedValue(undefined),
    },
    broadcastToAll: jest.fn(),
    eventBus: { emit: jest.fn() },
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;
  return { ctx, doc, projectId, states };
}

describe('PATCH /cli/projects/:slugPrefix — column sort', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    server = await createCLIServer({ socketPath: testSocketPath(`project-sort-${Date.now()}`) });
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
      headers: { authorization: AUTH_HEADER },
      payload: body,
    });

  const prioritySort = { criteria: [{ key: 'priority', direction: 'asc' }] };

  async function makeCustomBoard() {
    const c = buildContext();
    setCLIServerContext(c.ctx);
    const { board } = (
      await patch({
        operation: 'addBoard',
        board: { name: 'B', boardType: 'custom', columns: [{ name: 'A' }] },
      })
    ).json();
    return { ...c, board };
  }

  const storedColumn = (c: Awaited<ReturnType<typeof makeCustomBoard>>) =>
    c.doc.extractBoards(c.projectId).find((b) => b.id === c.board.id)!.columns[0]!;

  it('addColumn stores a sort given as an object', async () => {
    const c = await makeCustomBoard();
    const res = await patch({
      operation: 'addColumn',
      boardId: c.board.id,
      column: { name: 'Sorted', sort: prioritySort },
    });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.json().column.sort)).toEqual(prioritySort);
  });

  it('addBoard accepts a sort on a column, and on a state-based board', async () => {
    const { ctx, states } = buildContext();
    setCLIServerContext(ctx);
    const res = await patch({
      operation: 'addBoard',
      board: {
        name: 'F',
        boardType: 'state-based',
        columns: [{ name: 'x', stateId: states[0]!.id, sort: prioritySort }],
      },
    });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.json().board.columns[0].sort)).toEqual(prioritySort);
  });

  it('updateColumn sets a sort, accepting a JSON string', async () => {
    const c = await makeCustomBoard();
    const res = await patch({
      operation: 'updateColumn',
      boardId: c.board.id,
      columnId: c.board.columns[0].id,
      updates: { sort: JSON.stringify(prioritySort) },
    });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(storedColumn(c).sort!)).toEqual(prioritySort);
  });

  it('updateColumn with sort null clears it', async () => {
    const c = await makeCustomBoard();
    const colId = c.board.columns[0].id;
    await patch({
      operation: 'updateColumn',
      boardId: c.board.id,
      columnId: colId,
      updates: { sort: prioritySort },
    });
    const res = await patch({
      operation: 'updateColumn',
      boardId: c.board.id,
      columnId: colId,
      updates: { sort: null },
    });
    expect(res.statusCode).toBe(200);
    expect(storedColumn(c).sort).toBeUndefined();
    expect(res.json().column.sort).toBeUndefined();
  });

  it('updateColumn on other fields leaves the sort alone', async () => {
    const c = await makeCustomBoard();
    const colId = c.board.columns[0].id;
    await patch({
      operation: 'updateColumn',
      boardId: c.board.id,
      columnId: colId,
      updates: { sort: prioritySort },
    });
    await patch({
      operation: 'updateColumn',
      boardId: c.board.id,
      columnId: colId,
      updates: { name: 'Renamed' },
    });
    expect(JSON.parse(storedColumn(c).sort!)).toEqual(prioritySort);
  });

  it('keeps a tag criterion with prefix and mode', async () => {
    const c = await makeCustomBoard();
    const sort = {
      criteria: [
        { key: 'tag', direction: 'desc', tagPrefix: '#pr-', tagMode: 'natural' },
        { key: 'modified', direction: 'desc' },
      ],
    };
    const res = await patch({
      operation: 'updateColumn',
      boardId: c.board.id,
      columnId: c.board.columns[0].id,
      updates: { sort },
    });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(storedColumn(c).sort!)).toEqual(sort);
  });

  describe('validation (400, nothing stored)', () => {
    const invalid: Array<[string, unknown, RegExp]> = [
      ['not JSON', '{nope', /sort is not valid JSON/],
      ['not an object', 5, /sort must be/],
      ['no criteria array', { criteria: 'x' }, /criteria/],
      ['empty criteria', { criteria: [] }, /at least one/],
      [
        'more than two criteria',
        {
          criteria: [
            { key: 'priority', direction: 'asc' },
            { key: 'created', direction: 'asc' },
            { key: 'modified', direction: 'asc' },
          ],
        },
        /at most 2/,
      ],
      ['unknown key', { criteria: [{ key: 'colour', direction: 'asc' }] }, /key/],
      ['bad direction', { criteria: [{ key: 'priority', direction: 'up' }] }, /direction/],
      ['tag without prefix', { criteria: [{ key: 'tag', direction: 'asc' }] }, /tagPrefix/],
      [
        'bad tag mode',
        { criteria: [{ key: 'tag', direction: 'asc', tagPrefix: 'x', tagMode: 'fuzzy' }] },
        /tagMode/,
      ],
      [
        'tagPrefix on a non-tag key',
        { criteria: [{ key: 'priority', direction: 'asc', tagPrefix: 'x' }] },
        /only valid for key "tag"/,
      ],
      [
        'the same key twice',
        {
          criteria: [
            { key: 'priority', direction: 'asc' },
            { key: 'priority', direction: 'desc' },
          ],
        },
        /more than once/,
      ],
    ];

    it.each(invalid)('rejects %s', async (_name, sort, message) => {
      const c = await makeCustomBoard();
      const res = await patch({
        operation: 'updateColumn',
        boardId: c.board.id,
        columnId: c.board.columns[0].id,
        updates: { sort },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toMatch(message);
      expect(storedColumn(c).sort).toBeUndefined();
    });

    it('rejects an invalid sort on addColumn', async () => {
      const c = await makeCustomBoard();
      const res = await patch({
        operation: 'addColumn',
        boardId: c.board.id,
        column: { name: 'Bad', sort: { criteria: [] } },
      });
      expect(res.statusCode).toBe(400);
    });
  });

  describe('updateBoard.columns replacement', () => {
    it('keeps a sort that is given again, and clears the sort of a column that omits it', async () => {
      const c = await makeCustomBoard();
      const first = c.board.columns[0];
      await patch({
        operation: 'updateColumn',
        boardId: c.board.id,
        columnId: first.id,
        updates: { sort: prioritySort },
      });
      const kept = await patch({
        operation: 'updateBoard',
        boardId: c.board.id,
        updates: { columns: [{ id: first.id, name: 'A', sort: prioritySort }] },
      });
      expect(JSON.parse(kept.json().board.columns[0].sort)).toEqual(prioritySort);

      const cleared = await patch({
        operation: 'updateBoard',
        boardId: c.board.id,
        updates: { columns: [{ id: first.id, name: 'A' }] },
      });
      expect(cleared.json().board.columns[0].sort).toBeUndefined();
    });

    it('stores the sort of a new column added through a replacement', async () => {
      const c = await makeCustomBoard();
      const res = await patch({
        operation: 'updateBoard',
        boardId: c.board.id,
        updates: { columns: [{ name: 'New', sort: prioritySort }] },
      });
      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.json().board.columns[0].sort)).toEqual(prioritySort);
    });
  });
});
