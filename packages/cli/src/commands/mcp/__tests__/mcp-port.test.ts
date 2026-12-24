import http from 'http';
import { startPortServer } from '../port-server.js';

/**
 * Phase 2: Port mode (TCP + auth) tests.
 * Tests that the HTTP server:
 *  - Binds to 127.0.0.1 by default
 *  - Rejects requests without a valid Authorization header (401)
 *  - Accepts requests with the correct Bearer token
 */
describe('MCP port server', () => {
  let server: http.Server;
  let port: number;
  const testSecret = 'test-secret-abc123';

  beforeEach(async () => {
    process.env.NOTECOVE_BIN = 'echo';
    const result = await startPortServer({ port: 0, host: '127.0.0.1', secret: testSecret });
    server = result.server;
    port = result.port;
  });

  afterEach(async () => {
    delete process.env.NOTECOVE_BIN;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('binds to 127.0.0.1', () => {
    const addr = server.address();
    expect(addr).toBeTruthy();
    expect(typeof addr).toBe('object');
    expect((addr as { address: string }).address).toBe('127.0.0.1');
  });

  it('rejects requests without Authorization header with 401', async () => {
    const status = await makeRequest(port, '/mcp', undefined);
    expect(status).toBe(401);
  });

  it('rejects requests with wrong token with 401', async () => {
    const status = await makeRequest(port, '/mcp', 'wrong-secret');
    expect(status).toBe(401);
  });

  it('accepts requests with correct Bearer token', async () => {
    // A valid MCP initialize POST should not return 401
    const status = await makeRequest(port, '/mcp', testSecret);
    expect(status).not.toBe(401);
  });
});

function makeRequest(port: number, path: string, secret: string | undefined): Promise<number> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    };
    if (secret) {
      headers['Authorization'] = `Bearer ${secret}`;
    }

    const body = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'test', version: '1.0' },
      },
    });

    headers['Content-Length'] = Buffer.byteLength(body).toString();

    const req = http.request(
      { hostname: '127.0.0.1', port, path, method: 'POST', headers },
      (res) => resolve(res.statusCode ?? 0)
    );
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}
