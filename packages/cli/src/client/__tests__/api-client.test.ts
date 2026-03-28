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
