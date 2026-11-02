import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { encodeFrame, tryDecodeFrame } from '@notecove/shared';
import { connectSshFrameTransport, buildSshArgs } from '../ssh-frame-transport';
import type { ChildProcessLike } from '../process-frame-transport';

class FakeChildProcess extends EventEmitter implements ChildProcessLike {
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  killed = false;
  kill(): boolean {
    this.killed = true;
    this.emit('exit', null, 'SIGTERM');
    return true;
  }
}

describe('buildSshArgs', () => {
  it('builds a single shell-quoted remote command after the host', () => {
    const args = buildSshArgs({ host: 'myhost', remoteRoot: '/data/sd', sdId: 'sd-1' });
    expect(args).toEqual([
      'myhost',
      "'notecove' 'sync-agent' '--root' '/data/sd' '--sd-id' 'sd-1'",
    ]);
  });

  it('quotes a root path containing a space', () => {
    const args = buildSshArgs({
      host: 'myhost',
      remoteRoot: '/data/my sd',
      sdId: 'sd-1',
    });
    expect(args[1]).toContain("'/data/my sd'");
  });

  it('escapes an embedded single quote', () => {
    const args = buildSshArgs({ host: 'myhost', remoteRoot: "/data/o'brien", sdId: 'sd-1' });
    expect(args[1]).toContain("/data/o'\\''brien");
  });

  it('includes extra ssh args before the host', () => {
    const args = buildSshArgs({
      host: 'myhost',
      remoteRoot: '/data/sd',
      sdId: 'sd-1',
      sshArgs: ['-p', '2222'],
    });
    expect(args.slice(0, 3)).toEqual(['-p', '2222', 'myhost']);
  });

  it('includes --db-path and the secret flag when provided', () => {
    const args = buildSshArgs({
      host: 'myhost',
      remoteRoot: '/data/sd',
      sdId: 'sd-1',
      remoteDbPath: '/data/db.sqlite',
      remoteSecretFlag: '--passphrase-stdin',
    });
    expect(args[1]).toBe(
      "'notecove' 'sync-agent' '--root' '/data/sd' '--sd-id' 'sd-1' '--db-path' '/data/db.sqlite' '--passphrase-stdin'"
    );
  });

  it('pins the resolved node binary via NOTECOVE_NODE_BIN when remoteNodePath is given', () => {
    // `ensureRemoteCliReady` resolves and caches a specific, verified `nodePath` on the
    // remote (bootstrapping a private Node runtime when none is on PATH). The remote
    // `notecove` command is a bash wrapper (see bundle.mjs), not a Node-loadable script,
    // so it can't be invoked as `<nodePath> notecove ...` — that fails instantly with a
    // shell-syntax error since `node` tries to parse bash as JS. Instead, the verified
    // path is exported as NOTECOVE_NODE_BIN, which the wrapper's own _nc_find_node()
    // checks before falling back to a PATH/nvm/fnm probe that a non-login SSH session
    // might resolve differently (or not at all) from what was actually verified.
    const args = buildSshArgs({
      host: 'myhost',
      remoteRoot: '/data/sd',
      sdId: 'sd-1',
      remoteNodePath: '/home/user/.notecove/node-runtime/bin/node',
    });
    expect(args[1]).toBe(
      "env 'NOTECOVE_NODE_BIN=/home/user/.notecove/node-runtime/bin/node' " +
        "'notecove' 'sync-agent' '--root' '/data/sd' '--sd-id' 'sd-1'"
    );
  });

  it('shell-quotes an embedded single quote in remoteNodePath', () => {
    const args = buildSshArgs({
      host: 'myhost',
      remoteRoot: '/data/sd',
      sdId: 'sd-1',
      remoteNodePath: "/home/o'brien/bin/node",
    });
    expect(args[1]).toContain("NOTECOVE_NODE_BIN=/home/o'\\''brien/bin/node");
  });
});

describe('connectSshFrameTransport', () => {
  it('spawns ssh with the composed args and returns a working Transport', async () => {
    const proc = new FakeChildProcess();
    const spawnFn = jest.fn().mockReturnValue(proc);

    const transport = await connectSshFrameTransport({
      host: 'myhost',
      remoteRoot: '/data/sd',
      sdId: 'sd-1',
      spawnFn,
    });

    expect(spawnFn).toHaveBeenCalledWith('ssh', [
      'myhost',
      "'notecove' 'sync-agent' '--root' '/data/sd' '--sd-id' 'sd-1'",
    ]);

    const received = new Promise((resolve) => transport.onMessage(resolve));
    const pingBytes = encodeFrame({ type: 'ping' });
    proc.stdout.write(Buffer.from(pingBytes));
    expect(await received).toEqual({ header: { type: 'ping' }, payload: new Uint8Array(0) });

    await transport.send({ header: { type: 'pong' }, payload: new Uint8Array(0) });
    const written = proc.stdin.read() as Buffer;
    const decoded = tryDecodeFrame(written, 0);
    expect(decoded?.frame.header).toEqual({ type: 'pong' });
  });

  it('respects a custom ssh command', async () => {
    const proc = new FakeChildProcess();
    const spawnFn = jest.fn().mockReturnValue(proc);

    await connectSshFrameTransport({
      host: 'myhost',
      remoteRoot: '/data/sd',
      sdId: 'sd-1',
      sshCommand: '/usr/local/bin/ssh',
      spawnFn,
    });

    expect(spawnFn).toHaveBeenCalledWith('/usr/local/bin/ssh', expect.anything());
  });

  it('writes the remote secret as a single stdin line before any frame traffic', async () => {
    const proc = new FakeChildProcess();
    const spawnFn = jest.fn().mockReturnValue(proc);

    await connectSshFrameTransport({
      host: 'myhost',
      remoteRoot: '/data/sd',
      sdId: 'sd-1',
      remoteSecretFlag: '--passphrase-stdin',
      remoteSecretStdinLine: 'super-secret-passphrase',
      spawnFn,
    });

    expect((proc.stdin.read() as Buffer).toString()).toBe('super-secret-passphrase\n');
  });
});
