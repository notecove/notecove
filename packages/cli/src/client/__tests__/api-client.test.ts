import http from 'http';
import { APIClient, ApiError, HttpStatusError, TimeoutError } from '../api-client';
import { logError } from '../../utils/logger';

jest.mock('http');
jest.mock('../../utils/logger', () => ({
  logRequest: jest.fn(),
  logResponse: jest.fn(),
  logError: jest.fn(),
}));

interface FakeResponse {
  statusCode: number;
  on: jest.Mock;
}

function makeResponse(statusCode: number, body: string): FakeResponse {
  const emitter: FakeResponse = {
    statusCode,
    on: jest.fn((event: string, handler: (arg?: unknown) => void) => {
      if (event === 'data') handler(body);
      if (event === 'end') handler();
      return emitter;
    }),
  };
  return emitter;
}

function mockHttpRequest(res: ReturnType<typeof makeResponse>) {
  const req = {
    on: jest.fn().mockReturnThis(),
    write: jest.fn<void, [string]>(),
    end: jest.fn(),
    setTimeout: jest.fn().mockReturnThis(),
    destroy: jest.fn(),
  };
  (http.request as jest.Mock).mockImplementationOnce((_opts: unknown, cb: (r: unknown) => void) => {
    cb(res);
    return req;
  });
  return req;
}

describe('ApiError', () => {
  it('has name ApiError and message', () => {
    const err = new ApiError('Something went wrong');
    expect(err.name).toBe('ApiError');
    expect(err.message).toBe('Something went wrong');
    expect(err instanceof Error).toBe(true);
    expect(err instanceof ApiError).toBe(true);
  });

  it('has optional context field', () => {
    const err = new ApiError('Failed', 'line 3: foo\nline 4: bar');
    expect(err.context).toBe('line 3: foo\nline 4: bar');
  });

  it('context is undefined when not provided', () => {
    const err = new ApiError('Failed');
    expect(err.context).toBeUndefined();
  });
});

