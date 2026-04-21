/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */
import http from 'http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createMcpServer } from './server.js';

interface PortServerOptions {
  port: number;
  host: string;
  secret: string;
}

interface PortServerResult {
  server: http.Server;
  port: number;
}

/**
 * Start the MCP server in HTTP port mode with Bearer token authentication.
 *
 * The server binds to `host` (default 127.0.0.1) and requires every request
 * to carry `Authorization: Bearer <secret>`. Requests without a valid token
 * receive a 401 response before any MCP processing.
 */
export async function startPortServer(options: PortServerOptions): Promise<PortServerResult> {
  const { port, host, secret } = options;

  const mcpServer = createMcpServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  await mcpServer.connect(transport);

  const httpServer = http.createServer((req, res) => {
    // Bearer token auth — reject anything without the correct secret
    const authHeader = req.headers['authorization'] ?? '';
    const expectedHeader = `Bearer ${secret}`;
    if (authHeader !== expectedHeader) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }

    transport.handleRequest(req, res).catch((err: unknown) => {
      if (!res.headersSent) {
        res.writeHead(500);
      }
      res.end();
      console.error('MCP transport error:', err);
    });
  });

  await new Promise<void>((resolve) => httpServer.listen(port, host, resolve));

  const addr = httpServer.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;

  return { server: httpServer, port: actualPort };
}
