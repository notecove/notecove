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