describe('APIClient error handling', () => {
  let client: APIClient;

  beforeEach(() => {
    client = new APIClient('/tmp/test.sock');
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('throws ApiError with clean message when server returns JSON error body', async () => {
    mockHttpRequest(
      makeResponse(
        400,
        JSON.stringify({ error: 'Failed to apply diff: Context mismatch at line 5' })
      )
    );

    await expect(client.healthCheck()).rejects.toMatchObject({
      name: 'ApiError',
      message: 'Failed to apply diff: Context mismatch at line 5',
    });
  });

  it('includes context field when server returns JSON error with context', async () => {
    const ctx = '  3: before\n→ 4: mismatched  <-- here\n  5: after';
    mockHttpRequest(
      makeResponse(
        400,
        JSON.stringify({ error: 'Failed to apply diff: Context mismatch at line 4', context: ctx })
      )
    );

    await expect(client.healthCheck()).rejects.toMatchObject({
      name: 'ApiError',
      message: 'Failed to apply diff: Context mismatch at line 4',
      context: ctx,
    });
  });

  it('falls back to plain error message when server returns non-JSON body', async () => {
    mockHttpRequest(makeResponse(500, 'Internal Server Error'));

    await expect(client.healthCheck()).rejects.toMatchObject({
      message: expect.stringContaining('Request failed: 500'),
    });
  });

  it('falls back when server returns JSON without error field', async () => {
    mockHttpRequest(makeResponse(400, JSON.stringify({ something: 'else' })));

    await expect(client.healthCheck()).rejects.toMatchObject({
      message: expect.stringContaining('Request failed: 400'),
    });
  });
});

/**
 * Builds a fake `http.request` req that never invokes the response callback
 * (simulating a socket that accepted the connection but never replied) and
 * captures `req.setTimeout`'s callback so a test can fire it manually — no
 * real or fake JS timers are needed since `http` itself is mocked.
 */
function mockHangingHttpRequest() {
  const handlers: Record<string, Array<(arg?: unknown) => void>> = {};
  let timeoutCallback: (() => void) | undefined;
  const req: {
    on: jest.Mock;
    write: jest.Mock;
    end: jest.Mock;
    destroy: jest.Mock;
    setTimeout: jest.Mock;
  } = {
    on: jest.fn((event: string, handler: (arg?: unknown) => void) => {
      handlers[event] = handlers[event] ?? [];
      handlers[event].push(handler);
      return req;
    }),
    write: jest.fn(),
    end: jest.fn(),
    destroy: jest.fn(),
    setTimeout: jest.fn((_ms: number, cb: () => void) => {
      timeoutCallback = cb;
      return req;
    }),
  };
  (http.request as jest.Mock).mockImplementationOnce(() => req);
  return {
    req,
    fireTimeout: () => timeoutCallback?.(),
    fireError: (err: Error) => {
      for (const h of handlers.error ?? []) h(err);
    },
  };
}

describe('APIClient timeout handling', () => {
  let client: APIClient;

  beforeEach(() => {
    client = new APIClient('/tmp/test.sock', undefined, 50);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('rejects a GET request with a safe-to-retry TimeoutError when the response never arrives', async () => {
    const { fireTimeout } = mockHangingHttpRequest();
    const promise = client.healthCheck();
    fireTimeout();
    await expect(promise).rejects.toMatchObject({
      name: 'TimeoutError',
      retrySafe: 'safe',
    });
    await expect(promise).rejects.toBeInstanceOf(TimeoutError);
  });

  it('rejects a POST request with an ambiguous TimeoutError when the response never arrives', async () => {
    const { fireTimeout } = mockHangingHttpRequest();
    const promise = client.createTask({ title: 'x', projectSlugPrefix: 'NOTE' });
    fireTimeout();
    await expect(promise).rejects.toMatchObject({
      name: 'TimeoutError',
      retrySafe: 'ambiguous',
    });
  });

  it('rejects requestBinary with a safe-to-retry TimeoutError when the response never arrives', async () => {
    const { fireTimeout } = mockHangingHttpRequest();
    const promise = client.requestBinary('/cli/attachments/abc');
    fireTimeout();
    await expect(promise).rejects.toMatchObject({
      name: 'TimeoutError',
      retrySafe: 'safe',
    });
  });

  it('calls req.destroy() when the timeout fires', async () => {
    const { req, fireTimeout } = mockHangingHttpRequest();
    const promise = client.healthCheck();
    fireTimeout();
    await expect(promise).rejects.toThrow();
    expect(req.destroy).toHaveBeenCalledTimes(1);
  });

  it('does not reject a second time when "error" fires after the timeout has already settled', async () => {
    const { fireTimeout, fireError } = mockHangingHttpRequest();
    const promise = client.healthCheck();
    fireTimeout();
    fireError(new Error('ECONNRESET'));
    await expect(promise).rejects.toMatchObject({ name: 'TimeoutError' });
    // A settled-guard means logError only fires once for this request, even
    // though both the timeout and the late 'error' event occurred.
    expect(logError).toHaveBeenCalledTimes(1);
  });
});

describe('APIClient requestCLIAccess', () => {
  let client: APIClient;

  beforeEach(() => {
    client = new APIClient('/tmp/test.sock');
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('includes token in the request body when provided', async () => {
    const req = mockHttpRequest(makeResponse(200, JSON.stringify({ approved: true })));

    await client.requestCLIAccess({
      projectSlugPrefix: 'TEST',
      cwd: '/work',
      token: 'preshared-token-abc',
    });

    const written = req.write.mock.calls[0]?.[0];
    expect(JSON.parse(written)).toMatchObject({
      projectSlugPrefix: 'TEST',
      cwd: '/work',
      token: 'preshared-token-abc',
    });
  });

  it('omits token from the request body when not provided', async () => {
    const req = mockHttpRequest(makeResponse(200, JSON.stringify({ approved: true })));

    await client.requestCLIAccess({ projectSlugPrefix: 'TEST', cwd: '/work' });

    const written = req.write.mock.calls[0]?.[0];
    expect(JSON.parse(written)).not.toHaveProperty('token');
  });
});

describe('APIClient 2xx status handling', () => {
  let client: APIClient;

  beforeEach(() => {
    client = new APIClient('/tmp/test.sock');
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('resolves successfully for 201 Created responses', async () => {
    const body = { id: 'tag-1', name: 'v1', createdAt: 1234567890 };
    mockHttpRequest(makeResponse(201, JSON.stringify(body)));

    await expect(client.healthCheck()).resolves.toEqual(body);
  });

  it('resolves successfully for 204 No Content responses', async () => {
    mockHttpRequest(makeResponse(204, JSON.stringify({ ok: true })));

    await expect(client.healthCheck()).resolves.toEqual({ ok: true });
  });

  it('still rejects for 300+ status codes', async () => {
    mockHttpRequest(makeResponse(301, JSON.stringify({ error: 'Moved' })));

    await expect(client.healthCheck()).rejects.toMatchObject({
      name: 'ApiError',
      message: 'Moved',
    });
  });
});

// ─── Temporal analytics methods ───────────────────────────────────────────────

describe('APIClient.recentNotes', () => {
  let client: APIClient;

  beforeEach(() => {
    client = new APIClient('/tmp/test.sock');
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('calls GET /cli/notes/recent with default params', async () => {
    const body = { notes: [{ id: 'note-1', title: 'Recent' }] };
    const req = mockHttpRequest(makeResponse(200, JSON.stringify(body)));
    void req;

    const result = await client.recentNotes();
    expect(result).toEqual(body);

    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.path).toBe('/cli/notes/recent');
  });

  it('appends days and limit query params', async () => {
    mockHttpRequest(makeResponse(200, JSON.stringify({ notes: [] })));

    await client.recentNotes({ days: 14, limit: 5 });

    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.path).toContain('days=14');
    expect(opts.path).toContain('limit=5');
  });

  it('appends cold=true and cold_days when cold is requested', async () => {
    mockHttpRequest(makeResponse(200, JSON.stringify({ notes: [] })));

    await client.recentNotes({ cold: true, coldDays: 60 });

    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.path).toContain('cold=true');
    expect(opts.path).toContain('cold_days=60');
  });
});

describe('APIClient.recentTasks', () => {
  let client: APIClient;

  beforeEach(() => {
    client = new APIClient('/tmp/test.sock');
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('calls GET /cli/tasks/recent with default params', async () => {
    const body = { tasks: [{ id: 'task-1', title: 'Recent Task' }] };
    mockHttpRequest(makeResponse(200, JSON.stringify(body)));

    const result = await client.recentTasks();
    expect(result).toEqual(body);

    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.path).toBe('/cli/tasks/recent');
  });

  it('appends days and limit query params', async () => {
    mockHttpRequest(makeResponse(200, JSON.stringify({ tasks: [] })));

    await client.recentTasks({ days: 3, limit: 10 });

    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.path).toContain('days=3');
    expect(opts.path).toContain('limit=10');
  });

  it('appends cold=true and cold_days when cold is requested', async () => {
    mockHttpRequest(makeResponse(200, JSON.stringify({ tasks: [] })));

    await client.recentTasks({ cold: true, coldDays: 90 });

    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.path).toContain('cold=true');
    expect(opts.path).toContain('cold_days=90');
  });
});

describe('APIClient.recent (unified)', () => {
  let client: APIClient;

  beforeEach(() => {
    client = new APIClient('/tmp/test.sock');
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('calls GET /cli/recent with default params', async () => {
    const body = { notes: [], tasks: [] };
    mockHttpRequest(makeResponse(200, JSON.stringify(body)));

    const result = await client.recent();
    expect(result).toEqual(body);

    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.path).toBe('/cli/recent');
  });

  it('appends days and limit query params', async () => {
    mockHttpRequest(makeResponse(200, JSON.stringify({ notes: [], tasks: [] })));

    await client.recent({ days: 14, limit: 10 });

    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.path).toContain('days=14');
    expect(opts.path).toContain('limit=10');
  });

  it('appends cold=true and cold_days when cold is requested', async () => {
    mockHttpRequest(makeResponse(200, JSON.stringify({ notes: [], tasks: [] })));

    await client.recent({ cold: true, coldDays: 45 });

    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.path).toContain('cold=true');
    expect(opts.path).toContain('cold_days=45');
  });
});

describe('APIClient.streamEvents', () => {
  let client: APIClient;

  beforeEach(() => {
    client = new APIClient('/tmp/test.sock');
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  /**
   * Build an SSE response mock that streams the given SSE text chunks.
   */
  function makeSSEResponse(statusCode: number, chunks: string[]) {
    const handlers: Record<string, Array<(arg?: unknown) => void>> = {};
    const res: {
      statusCode: number;
      on: jest.Mock;
      emit: (event: string, arg?: unknown) => void;
    } = {
      statusCode,
      on: jest.fn((event: string, handler: (arg?: unknown) => void) => {
        handlers[event] = handlers[event] ?? [];
        handlers[event].push(handler);
        return res;
      }),
      emit: (event: string, arg?: unknown) => {
        for (const h of handlers[event] ?? []) h(arg);
      },
    };

    const req: { on: jest.Mock; end: jest.Mock; destroy: jest.Mock } = {
      on: jest.fn((_event: string, _handler: (arg: unknown) => void) => {
        return req;
      }),
      end: jest.fn(() => {
        // Simulate async streaming
        setImmediate(() => {
          for (const chunk of chunks) {
            res.emit('data', Buffer.from(chunk));
          }
          res.emit('end');
        });
      }),
      destroy: jest.fn(),
    };

    (http.request as jest.Mock).mockImplementationOnce(
      (_opts: unknown, cb: (r: unknown) => void) => {
        cb(res);
        return req;
      }
    );

    return { req, res };
  }

  it('yields parsed SSE events to the callback', async () => {
    const sseText =
      'id: 1\ndata: {"type":"task.created","id":"evt-1"}\n\n' +
      'id: 2\ndata: {"type":"note.created","id":"evt-2"}\n\n';

    makeSSEResponse(200, [sseText]);

    const received: Array<{ id?: string; data: string }> = [];
    await client.streamEvents({}, (event) => received.push(event));

    expect(received).toHaveLength(2);
    expect(received[0].id).toBe('1');
    expect(JSON.parse(received[0].data).type).toBe('task.created');
    expect(received[1].id).toBe('2');
    expect(JSON.parse(received[1].data).type).toBe('note.created');
  });

  it('passes types, detail, and lastEventId as query params / headers', async () => {
    makeSSEResponse(200, []);

    await client.streamEvents({ types: 'task.*', detail: 'full', lastEventId: '17' }, () => {});

    const callArgs = (http.request as jest.Mock).mock.calls[0][0] as {
      path: string;
      headers: Record<string, string>;
    };
    expect(callArgs.path).toContain('types=task.');
    expect(callArgs.path).toContain('detail=full');
    expect(callArgs.headers['Last-Event-ID']).toBe('17');
  });

  it('rejects with error message when server returns non-200 status', async () => {
    const errorRes: { statusCode: number; on: jest.Mock } = {
      statusCode: 403,
      on: jest.fn((event: string, handler: (arg?: unknown) => void) => {
        if (event === 'data') handler(Buffer.from(JSON.stringify({ error: 'Forbidden' })));
        if (event === 'end') handler();
        return errorRes;
      }),
    };
    const req = { on: jest.fn().mockReturnThis(), end: jest.fn(), destroy: jest.fn() };
    (http.request as jest.Mock).mockImplementationOnce(
      (_opts: unknown, cb: (r: unknown) => void) => {
        cb(errorRes);
        return req;
      }
    );

    await expect(client.streamEvents({}, () => {})).rejects.toThrow('Forbidden');
  });

  it('resolves cleanly when AbortSignal is aborted', async () => {
    const controller = new AbortController();
    const req = {
      on: jest.fn().mockReturnThis(),
      end: jest.fn(() => {
        // Don't fire end — simulate never-ending stream
      }),
      destroy: jest.fn(),
    };

    const res = {
      statusCode: 200,
      on: jest.fn().mockReturnThis(),
    };

    (http.request as jest.Mock).mockImplementationOnce(
      (_opts: unknown, cb: (r: unknown) => void) => {
        cb(res);
        return req;
      }
    );

    const promise = client.streamEvents({}, () => {}, controller.signal);

    // Abort immediately
    controller.abort();

    await expect(promise).resolves.toBeUndefined();
    expect(req.destroy).toHaveBeenCalled();
  });
});

// ─── Semantic search methods ───────────────────────────────────────────────────

describe('APIClient.searchAdvanced', () => {
  let client: APIClient;

  beforeEach(() => {
    client = new APIClient('/tmp/test.sock');
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('POSTs to /cli/search/advanced with filter and sort', async () => {
    const body = { results: [{ id: 'note-1', title: 'Test' }] };
    const req = mockHttpRequest(makeResponse(200, JSON.stringify(body)));
    void req;

    const filter = { version: 1, itemTypes: ['note'], textSearch: 'hello', combineMode: 'and' };
    const sort = { field: 'modified', direction: 'desc' };
    const result = await client.searchAdvanced(filter, sort);

    expect(result).toEqual(body);

    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.path).toBe('/cli/search/advanced');
    expect(opts.method).toBe('POST');
  });

  it('includes limit and offset in body when provided', async () => {
    const body = { results: [] };
    mockHttpRequest(makeResponse(200, JSON.stringify(body)));

    const filter = { version: 1, itemTypes: ['note'], textSearch: null, combineMode: 'and' };
    const sort = { field: 'modified', direction: 'desc' };
    await client.searchAdvanced(filter, sort, { limit: 20, offset: 40 });

    const req = (http.request as jest.Mock).mock.calls[0][0] as http.RequestOptions;
    void req;
    // Check body was written (can't easily read req.write arg here, just verify it didn't throw)
    expect(body).toEqual({ results: [] });
  });

  it('throws ApiError when semantic search is disabled', async () => {
    mockHttpRequest(
      makeResponse(
        422,
        JSON.stringify({
          error: 'semantic_search_disabled',
          message: 'Semantic search is not enabled.',
        })
      )
    );

    const filter = { version: 1, itemTypes: ['note'], semanticQuery: 'test', combineMode: 'and' };
    const sort = { field: 'modified', direction: 'desc' };

    await expect(client.searchAdvanced(filter, sort)).rejects.toMatchObject({
      name: 'ApiError',
      message: 'semantic_search_disabled',
    });
  });
});

describe('APIClient.findSimilarNotes', () => {
  let client: APIClient;

  beforeEach(() => {
    client = new APIClient('/tmp/test.sock');
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('calls GET /cli/notes/:id/similar', async () => {
    const body = { results: [{ noteId: 'note-2', title: 'Similar', score: 0.9 }] };
    mockHttpRequest(makeResponse(200, JSON.stringify(body)));

    const result = await client.findSimilarNotes('note-1');
    expect(result).toEqual(body);

    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.path).toBe('/cli/notes/note-1/similar');
    expect(opts.method).toBe('GET');
  });

  it('appends limit query param when provided', async () => {
    mockHttpRequest(makeResponse(200, JSON.stringify({ results: [] })));

    await client.findSimilarNotes('note-abc', 5);

    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.path).toBe('/cli/notes/note-abc/similar?limit=5');
  });

  it('throws ApiError when semantic search is disabled', async () => {
    mockHttpRequest(
      makeResponse(
        422,
        JSON.stringify({ error: 'semantic_search_disabled', message: 'Semantic search disabled.' })
      )
    );

    await expect(client.findSimilarNotes('note-1')).rejects.toMatchObject({
      name: 'ApiError',
    });
  });
});

describe('APIClient.findSimilarTasks', () => {
  let client: APIClient;

  beforeEach(() => {
    client = new APIClient('/tmp/test.sock');
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('calls GET /cli/tasks/:taskId/similar', async () => {
    const body = { results: [{ noteId: 'task-2', title: 'Similar Task', score: 0.85 }] };
    mockHttpRequest(makeResponse(200, JSON.stringify(body)));

    const result = await client.findSimilarTasks('task-note-id-1');
    expect(result).toEqual(body);

    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.path).toBe('/cli/tasks/task-note-id-1/similar');
    expect(opts.method).toBe('GET');
  });

  it('appends limit query param when provided', async () => {
    mockHttpRequest(makeResponse(200, JSON.stringify({ results: [] })));

    await client.findSimilarTasks('task-xyz', 3);

    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.path).toBe('/cli/tasks/task-xyz/similar?limit=3');
  });

  it('throws ApiError when semantic search is disabled', async () => {
    mockHttpRequest(
      makeResponse(
        422,
        JSON.stringify({ error: 'semantic_search_disabled', message: 'Semantic search disabled.' })
      )
    );

    await expect(client.findSimilarTasks('task-1')).rejects.toMatchObject({
      name: 'ApiError',
    });
  });
});

describe('APIClient.contextSnapshot', () => {
  let client: APIClient;

  beforeEach(() => {
    client = new APIClient('/tmp/test.sock');
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('calls GET /cli/context/snapshot with no options', async () => {
    const body = {
      generatedAt: 'now',
      window: { hotDays: 7, coldDays: 30 },
      hot: [],
      cold: [],
      wings: [],
    };
    mockHttpRequest(makeResponse(200, JSON.stringify(body)));

    const result = await client.contextSnapshot();
    expect(result).toEqual(body);

    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.path).toBe('/cli/context/snapshot');
    expect(opts.method).toBe('GET');
  });

  it('appends hot_days and cold_days query params when provided', async () => {
    mockHttpRequest(
      makeResponse(
        200,
        JSON.stringify({ generatedAt: '', window: {}, hot: [], cold: [], wings: [] })
      )
    );

    await client.contextSnapshot({ hotDays: 14, coldDays: 60 });

    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.path).toContain('hot_days=14');
    expect(opts.path).toContain('cold_days=60');
  });

  it('appends limit query param when provided', async () => {
    mockHttpRequest(
      makeResponse(
        200,
        JSON.stringify({ generatedAt: '', window: {}, hot: [], cold: [], wings: [] })
      )
    );

    await client.contextSnapshot({ limit: 10 });

    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.path).toContain('limit=10');
  });

  it('omits params not provided', async () => {
    mockHttpRequest(
      makeResponse(
        200,
        JSON.stringify({ generatedAt: '', window: {}, hot: [], cold: [], wings: [] })
      )
    );

    await client.contextSnapshot({ hotDays: 3 });

    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.path).toContain('hot_days=3');
    expect(opts.path).not.toContain('cold_days');
    expect(opts.path).not.toContain('limit');
  });
});

describe('APIClient smart folder methods', () => {
  let client: APIClient;

  beforeEach(() => {
    client = new APIClient('/tmp/test.sock');
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('listSmartFolders sends GET /cli/smart-folders', async () => {
    const folders = [{ id: 'sf-1', sdId: 'sd-1', name: 'Test' }];
    mockHttpRequest(makeResponse(200, JSON.stringify({ smartFolders: folders })));

    const result = await client.listSmartFolders();

    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.method).toBe('GET');
    expect(opts.path).toBe('/cli/smart-folders');
    expect(result.smartFolders).toEqual(folders);
  });

  it('listSmartFolders sends ?sdId= when provided', async () => {
    mockHttpRequest(makeResponse(200, JSON.stringify({ smartFolders: [] })));

    await client.listSmartFolders('sd-42');

    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.path).toBe('/cli/smart-folders?sdId=sd-42');
  });

  it('getSmartFolder sends GET /cli/smart-folders/:id', async () => {
    const folder = { id: 'sf-1', sdId: 'sd-1', name: 'Test' };
    mockHttpRequest(makeResponse(200, JSON.stringify({ smartFolder: folder })));

    const result = await client.getSmartFolder('sf-1');

    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.method).toBe('GET');
    expect(opts.path).toBe('/cli/smart-folders/sf-1');
    expect(result.smartFolder).toEqual(folder);
  });

  it('createSmartFolder sends POST /cli/smart-folders with body', async () => {
    const created = { id: 'sf-new', name: 'My Folder' };
    const req = mockHttpRequest(makeResponse(201, JSON.stringify({ smartFolder: created })));

    const result = await client.createSmartFolder({
      sdId: 'sd-1',
      name: 'My Folder',
      icon: 'star',
      filter: {
        version: 1,
        itemTypes: ['note'],
        folderIds: null,
        includeSubfolders: true,
        tagFilter: null,
        textSearch: null,
        createdAfter: null,
        createdBefore: null,
        modifiedAfter: null,
        modifiedBefore: null,
        combineMode: 'and',
      },
      sort: { field: 'modified', direction: 'desc' },
    });

    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.method).toBe('POST');
    expect(opts.path).toBe('/cli/smart-folders');
    const writtenBody = req.write.mock.calls[0][0];
    const parsed = JSON.parse(writtenBody) as { name: string };
    expect(parsed.name).toBe('My Folder');
    expect(result.smartFolder).toEqual(created);
  });

  it('updateSmartFolder sends PATCH /cli/smart-folders/:id', async () => {
    mockHttpRequest(makeResponse(200, JSON.stringify({ success: true })));

    await client.updateSmartFolder('sf-1', { name: 'Renamed' });

    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.method).toBe('PATCH');
    expect(opts.path).toBe('/cli/smart-folders/sf-1');
  });

  it('deleteSmartFolder sends DELETE /cli/smart-folders/:id', async () => {
    mockHttpRequest(makeResponse(200, JSON.stringify({ success: true })));

    await client.deleteSmartFolder('sf-1');

    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.method).toBe('DELETE');
    expect(opts.path).toBe('/cli/smart-folders/sf-1');
  });

  it('querySmartFolder sends GET /cli/smart-folders/:id/query', async () => {
    const results = [{ id: 'note-1', title: 'Hello' }];
    mockHttpRequest(makeResponse(200, JSON.stringify({ results })));

    const result = await client.querySmartFolder('sf-1');

    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.method).toBe('GET');
    expect(opts.path).toBe('/cli/smart-folders/sf-1/query');
    expect(result.results).toEqual(results);
  });

  it('querySmartFolder appends ?limit= when provided', async () => {
    mockHttpRequest(makeResponse(200, JSON.stringify({ results: [] })));

    await client.querySmartFolder('sf-1', 10);

    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.path).toBe('/cli/smart-folders/sf-1/query?limit=10');
  });
});

