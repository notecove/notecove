/* eslint-disable */
// Mock @hono/node-server for Jest — the real package is an optional peer dep
// used only by @modelcontextprotocol/sdk's Node.js HTTP transport adapter.
// Tests that exercise the HTTP server layer don't need actual Hono internals.
const getRequestListener = (handler) => {
  return (req, res) => {
    // Minimal Node→WebStandard shim: build a Request, call handler, write Response
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', async () => {
      const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined;
      const url = `http://${req.headers.host ?? 'localhost'}${req.url ?? '/'}`;
      const webReq = new Request(url, {
        method: req.method,
        headers: Object.fromEntries(
          Object.entries(req.headers)
            .filter(([, v]) => v !== undefined)
            .map(([k, v]) => [k, Array.isArray(v) ? v.join(',') : String(v)])
        ),
        body: body && body.length > 0 ? body : undefined,
      });

      try {
        const webRes = await handler(webReq);
        res.writeHead(webRes.status, Object.fromEntries(webRes.headers.entries()));
        const buf = await webRes.arrayBuffer();
        res.end(Buffer.from(buf));
      } catch (err) {
        res.writeHead(500);
        res.end(String(err));
      }
    });
  };
};

module.exports = { getRequestListener };
