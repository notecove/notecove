import net from 'net';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { APIClient, TimeoutError } from '../api-client';

/**
 * Mirrors gh#116's `silent.py` repro directly: a real Unix-domain-socket
 * listener that accepts connections and never writes a response. Exercises
 * the actual Node `http`/`net` stack (not a mocked `http` module), which is
 * the only way to validate `req.setTimeout` behavior on a Unix domain socket.
 */
describe('APIClient timeout — real Unix socket integration', () => {
  let tmpDir: string;
  let socketPath: string;
  let server: net.Server;
  let acceptedSockets: net.Socket[];

  beforeEach((done) => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-timeout-'));
    socketPath = path.join(tmpDir, 'test.sock');
    acceptedSockets = [];
    // Accept connections but never read or write anything — the request
    // just sits there, exactly like the issue's repro.
    server = net.createServer((socket) => {
      acceptedSockets.push(socket);
    });
    server.listen(socketPath, done);
  });

  afterEach((done) => {
    // The client's own request may still hold its socket open if the
    // timeout under test didn't destroy it (e.g. pre-fix RED state) —
    // forcibly tear down both ends so the test suite can't hang.
    for (const socket of acceptedSockets) {
      socket.destroy();
    }
    server.close(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      done();
    });
  });

  it('rejects with a TimeoutError instead of hanging when the socket never responds', async () => {
    const client = new APIClient(socketPath, undefined, 100);
    await expect(client.healthCheck()).rejects.toBeInstanceOf(TimeoutError);
  }, 3000);
});