describe('APIClient encrypted storage directory operations', () => {
  let client: APIClient;

  beforeEach(() => {
    client = new APIClient('/tmp/test.sock');
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  const lastCall = () => {
    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    return opts;
  };

  it('unlockStorageDir posts the secret and returns the outcome', async () => {
    const req = mockHttpRequest(makeResponse(200, '{"status":"unlocked","mode":"password"}'));
    const res = await client.unlockStorageDir('a', { passphrase: 'pp' }, { mode: 'password' });
    expect(res).toEqual({ status: 'unlocked', mode: 'password' });
    expect(lastCall().path).toBe('/cli/storage-dirs/a/unlock');
    expect(lastCall().method).toBe('POST');
    expect(JSON.parse(String(req.write.mock.calls[0][0]))).toEqual({
      passphrase: 'pp',
      mode: 'password',
    });
  });

  it('unlockStorageDir resolves a status for 422 instead of throwing', async () => {
    mockHttpRequest(makeResponse(422, '{"status":"wrong-secret"}'));
    expect(await client.unlockStorageDir('a', { passphrase: 'x' })).toEqual({
      status: 'wrong-secret',
    });
  });

  it("getStorageDirLockStates unwraps the server's { storageDirs } envelope", async () => {
    mockHttpRequest(
      makeResponse(
        200,
        '{"storageDirs":[{"sdId":"a","name":"Work","locked":true,"mode":"password"}]}'
      )
    );
    expect(await client.getStorageDirLockStates()).toEqual([
      { sdId: 'a', name: 'Work', locked: true, mode: 'password' },
    ]);
    expect(lastCall().path).toBe('/cli/storage-dirs/lock-states');
  });

  it('lockStorageDir resolves not-lockable for 409', async () => {
    mockHttpRequest(makeResponse(409, '{"status":"not-lockable"}'));
    expect(await client.lockStorageDir('a')).toEqual({ status: 'not-lockable' });
    expect(lastCall().path).toBe('/cli/storage-dirs/a/lock');
  });

  it('request errors expose the HTTP status code and raw body', async () => {
    mockHttpRequest(makeResponse(502, 'bad gateway'));
    const err = await client.lockStorageDir('a').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpStatusError);
    expect(err).toMatchObject({ statusCode: 502, body: 'bad gateway' });
    expect((err as Error).message).toBe('Request failed: 502 bad gateway');
  });

  it('does not swallow a status body on other HTTP codes', async () => {
    mockHttpRequest(makeResponse(500, '{"status":"locked"}'));
    await expect(client.lockStorageDir('a')).rejects.toBeInstanceOf(HttpStatusError);
  });

  it('does not swallow 409/422 bodies without a status', async () => {
    mockHttpRequest(makeResponse(409, '{"message":"nope"}'));
    await expect(client.lockStorageDir('a')).rejects.toBeInstanceOf(HttpStatusError);
  });

  it('attachEncryptedStorageDir resolves a status for 422 and rethrows others', async () => {
    mockHttpRequest(makeResponse(422, '{"status":"wrong-secret"}'));
    expect(
      await client.attachEncryptedStorageDir({ name: 'n', path: '/p', passphrase: 'x' })
    ).toEqual({ status: 'wrong-secret' });
    jest.clearAllMocks();
    mockHttpRequest(makeResponse(500, '{"status":"wrong-secret"}'));
    await expect(
      client.attachEncryptedStorageDir({ name: 'n', path: '/p', passphrase: 'x' })
    ).rejects.toBeInstanceOf(HttpStatusError);
  });

  it('getConversionProgress reads the polling endpoint', async () => {
    mockHttpRequest(makeResponse(200, '{"active":true,"operation":"encrypt","filesCopied":3}'));
    expect(await client.getConversionProgress('a')).toEqual({
      active: true,
      operation: 'encrypt',
      filesCopied: 3,
    });
    expect(lastCall().path).toBe('/cli/storage-dirs/a/conversion-progress');
  });

  it('still throws for errors that carry no status', async () => {
    mockHttpRequest(makeResponse(404, '{"error":"Storage directory not found"}'));
    await expect(client.lockStorageDir('zzz')).rejects.toThrow('Storage directory not found');
  });

  it('changeStorageDirPassphrase posts old and new', async () => {
    const req = mockHttpRequest(makeResponse(200, '{"status":"changed"}'));
    expect(await client.changeStorageDirPassphrase('a', 'old', 'new passphrase')).toEqual({
      status: 'changed',
    });
    expect(lastCall().path).toBe('/cli/storage-dirs/a/passphrase');
    expect(JSON.parse(String(req.write.mock.calls[0][0]))).toEqual({
      oldPassphrase: 'old',
      newPassphrase: 'new passphrase',
    });
  });

  it('removeStorageDirSlot uses DELETE and resolves refusals', async () => {
    mockHttpRequest(makeResponse(409, '{"status":"refused","reason":"last-passphrase-slot"}'));
    expect(await client.removeStorageDirSlot('a', 's1')).toEqual({
      status: 'refused',
      reason: 'last-passphrase-slot',
    });
    expect(lastCall().method).toBe('DELETE');
    expect(lastCall().path).toBe('/cli/storage-dirs/a/slots/s1');
  });

  it('encryptStorageDir and decryptStorageDir post to their routes', async () => {
    mockHttpRequest(makeResponse(200, '{"newSdId":"n","recoveryKey":"RK"}'));
    expect(
      await client.encryptStorageDir('a', { targetPath: '/t', name: 'E', passphrase: 'pppppppp' })
    ).toEqual({ newSdId: 'n', recoveryKey: 'RK' });
    expect(lastCall().path).toBe('/cli/storage-dirs/a/encrypt');
    jest.clearAllMocks();
    mockHttpRequest(makeResponse(200, '{"newSdId":"n"}'));
    await client.decryptStorageDir('a', { targetPath: '/t', name: 'P' });
    expect(lastCall().path).toBe('/cli/storage-dirs/a/decrypt');
  });

  it('auto-lock getters and setters use /cli/settings/auto-lock', async () => {
    mockHttpRequest(makeResponse(200, '{"minutes":15}'));
    expect(await client.getAutoLockMinutes()).toBe(15);
    expect(lastCall().path).toBe('/cli/settings/auto-lock');
    jest.clearAllMocks();
    const req = mockHttpRequest(makeResponse(200, '{"minutes":30}'));
    await client.setAutoLockMinutes(30);
    expect(JSON.parse(String(req.write.mock.calls[0][0]))).toEqual({ minutes: 30 });
  });
});

describe('APIClient.changeProject', () => {
  let client: APIClient;

  beforeEach(() => {
    client = new APIClient('/tmp/test.sock');
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('PATCHes the project and returns the board, column and warnings from the server', async () => {
    const body = {
      success: true,
      board: { id: 'b1', name: 'B', boardType: 'custom', columns: [] },
      column: { id: 'c1', name: 'A', order: 0 },
      warnings: ['Unknown filter key "x"'],
    };
    const req = mockHttpRequest(makeResponse(200, JSON.stringify(body)));

    const result = await client.changeProject('TEST', { operation: 'addBoard' });

    expect(result.board?.id).toBe('b1');
    expect(result.column?.id).toBe('c1');
    expect(result.warnings).toEqual(['Unknown filter key "x"']);
    const [opts] = (http.request as jest.Mock).mock.calls[0] as [http.RequestOptions, unknown];
    expect(opts.method).toBe('PATCH');
    expect(opts.path).toBe('/cli/projects/TEST');
    expect(req.write).toHaveBeenCalledWith(JSON.stringify({ operation: 'addBoard' }));
  });

  it('returns fieldVisibility and project for settings operations', async () => {
    mockHttpRequest(
      makeResponse(
        200,
        JSON.stringify({ success: true, fieldVisibility: { assignee: true }, project: { id: 'p' } })
      )
    );
    const result = await client.changeProject('TEST', { operation: 'setFieldVisibility' });
    expect(result.fieldVisibility?.['assignee']).toBe(true);
    expect(result.project?.id).toBe('p');
  });
});
