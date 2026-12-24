/**
 * @jest-environment node
 *
 * CLI read paths must release the CRDT doc on every path (issue #12): a
 * loadNote without a matching unloadNote leaks a refCount and pins the doc.
 */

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
const NOTE_ID = 'note-release-test-abc123';

describe('GET /cli/notes/:noteId releases the doc', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    server = await createCLIServer({ socketPath: testSocketPath(`note-release-${Date.now()}`) });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('unloads the note when formatting the content throws', async () => {
    const note = {
      id: NOTE_ID,
      title: 'T',
      sdId: 'sd-1',
      folderId: null,
      created: 1,
      modified: 1,
      deleted: false,
      pinned: false,
      contentPreview: '',
      contentText: '',
    };
    const crdtManager = {
      loadNote: jest.fn().mockResolvedValue(undefined),
      getNoteDoc: jest.fn().mockReturnValue(null),
      getDocument: jest.fn().mockReturnValue({
        getXmlFragment: () => {
          throw new Error('boom');
        },
      }),
      unloadNote: jest.fn().mockResolvedValue(undefined),
    };
    setCLIServerContext({
      database: {
        getNoteRepository: jest.fn().mockReturnValue({
          getNote: jest.fn().mockResolvedValue(note),
          getHeadingsForNote: jest.fn().mockResolvedValue([]),
        }),
        getTaskRepository: jest
          .fn()
          .mockReturnValue({ getTask: jest.fn().mockResolvedValue(null) }),
      },
      crdtManager,
      broadcastToAll: jest.fn(),
      logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
      profileId: 'profile-1',
    } as unknown as HandlerContext);

    await server.inject({
      method: 'GET',
      url: `/cli/notes/${NOTE_ID}?format=markdown`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(crdtManager.loadNote).toHaveBeenCalledTimes(1);
    expect(crdtManager.unloadNote).toHaveBeenCalledWith(NOTE_ID);
  });
});
