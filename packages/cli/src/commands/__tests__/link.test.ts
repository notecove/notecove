import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { InMemoryTransport } from '../../sync/in-memory-transport';
import { NodeFileSystemAdapter } from '../../sync/node-fs-adapter';
import { sendDesktopNotification } from '../../sync/desktop-notifier';
import {
  buildRemoteTargets,
  buildLocalTargets,
  validateVerifyNotifyOption,
  createRemoteLinkSession,
  announceInitialSyncOnFirstAck,
} from '../link';
import type { Frame } from '@notecove/shared';
import type { SyncLinkEvent } from '../../sync/sync-link-event';

jest.mock('../../sync/desktop-notifier', () => ({
  sendDesktopNotification: jest.fn(),
}));
const mockSendDesktopNotification = sendDesktopNotification as jest.Mock;

const execFileAsync = promisify(execFile);

function fakeBridge(handleFrame: (frame: Frame) => Promise<Frame[]>): {
  handleFrame(frame: Frame): Promise<Frame[]>;
} {
  return { handleFrame };
}

describe('buildRemoteTargets', () => {
  it('defaults remoteSdId to the local sdId and remoteDbPath to undefined when not given', () => {
    const targets = buildRemoteTargets({
      ssh: ['host1', 'host2'],
      remoteRoot: ['/root1', '/root2'],
      remoteSdId: [],
      remoteDbPath: [],
      localSdId: 'sd-local',
    });

    expect(targets).toEqual([
      { sshHost: 'host1', remoteRoot: '/root1', remoteSdId: 'sd-local', remoteDbPath: undefined },
      { sshHost: 'host2', remoteRoot: '/root2', remoteSdId: 'sd-local', remoteDbPath: undefined },
    ]);
  });

  it('pairs --remote-sd-id/--remote-db-path positionally with --ssh when all are given', () => {
    const targets = buildRemoteTargets({
      ssh: ['host1', 'host2'],
      remoteRoot: ['/root1', '/root2'],
      remoteSdId: ['sd-1', 'sd-2'],
      remoteDbPath: ['/db1', '/db2'],
      localSdId: 'sd-local',
    });

    expect(targets).toEqual([
      { sshHost: 'host1', remoteRoot: '/root1', remoteSdId: 'sd-1', remoteDbPath: '/db1' },
      { sshHost: 'host2', remoteRoot: '/root2', remoteSdId: 'sd-2', remoteDbPath: '/db2' },
    ]);
  });

  it('returns an empty list when no --ssh is given, so --local-only invocations are not rejected', () => {
    const targets = buildRemoteTargets({
      ssh: [],
      remoteRoot: [],
      remoteSdId: [],
      remoteDbPath: [],
      localSdId: 'sd',
    });
    expect(targets).toEqual([]);
  });

  it('throws when --remote-root count does not match --ssh count', () => {
    expect(() =>
      buildRemoteTargets({
        ssh: ['host1', 'host2'],
        remoteRoot: ['/root1'],
        remoteSdId: [],
        remoteDbPath: [],
        localSdId: 'sd',
      })
    ).toThrow(/--remote-root/);
  });

  it('throws when --remote-sd-id is given a partial, mismatched count', () => {
    expect(() =>
      buildRemoteTargets({
        ssh: ['host1', 'host2'],
        remoteRoot: ['/root1', '/root2'],
        remoteSdId: ['sd-1'],
        remoteDbPath: [],
        localSdId: 'sd',
      })
    ).toThrow(/--remote-sd-id/);
  });
});

describe('buildLocalTargets', () => {
  it('defaults localDbPath to undefined when --local-db-path is not given', () => {
    const targets = buildLocalTargets({
      local: ['/path/a', '/path/b'],
      localDbPath: [],
    });

    expect(targets).toEqual([
      { localPath: '/path/a', localDbPath: undefined },
      { localPath: '/path/b', localDbPath: undefined },
    ]);
  });

  it('pairs --local-db-path positionally with --local when given', () => {
    const targets = buildLocalTargets({
      local: ['/path/a', '/path/b'],
      localDbPath: ['/db-a.sqlite', '/db-b.sqlite'],
    });

    expect(targets).toEqual([
      { localPath: '/path/a', localDbPath: '/db-a.sqlite' },
      { localPath: '/path/b', localDbPath: '/db-b.sqlite' },
    ]);
  });

  it('returns an empty list when no --local is given', () => {
    expect(buildLocalTargets({ local: [], localDbPath: [] })).toEqual([]);
  });

  it('throws when --local-db-path count does not match --local count', () => {
    expect(() =>
      buildLocalTargets({
        local: ['/path/a', '/path/b'],
        localDbPath: ['/db-a.sqlite'],
      })
    ).toThrow(/--local-db-path/);
  });
});

