import http from 'http';
import { APIClient, ApiError } from '../api-client';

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
    write: jest.fn(),
    end: jest.fn(),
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