describe('validateVerifyNotifyOption', () => {
  it('throws when --verify-notify is given without --verify-interval', () => {
    expect(() =>
      validateVerifyNotifyOption({ verifyNotify: true, verifyIntervalMs: undefined })
    ).toThrow(/--verify-notify.*--verify-interval/);
  });

  it('does not throw when --verify-notify is given together with --verify-interval', () => {
    expect(() =>
      validateVerifyNotifyOption({ verifyNotify: true, verifyIntervalMs: 60_000 })
    ).not.toThrow();
  });

  it('does not throw when --verify-interval is 0 (falsy but still "given")', () => {
    expect(() =>
      validateVerifyNotifyOption({ verifyNotify: true, verifyIntervalMs: 0 })
    ).not.toThrow();
  });

  it('does not throw when --verify-notify is omitted, regardless of --verify-interval', () => {
    expect(() =>
      validateVerifyNotifyOption({ verifyNotify: undefined, verifyIntervalMs: undefined })
    ).not.toThrow();
    expect(() =>
      validateVerifyNotifyOption({ verifyNotify: false, verifyIntervalMs: undefined })
    ).not.toThrow();
  });
});

describe('createRemoteLinkSession', () => {
  it('routes each remote through its own bridge, independent of other remotes', async () => {
    jest.useFakeTimers();
    try {
      const pairA = InMemoryTransport.createPair();
      const pairB = InMemoryTransport.createPair();
      const handledByA: Frame[] = [];
      const handledByB: Frame[] = [];

      const sessionA = createRemoteLinkSession(
        { sshHost: 'hostA', remoteRoot: '/a', remoteSdId: 'sd-a', remoteDbPath: undefined },
        {
          bridge: fakeBridge((frame) => {
            handledByA.push(frame);
            return Promise.resolve([]);
          }),
          connect: () => Promise.resolve(pairA.a),
          localInstanceId: 'local-instance',
          localSdId: 'sd-local',
        }
      );
      const sessionB = createRemoteLinkSession(
        { sshHost: 'hostB', remoteRoot: '/b', remoteSdId: 'sd-b', remoteDbPath: undefined },
        {
          bridge: fakeBridge((frame) => {
            handledByB.push(frame);
            return Promise.resolve([]);
          }),
          connect: () => Promise.resolve(pairB.a),
          localInstanceId: 'local-instance',
          localSdId: 'sd-local',
        }
      );

      sessionA.start();
      sessionB.start();
      await jest.advanceTimersByTimeAsync(0);

      await pairA.b.send({ header: { type: 'ping' }, payload: new Uint8Array(0) });
      await jest.advanceTimersByTimeAsync(0);

      expect(handledByA).toHaveLength(1);
      expect(handledByB).toHaveLength(0);

      await sessionA.stop();
      await sessionB.stop();
    } finally {
      jest.useRealTimers();
    }
  });

  it("advertises this build's supported frame-type capabilities in its own handshake (gh#111 code review: capability negotiation)", async () => {
    jest.useFakeTimers();
    try {
      const pair = InMemoryTransport.createPair();
      const received: Frame[] = [];
      pair.b.onMessage((m) => received.push(m));

      const session = createRemoteLinkSession(
        { sshHost: 'hostA', remoteRoot: '/a', remoteSdId: 'sd-a', remoteDbPath: undefined },
        {
          bridge: fakeBridge(() => Promise.resolve([])),
          connect: () => Promise.resolve(pair.a),
          localInstanceId: 'local-instance',
          localSdId: 'sd-local',
        }
      );
      session.start();
      await jest.advanceTimersByTimeAsync(0);

      expect(received).toHaveLength(1);
      expect((received[0].header as { capabilities?: string[] }).capabilities).toEqual([
        'verify',
        'diagnostic',
      ]);

      await session.stop();
    } finally {
      jest.useRealTimers();
    }
  });

  it("one remote's connect failure does not block or delay the other remote's handshake", async () => {
    jest.useFakeTimers();
    try {
      const pairB = InMemoryTransport.createPair();
      const receivedByRemoteB: Frame[] = [];
      pairB.b.onMessage((m) => receivedByRemoteB.push(m));

      const sessionA = createRemoteLinkSession(
        { sshHost: 'hostA', remoteRoot: '/a', remoteSdId: 'sd-a', remoteDbPath: undefined },
        {
          bridge: fakeBridge(() => Promise.resolve([])),
          connect: () => Promise.reject(new Error('ssh: connection refused')),
          localInstanceId: 'local-instance',
          localSdId: 'sd-local',
        }
      );
      const sessionB = createRemoteLinkSession(
        { sshHost: 'hostB', remoteRoot: '/b', remoteSdId: 'sd-b', remoteDbPath: undefined },
        {
          bridge: fakeBridge(() => Promise.resolve([])),
          connect: () => Promise.resolve(pairB.a),
          localInstanceId: 'local-instance',
          localSdId: 'sd-local',
        }
      );

      sessionA.start();
      sessionB.start();
      await jest.advanceTimersByTimeAsync(0);

      expect(sessionA.getState()).toBe('reconnecting');
      expect(sessionB.getState()).toBe('connected');
      expect(receivedByRemoteB).toHaveLength(1);
      expect((receivedByRemoteB[0].header as { instanceId: string }).instanceId).toBe(
        'local-instance'
      );

      await sessionA.stop();
      await sessionB.stop();
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not ping-pong forever when the remote replies to our handshake with its own handshake (regression)', async () => {
    // A real SyncAgentBridge's handleHandshake replies to ANY inbound handshake
    // unconditionally — this fakeBridge mirrors that one behavior to exercise the
    // same loop a real remote would trigger, without pulling in the full bridge.
    jest.useFakeTimers();
    try {
      const pair = InMemoryTransport.createPair();
      let handshakesReceivedByRemote = 0;
      pair.b.onMessage((frame) => {
        if ((frame.header as { type: string }).type !== 'handshake') return;
        handshakesReceivedByRemote++;
        void pair.b.send({
          header: { type: 'handshake', instanceId: 'remote', sdIds: ['sd-a'], watermarks: {} },
          payload: new Uint8Array(0),
        });
      });

      const session = createRemoteLinkSession(
        { sshHost: 'hostA', remoteRoot: '/a', remoteSdId: 'sd-a', remoteDbPath: undefined },
        {
          bridge: fakeBridge((frame) =>
            Promise.resolve(
              (frame.header as { type: string }).type === 'handshake'
                ? [
                    {
                      header: {
                        type: 'handshake',
                        instanceId: 'local-instance',
                        sdIds: ['sd-local'],
                        watermarks: {},
                      },
                      payload: new Uint8Array(0),
                    },
                  ]
                : []
            )
          ),
          connect: () => Promise.resolve(pair.a),
          localInstanceId: 'local-instance',
          localSdId: 'sd-local',
        }
      );

      session.start();
      await jest.advanceTimersByTimeAsync(0);

      // Exactly one handshake from the initial connect — never a second one from a
      // reply-to-a-reply loop.
      expect(handshakesReceivedByRemote).toBe(1);

      await session.stop();
    } finally {
      jest.useRealTimers();
    }
  });

  it('a rejecting bridge.handleFrame is caught and contained, never an unhandled rejection (B5 contract)', async () => {
    const rejections: unknown[] = [];
    const onUnhandledRejection = (reason: unknown): void => {
      rejections.push(reason);
    };
    process.on('unhandledRejection', onUnhandledRejection);

    const pair = InMemoryTransport.createPair();
    const session = createRemoteLinkSession(
      { sshHost: 'hostA', remoteRoot: '/a', remoteSdId: 'sd-a', remoteDbPath: undefined },
      {
        bridge: fakeBridge(() => Promise.reject(new Error('malformed frame'))),
        connect: () => Promise.resolve(pair.a),
        localInstanceId: 'local-instance',
        localSdId: 'sd-local',
      }
    );

    try {
      session.start();
      await pair.b.send({ header: { type: 'ping' }, payload: new Uint8Array(0) });
      // Give the rejected handleFrame()'s rejection a few event-loop turns to surface
      // as an unhandled rejection, if it were going to.
      for (let i = 0; i < 5; i++) {
        await new Promise((resolve) => setImmediate(resolve));
      }
      expect(rejections).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandledRejection);
      await session.stop();
    }
  });

  it('exports a diagnostic bundle on a CONFIRMED verify mismatch (gh#111 Phase 5)', async () => {
    const localRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'nc-link-bundle-local-'));
    const bundleDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nc-link-bundle-out-'));
    await fs.mkdir(path.join(localRoot, 'notes'), { recursive: true });
    await fs.writeFile(path.join(localRoot, 'notes', 'a.json'), 'hello');

    const remoteBytes = new TextEncoder().encode('remote-bytes');
    const pair = InMemoryTransport.createPair();
    pair.b.onMessage((frame) => {
      const header = frame.header as { type: string };
      if (header.type === 'verify-request') {
        void pair.b.send({
          header: {
            type: 'verify-response',
            sdId: 'sd-a',
            files: [{ path: 'notes/a.json', size: 999 }],
            dirs: [],
          },
          payload: new Uint8Array(0),
        });
      } else if (header.type === 'diagnostic-request') {
        void pair.b.send({
          header: {
            type: 'diagnostic-response',
            sdId: 'sd-a',
            watermarks: { sdId: 'sd-a', key: { state: 'unencrypted' }, destinations: [] },
            crdtHealth: '{"remote":true}',
            files: [{ path: 'notes/a.json', len: remoteBytes.length }],
          },
          payload: remoteBytes,
        });
      }
    });

    const verifyEvents: Array<{ classification: string }> = [];
    const localDiagnostics = jest.fn().mockResolvedValue({
      watermarks: { sdId: 'sd-a', key: { state: 'unencrypted' }, destinations: [] },
      crdtHealth: '{"local":true}',
    });

    const session = createRemoteLinkSession(
      { sshHost: 'hostA', remoteRoot: '/a', remoteSdId: 'sd-a', remoteDbPath: undefined },
      {
        bridge: fakeBridge(() => Promise.resolve([])),
        connect: () => Promise.resolve(pair.a),
        localInstanceId: 'local-instance',
        localSdId: 'sd-a',
        disk: new NodeFileSystemAdapter(),
        root: localRoot,
        verifyIntervalMs: 999_999_999,
        recheckDelayMs: 10,
        verifyBundleDir: bundleDir,
        localDiagnostics,
        onEvent: (_host, event) => {
          if (event.type === 'verify') verifyEvents.push(event);
        },
      }
    );

    try {
      session.start();
      await new Promise((resolve) => setTimeout(resolve, 20));

      session.triggerVerify('sd-a');

      let bundleFile: string | undefined;
      for (let i = 0; i < 100 && !bundleFile; i++) {
        const entries = await fs.readdir(bundleDir);
        bundleFile = entries.find((f) => f.endsWith('.tar.gz'));
        if (!bundleFile) await new Promise((resolve) => setTimeout(resolve, 20));
      }

      expect(bundleFile).toBeDefined();
      expect(verifyEvents).toHaveLength(1);
      expect(verifyEvents[0]).toMatchObject({ classification: 'confirmed' });
      expect(localDiagnostics).toHaveBeenCalledWith('sd-a');

      const { stdout } = await execFileAsync('tar', [
        '-xzOf',
        path.join(bundleDir, bundleFile!),
        'diff-report.json',
      ]);
      expect(JSON.parse(stdout)).toMatchObject({ sdId: 'sd-a', changed: ['notes/a.json'] });
    } finally {
      await session.stop();
      await fs.rm(localRoot, { recursive: true, force: true });
      await fs.rm(bundleDir, { recursive: true, force: true });
    }
  });

  it('cancels an in-flight diagnostic-request on disconnect, rather than leaving it hanging until its own 30s timeout (gh#111 code review: no teardown on disconnect)', async () => {
    const localRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'nc-link-cancel-local-'));
    await fs.mkdir(path.join(localRoot, 'notes'), { recursive: true });
    await fs.writeFile(path.join(localRoot, 'notes', 'a.json'), 'hello');

    const pair = InMemoryTransport.createPair();
    let sawDiagnosticRequest = false;
    pair.b.onMessage((frame) => {
      const header = frame.header as { type: string };
      if (header.type === 'verify-request') {
        void pair.b.send({
          header: {
            type: 'verify-response',
            sdId: 'sd-a',
            files: [{ path: 'notes/a.json', size: 999 }],
            dirs: [],
          },
          payload: new Uint8Array(0),
        });
      } else if (header.type === 'diagnostic-request') {
        sawDiagnosticRequest = true;
      }
      // Deliberately never answers diagnostic-request, so the correlator's request()
      // stays pending until something tears it down.
    });

    const localDiagnostics = jest.fn().mockResolvedValue({
      watermarks: { sdId: 'sd-a', key: { state: 'unencrypted' }, destinations: [] },
      crdtHealth: '{"local":true}',
    });

    const session = createRemoteLinkSession(
      { sshHost: 'hostA', remoteRoot: '/a', remoteSdId: 'sd-a', remoteDbPath: undefined },
      {
        bridge: fakeBridge(() => Promise.resolve([])),
        connect: () => Promise.resolve(pair.a),
        localInstanceId: 'local-instance',
        localSdId: 'sd-a',
        disk: new NodeFileSystemAdapter(),
        root: localRoot,
        verifyIntervalMs: 999_999_999,
        recheckDelayMs: 10,
        verifyBundleDir: '/does-not-matter-never-reached',
        localDiagnostics,
        onEvent: () => undefined,
      }
    );

    const stderrSpy = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      session.start();
      await new Promise((resolve) => setTimeout(resolve, 20));

      session.triggerVerify('sd-a');
      // Wait for the confirmed-mismatch path to fire its diagnostic-request (which the
      // remote above never answers), rather than a single fixed sleep -- under CI load the
      // verify round trip + mismatch classification can take longer than a short timeout.
      for (let i = 0; i < 100 && !sawDiagnosticRequest; i++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(sawDiagnosticRequest).toBe(true);

      await session.stop();
      // stop() sets state 'stopped', which createRemoteLinkSession's onStateChange
      // uses to cancel the still-pending diagnostic-request -- surfacing as the
      // bundle-export path's onError, logged to stderr, rather than hanging silently
      // until the correlator's own 30s timeout.
      const logged = stderrSpy.mock.calls.map((args) => String(args[0])).join('');
      expect(logged).toMatch(/error exporting diagnostic bundle.*cancelled/);
    } finally {
      stderrSpy.mockRestore();
      await fs.rm(localRoot, { recursive: true, force: true });
    }
  });

  describe('gh#112: --verify-notify desktop notification on a CONFIRMED mismatch', () => {
    beforeEach(() => {
      mockSendDesktopNotification.mockReset();
      mockSendDesktopNotification.mockResolvedValue(undefined);
    });

    it('fires a desktop notification with counts and sdId only, never actual paths', async () => {
      const localRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'nc-link-notify-local-'));
      await fs.mkdir(path.join(localRoot, 'notes'), { recursive: true });
      await fs.writeFile(path.join(localRoot, 'notes', 'secret-path.json'), 'hello');

      const pair = InMemoryTransport.createPair();
      pair.b.onMessage((frame) => {
        const header = frame.header as { type: string };
        if (header.type === 'verify-request') {
          void pair.b.send({
            header: { type: 'verify-response', sdId: 'sd-a', files: [], dirs: [] },
            payload: new Uint8Array(0),
          });
        }
      });

      const session = createRemoteLinkSession(
        { sshHost: 'hostA', remoteRoot: '/a', remoteSdId: 'sd-a', remoteDbPath: undefined },
        {
          bridge: fakeBridge(() => Promise.resolve([])),
          connect: () => Promise.resolve(pair.a),
          localInstanceId: 'local-instance',
          localSdId: 'sd-a',
          disk: new NodeFileSystemAdapter(),
          root: localRoot,
          verifyIntervalMs: 999_999_999,
          recheckDelayMs: 10,
          verifyNotify: true,
          onEvent: () => undefined,
        }
      );

      try {
        session.start();
        await new Promise((resolve) => setTimeout(resolve, 20));
        session.triggerVerify('sd-a');

        for (let i = 0; i < 100 && mockSendDesktopNotification.mock.calls.length === 0; i++) {
          await new Promise((resolve) => setTimeout(resolve, 20));
        }

        expect(mockSendDesktopNotification).toHaveBeenCalledTimes(1);
        const [notification] = mockSendDesktopNotification.mock.calls[0] as [
          { title: string; message: string },
        ];
        expect(notification.title + notification.message).toContain('sd-a');
        expect(notification.title + notification.message).not.toContain('secret-path.json');
      } finally {
        await session.stop();
        await fs.rm(localRoot, { recursive: true, force: true });
      }
    });

    it('never notifies when --verify-notify is not given', async () => {
      const localRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'nc-link-no-notify-local-'));
      await fs.mkdir(path.join(localRoot, 'notes'), { recursive: true });
      await fs.writeFile(path.join(localRoot, 'notes', 'a.json'), 'hello');

      const pair = InMemoryTransport.createPair();
      let sawDiagnosticRequest = false;
      pair.b.onMessage((frame) => {
        const header = frame.header as { type: string };
        if (header.type === 'verify-request') {
          void pair.b.send({
            header: { type: 'verify-response', sdId: 'sd-a', files: [], dirs: [] },
            payload: new Uint8Array(0),
          });
        } else if (header.type === 'diagnostic-request') {
          sawDiagnosticRequest = true;
        }
      });

      const session = createRemoteLinkSession(
        { sshHost: 'hostA', remoteRoot: '/a', remoteSdId: 'sd-a', remoteDbPath: undefined },
        {
          bridge: fakeBridge(() => Promise.resolve([])),
          connect: () => Promise.resolve(pair.a),
          localInstanceId: 'local-instance',
          localSdId: 'sd-a',
          disk: new NodeFileSystemAdapter(),
          root: localRoot,
          verifyIntervalMs: 999_999_999,
          recheckDelayMs: 10,
          onEvent: () => undefined,
        }
      );

      try {
        session.start();
        await new Promise((resolve) => setTimeout(resolve, 20));
        session.triggerVerify('sd-a');

        // No diagnostic-request is ever sent for this scenario (no verifyBundleDir either),
        // so there's no confirmed-mismatch signal to poll on directly -- wait out a window
        // comfortably longer than the recheck delay instead, then assert nothing fired.
        await new Promise((resolve) => setTimeout(resolve, 200));

        expect(mockSendDesktopNotification).not.toHaveBeenCalled();
        expect(sawDiagnosticRequest).toBe(false);
      } finally {
        await session.stop();
        await fs.rm(localRoot, { recursive: true, force: true });
      }
    });

    it('logs a stderr warning, but does not crash the session, if the notifier rejects', async () => {
      mockSendDesktopNotification.mockRejectedValue(new Error('boom'));

      const localRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'nc-link-notify-err-local-'));
      await fs.mkdir(path.join(localRoot, 'notes'), { recursive: true });
      await fs.writeFile(path.join(localRoot, 'notes', 'a.json'), 'hello');

      const pair = InMemoryTransport.createPair();
      pair.b.onMessage((frame) => {
        const header = frame.header as { type: string };
        if (header.type === 'verify-request') {
          void pair.b.send({
            header: { type: 'verify-response', sdId: 'sd-a', files: [], dirs: [] },
            payload: new Uint8Array(0),
          });
        }
      });

      const session = createRemoteLinkSession(
        { sshHost: 'hostA', remoteRoot: '/a', remoteSdId: 'sd-a', remoteDbPath: undefined },
        {
          bridge: fakeBridge(() => Promise.resolve([])),
          connect: () => Promise.resolve(pair.a),
          localInstanceId: 'local-instance',
          localSdId: 'sd-a',
          disk: new NodeFileSystemAdapter(),
          root: localRoot,
          verifyIntervalMs: 999_999_999,
          recheckDelayMs: 10,
          verifyNotify: true,
          onEvent: () => undefined,
        }
      );

      const stderrSpy = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
      try {
        session.start();
        await new Promise((resolve) => setTimeout(resolve, 20));
        session.triggerVerify('sd-a');

        for (let i = 0; i < 100 && mockSendDesktopNotification.mock.calls.length === 0; i++) {
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        // Give the rejected promise's .catch a tick to run before asserting.
        await new Promise((resolve) => setTimeout(resolve, 20));

        const logged = stderrSpy.mock.calls.map((args) => String(args[0])).join('');
        expect(logged).toMatch(/error sending desktop notification.*boom/);
        expect(session.getReconnectAttempt()).toBe(0);
      } finally {
        stderrSpy.mockRestore();
        await session.stop();
        await fs.rm(localRoot, { recursive: true, force: true });
      }
    });
  });
});

describe('announceInitialSyncOnFirstAck', () => {
  function setup(): {
    logged: Array<{ host: string; event: SyncLinkEvent }>;
    lines: string[];
    logEvent: (host: string, event: SyncLinkEvent) => void;
  } {
    const logged: Array<{ host: string; event: SyncLinkEvent }> = [];
    const lines: string[] = [];
    const logEvent = announceInitialSyncOnFirstAck(
      (host, event) => logged.push({ host, event }),
      (line) => lines.push(line)
    );
    return { logged, lines, logEvent };
  }

  it('passes every event through unchanged', () => {
    const { logged, logEvent } = setup();

    const event: SyncLinkEvent = { type: 'heartbeat', direction: 'ping-sent' };
    logEvent('host1', event);

    expect(logged).toEqual([{ host: 'host1', event }]);
  });

  it('announces initial-sync-complete the first time an ack is received for a host', () => {
    const { logged, lines, logEvent } = setup();

    logEvent('host1', {
      type: 'ack',
      direction: 'received',
      sdId: 'sd1',
      activitySeq: 3,
      deletionSeq: 0,
    });

    expect(logged).toEqual([
      {
        host: 'host1',
        event: { type: 'ack', direction: 'received', sdId: 'sd1', activitySeq: 3, deletionSeq: 0 },
      },
      { host: 'host1', event: { type: 'initial-sync-complete', sdId: 'sd1' } },
    ]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('host1');
    expect(lines[0]).toContain('sd1');
    expect(lines[0]).toMatch(/initial sync complete/i);
  });

  it('does not announce again on a later ack received for the same host', () => {
    const { logged, lines, logEvent } = setup();

    logEvent('host1', {
      type: 'ack',
      direction: 'received',
      sdId: 'sd1',
      activitySeq: 1,
      deletionSeq: 0,
    });
    logEvent('host1', {
      type: 'ack',
      direction: 'received',
      sdId: 'sd1',
      activitySeq: 2,
      deletionSeq: 0,
    });

    const announcements = logged.filter((entry) => entry.event.type === 'initial-sync-complete');
    expect(announcements).toHaveLength(1);
    expect(lines).toHaveLength(1);
  });

  it('tracks each host independently', () => {
    const { logged, logEvent } = setup();

    logEvent('host1', {
      type: 'ack',
      direction: 'received',
      sdId: 'sd1',
      activitySeq: 1,
      deletionSeq: 0,
    });
    logEvent('host2', {
      type: 'ack',
      direction: 'received',
      sdId: 'sd1',
      activitySeq: 1,
      deletionSeq: 0,
    });

    const announcements = logged.filter((entry) => entry.event.type === 'initial-sync-complete');
    expect(announcements).toEqual([
      { host: 'host1', event: { type: 'initial-sync-complete', sdId: 'sd1' } },
      { host: 'host2', event: { type: 'initial-sync-complete', sdId: 'sd1' } },
    ]);
  });

  it('does not announce on an ack we sent (confirming we processed the peer, not vice versa)', () => {
    const { logged, lines, logEvent } = setup();

    logEvent('host1', {
      type: 'ack',
      direction: 'sent',
      sdId: 'sd1',
      activitySeq: 1,
      deletionSeq: 0,
    });

    expect(logged.filter((entry) => entry.event.type === 'initial-sync-complete')).toEqual([]);
    expect(lines).toEqual([]);
  });

  it('does not announce on non-ack events', () => {
    const { logged, lines, logEvent } = setup();

    logEvent('host1', {
      type: 'sync-batch',
      direction: 'received',
      sdId: 'sd1',
      fileCount: 3,
      totalBytes: 100,
    });

    expect(logged.filter((entry) => entry.event.type === 'initial-sync-complete')).toEqual([]);
    expect(lines).toEqual([]);
  });
});
