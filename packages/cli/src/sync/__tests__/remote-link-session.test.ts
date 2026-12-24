import { InMemoryTransport } from '../in-memory-transport';
import {
  RemoteLinkSession,
  DEFAULT_BACKOFF_SCHEDULE_MS,
  DEFAULT_POLL_INTERVAL_MS,
  type RemoteLinkState,
} from '../remote-link-session';
import type { Transport, TransportMessage } from '../transport';

function localHandshake(): TransportMessage {
  return {
    header: { type: 'handshake', instanceId: 'local', sdIds: ['sd-1'], watermarks: {} },
    payload: new Uint8Array(0),
  };
}

describe('RemoteLinkSession', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('sends a handshake immediately after connecting', async () => {
    const { a: local, b: remote } = InMemoryTransport.createPair();
    const received: TransportMessage[] = [];
    remote.onMessage((m) => received.push(m));

    const session = new RemoteLinkSession({
      connect: () => Promise.resolve(local),
      localHandshake: localHandshake(),
      sdIds: ['sd-1'],
    });

    session.start();
    await jest.advanceTimersByTimeAsync(0);

    expect(received).toEqual([localHandshake()]);
    expect(session.getState()).toBe<RemoteLinkState>('connected');
    await session.stop();
  });

  it('sends a ping every heartbeatIntervalMs once connected', async () => {
    const { a: local, b: remote } = InMemoryTransport.createPair();
    const pings: TransportMessage[] = [];
    remote.onMessage((m) => {
      if ((m.header as { type: string }).type === 'ping') pings.push(m);
    });

    const session = new RemoteLinkSession({
      connect: () => Promise.resolve(local),
      localHandshake: localHandshake(),
      sdIds: ['sd-1'],
      heartbeatIntervalMs: 10_000,
    });
    session.start();
    await jest.advanceTimersByTimeAsync(0);

    await jest.advanceTimersByTimeAsync(10_000);
    expect(pings).toHaveLength(1);
    await jest.advanceTimersByTimeAsync(10_000);
    expect(pings).toHaveLength(2);

    await session.stop();
  });

  it('fires onHeartbeatSent once per ping, before the ping is actually sent (C9)', async () => {
    const { a: local, b: remote } = InMemoryTransport.createPair();
    const pings: TransportMessage[] = [];
    remote.onMessage((m) => {
      if ((m.header as { type: string }).type === 'ping') pings.push(m);
    });
    const heartbeatsSent: number[] = [];

    const session = new RemoteLinkSession({
      connect: () => Promise.resolve(local),
      localHandshake: localHandshake(),
      sdIds: ['sd-1'],
      heartbeatIntervalMs: 10_000,
      onHeartbeatSent: () => heartbeatsSent.push(pings.length),
    });
    session.start();
    await jest.advanceTimersByTimeAsync(0);

    await jest.advanceTimersByTimeAsync(10_000);
    // Fired before the ping it accompanies was received on the other end.
    expect(heartbeatsSent).toEqual([0]);
    expect(pings).toHaveLength(1);

    await jest.advanceTimersByTimeAsync(10_000);
    expect(heartbeatsSent).toEqual([0, 1]);

    await session.stop();
  });

  it('sends a sync-request for each configured SD every pollIntervalMs', async () => {
    const { a: local, b: remote } = InMemoryTransport.createPair();
    const requests: TransportMessage[] = [];
    remote.onMessage((m) => {
      if ((m.header as { type: string }).type === 'sync-request') requests.push(m);
    });

    const session = new RemoteLinkSession({
      connect: () => Promise.resolve(local),
      localHandshake: localHandshake(),
      sdIds: ['sd-1', 'sd-2'],
      pollIntervalMs: 5_000,
    });
    session.start();
    await jest.advanceTimersByTimeAsync(0);

    await jest.advanceTimersByTimeAsync(5_000);
    expect(requests.map((m) => m.header)).toEqual([
      { type: 'sync-request', sdId: 'sd-1' },
      { type: 'sync-request', sdId: 'sd-2' },
    ]);

    await session.stop();
  });

  it('forwards non-housekeeping inbound frames via onMessage', async () => {
    const { a: local, b: remote } = InMemoryTransport.createPair();
    const forwarded: TransportMessage[] = [];

    const session = new RemoteLinkSession({
      connect: () => Promise.resolve(local),
      localHandshake: localHandshake(),
      sdIds: ['sd-1'],
      onMessage: (m) => forwarded.push(m),
    });
    session.start();
    await jest.advanceTimersByTimeAsync(0);

    const ack: TransportMessage = {
      header: { type: 'ack', sdId: 'sd-1', watermark: { activitySeq: 1, deletionSeq: 0 } },
      payload: new Uint8Array(0),
    };
    await remote.send(ack);
    await jest.advanceTimersByTimeAsync(0);

    expect(forwarded).toEqual([ack]);
    await session.stop();
  });

  it('send() forwards a frame to the remote over the current transport', async () => {
    const { a: local, b: remote } = InMemoryTransport.createPair();
    const received: TransportMessage[] = [];
    remote.onMessage((m) => received.push(m));

    const session = new RemoteLinkSession({
      connect: () => Promise.resolve(local),
      localHandshake: localHandshake(),
      sdIds: ['sd-1'],
    });
    session.start();
    await jest.advanceTimersByTimeAsync(0);
    received.length = 0; // drop the initial handshake

    const ack: TransportMessage = {
      header: { type: 'ack', sdId: 'sd-1', watermark: { activitySeq: 1, deletionSeq: 0 } },
      payload: new Uint8Array(0),
    };
    await session.send(ack);
    await jest.advanceTimersByTimeAsync(0);

    expect(received).toEqual([ack]);
    await session.stop();
  });

  it('send() rejects when not connected', async () => {
    const session = new RemoteLinkSession({
      connect: () => new Promise(() => undefined), // never resolves — stays 'connecting'
      localHandshake: localHandshake(),
      sdIds: ['sd-1'],
    });
    session.start();

    await expect(
      session.send({ header: { type: 'ping' }, payload: new Uint8Array(0) })
    ).rejects.toThrow(/not connected/);
  });

  it('send() triggers the same reconnect handling as any other send failure', async () => {
    const { a: local } = InMemoryTransport.createPair();
    const states: RemoteLinkState[] = [];

    const session = new RemoteLinkSession({
      connect: () => Promise.resolve(local),
      localHandshake: localHandshake(),
      sdIds: ['sd-1'],
      onStateChange: (s) => states.push(s),
    });
    session.start();
    await jest.advanceTimersByTimeAsync(0);
    expect(session.getState()).toBe<RemoteLinkState>('connected');

    await local.close(); // closing makes any further send() on it reject

    await expect(
      session.send({ header: { type: 'ping' }, payload: new Uint8Array(0) })
    ).rejects.toThrow();
    expect(session.getState()).toBe<RemoteLinkState>('reconnecting');

    await session.stop();
  });

  it('reconnects with exponential backoff after a transport error', async () => {
    let connectCount = 0;
    const pairs: Array<ReturnType<typeof InMemoryTransport.createPair>> = [];
    const states: RemoteLinkState[] = [];

    const session = new RemoteLinkSession({
      connect: () => {
        connectCount++;
        const pair = InMemoryTransport.createPair();
        pairs.push(pair);
        return Promise.resolve(pair.a);
      },
      localHandshake: localHandshake(),
      sdIds: ['sd-1'],
      onStateChange: (s) => states.push(s),
    });

    session.start();
    await jest.advanceTimersByTimeAsync(0);
    expect(connectCount).toBe(1);
    expect(session.getState()).toBe<RemoteLinkState>('connected');

    // Simulate the remote side dropping: fire an error on the first pair's local transport.
    pairs[0].a.simulateFailure(new Error('connection reset'));
    await jest.advanceTimersByTimeAsync(0);
    expect(session.getState()).toBe<RemoteLinkState>('reconnecting');
    expect(session.getReconnectAttempt()).toBe(1);

    // First backoff: 5s. Nothing happens before then.
    await jest.advanceTimersByTimeAsync(DEFAULT_BACKOFF_SCHEDULE_MS[0] - 1);
    expect(connectCount).toBe(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(connectCount).toBe(2);
    expect(session.getState()).toBe<RemoteLinkState>('connected');
    expect(session.getReconnectAttempt()).toBe(0);

    await session.stop();
  });

  it('does not reset the backoff counter on a connect whose handshake send never succeeds (regression: a remote command dying right after spawn must not look like a healthy connect)', async () => {
    // Mirrors `ssh-frame`'s real failure mode: `connect()` resolves as soon as the local
    // `ssh` process spawns, which says nothing about whether the remote command actually
    // started — if it dies immediately, every send (starting with the handshake) rejects.
    let connectCount = 0;
    const session = new RemoteLinkSession({
      connect: () => {
        connectCount++;
        const transport: Transport = {
          send: () => Promise.reject(new Error('EPIPE: remote closed')),
          onMessage: () => undefined,
          onError: () => undefined,
          close: () => Promise.resolve(),
        };
        return Promise.resolve(transport);
      },
      localHandshake: localHandshake(),
      sdIds: ['sd-1'],
    });

    session.start();
    await jest.advanceTimersByTimeAsync(0);
    expect(connectCount).toBe(1);
    expect(session.getReconnectAttempt()).toBe(1);

    // Without the fix, each "successful" (but doomed) connect wipes reconnectAttempt
    // back to 0 before the handshake send's rejection is even observed, so backoff never
    // escalates past the schedule's first rung.
    await jest.advanceTimersByTimeAsync(DEFAULT_BACKOFF_SCHEDULE_MS[0]);
    expect(connectCount).toBe(2);
    expect(session.getReconnectAttempt()).toBe(2);

    await jest.advanceTimersByTimeAsync(DEFAULT_BACKOFF_SCHEDULE_MS[1]);
    expect(connectCount).toBe(3);
    expect(session.getReconnectAttempt()).toBe(3);

    await session.stop();
  });

  it('caps backoff delay at the schedule maximum across repeated failures', async () => {
    let connectCount = 0;

    const session = new RemoteLinkSession({
      connect: () => {
        connectCount++;
        // Always fail to connect, to walk through the whole backoff schedule.
        return Promise.reject(new Error('refused'));
      },
      localHandshake: localHandshake(),
      sdIds: ['sd-1'],
    });

    session.start();
    await jest.advanceTimersByTimeAsync(0);
    expect(connectCount).toBe(1);

    for (const delay of DEFAULT_BACKOFF_SCHEDULE_MS) {
      await jest.advanceTimersByTimeAsync(delay);
    }
    expect(connectCount).toBe(1 + DEFAULT_BACKOFF_SCHEDULE_MS.length);

    // Beyond the schedule, delay stays capped at the last entry rather than growing further
    // or resetting.
    const capped = DEFAULT_BACKOFF_SCHEDULE_MS[DEFAULT_BACKOFF_SCHEDULE_MS.length - 1];
    const before = connectCount;
    await jest.advanceTimersByTimeAsync(capped - 1);
    expect(connectCount).toBe(before);
    await jest.advanceTimersByTimeAsync(1);
    expect(connectCount).toBe(before + 1);

    await session.stop();
  });

  it('treats heartbeat silence as a dead connection and reconnects', async () => {
    let connectCount = 0;
    const session = new RemoteLinkSession({
      connect: () => {
        connectCount++;
        const pair = InMemoryTransport.createPair();
        return Promise.resolve(pair.a);
      },
      localHandshake: localHandshake(),
      sdIds: ['sd-1'],
      heartbeatIntervalMs: 10_000,
      heartbeatTimeoutMs: 30_000,
    });

    session.start();
    await jest.advanceTimersByTimeAsync(0);
    expect(connectCount).toBe(1);

    // No inbound traffic at all (the peer never replies) for heartbeatTimeoutMs: dead.
    await jest.advanceTimersByTimeAsync(30_000);
    expect(session.getState()).toBe<RemoteLinkState>('reconnecting');

    await session.stop();
  });

  it('isolates one remote failing from another remote session entirely', async () => {
    let connectCountB = 0;
    const pairsA: Array<ReturnType<typeof InMemoryTransport.createPair>> = [];

    const sessionA = new RemoteLinkSession({
      connect: () => {
        const pair = InMemoryTransport.createPair();
        pairsA.push(pair);
        return Promise.resolve(pair.a);
      },
      localHandshake: localHandshake(),
      sdIds: ['sd-1'],
    });
    const { a: localB, b: remoteB } = InMemoryTransport.createPair();
    const sessionB = new RemoteLinkSession({
      connect: () => {
        connectCountB++;
        return Promise.resolve(localB);
      },
      localHandshake: localHandshake(),
      sdIds: ['sd-1'],
    });
    const pingsOnB: TransportMessage[] = [];
    remoteB.onMessage((m) => {
      if ((m.header as { type: string }).type === 'ping') pingsOnB.push(m);
    });

    sessionA.start();
    sessionB.start();
    await jest.advanceTimersByTimeAsync(0);
    expect(sessionA.getState()).toBe<RemoteLinkState>('connected');
    expect(sessionB.getState()).toBe<RemoteLinkState>('connected');

    // A's transport dies; B must be completely unaffected.
    pairsA[0].a.simulateFailure(new Error('A is down'));
    await jest.advanceTimersByTimeAsync(0);
    expect(sessionA.getState()).toBe<RemoteLinkState>('reconnecting');
    expect(sessionB.getState()).toBe<RemoteLinkState>('connected');
    expect(connectCountB).toBe(1);

    // B keeps heartbeating normally while A is busy backing off.
    await jest.advanceTimersByTimeAsync(10_000);
    expect(pingsOnB.length).toBeGreaterThanOrEqual(1);
    expect(sessionB.getState()).toBe<RemoteLinkState>('connected');

    await sessionA.stop();
    await sessionB.stop();
  });

  it('stop() clears timers and never reconnects afterward', async () => {
    let connectCount = 0;
    const session = new RemoteLinkSession({
      connect: () => {
        connectCount++;
        const pair = InMemoryTransport.createPair();
        return Promise.resolve(pair.a);
      },
      localHandshake: localHandshake(),
      sdIds: ['sd-1'],
      heartbeatIntervalMs: 10_000,
      pollIntervalMs: 5_000,
    });

    session.start();
    await jest.advanceTimersByTimeAsync(0);
    expect(connectCount).toBe(1);

    await session.stop();
    expect(session.getState()).toBe<RemoteLinkState>('stopped');

    await jest.advanceTimersByTimeAsync(120_000);
    expect(connectCount).toBe(1);
    expect(session.getState()).toBe<RemoteLinkState>('stopped');
  });

  it('does not reconnect after stop() even if connect() resolves late', async () => {
    let resolveConnect: ((t: Transport) => void) | undefined;
    const session = new RemoteLinkSession({
      connect: () =>
        new Promise<Transport>((resolve) => {
          resolveConnect = resolve;
        }),
      localHandshake: localHandshake(),
      sdIds: ['sd-1'],
    });

    session.start();
    await session.stop();
    expect(session.getState()).toBe<RemoteLinkState>('stopped');

    const pair = InMemoryTransport.createPair();
    resolveConnect?.(pair.a);
    await jest.advanceTimersByTimeAsync(0);

    expect(session.getState()).toBe<RemoteLinkState>('stopped');
  });

  // E1 (Phase E: file-watch-triggered proactive push). `triggerPoll` lets an fs-watch
  // event on the local SD do immediately what a poll tick already does, instead of
  // waiting for the (now-lengthened, backstop-only) `pollIntervalMs`. `triggerPoll`
  // does not exist on `RemoteLinkSession` yet — E2 implements it.
  describe('triggerPoll', () => {
    it('immediately sends a sync-request for the given sdId without waiting for pollIntervalMs', async () => {
      const { a: local, b: remote } = InMemoryTransport.createPair();
      const requests: TransportMessage[] = [];
      remote.onMessage((m) => {
        if ((m.header as { type: string }).type === 'sync-request') requests.push(m);
      });

      const session = new RemoteLinkSession({
        connect: () => Promise.resolve(local),
        localHandshake: localHandshake(),
        sdIds: ['sd-1', 'sd-2'],
        pollIntervalMs: 60_000,
      });
      session.start();
      await jest.advanceTimersByTimeAsync(0);

      session.triggerPoll('sd-1');
      await jest.advanceTimersByTimeAsync(0);

      expect(requests.map((m) => m.header)).toEqual([{ type: 'sync-request', sdId: 'sd-1' }]);

      await session.stop();
    });

    it('invokes onPoll for the triggered sdId, same as a regular poll tick', async () => {
      const { a: local } = InMemoryTransport.createPair();
      const polled: string[] = [];

      const session = new RemoteLinkSession({
        connect: () => Promise.resolve(local),
        localHandshake: localHandshake(),
        sdIds: ['sd-1'],
        pollIntervalMs: 60_000,
        onPoll: (sdId) => polled.push(sdId),
      });
      session.start();
      await jest.advanceTimersByTimeAsync(0);

      session.triggerPoll('sd-1');
      await jest.advanceTimersByTimeAsync(0);

      expect(polled).toEqual(['sd-1']);
      await session.stop();
    });

    it('is a no-op when not yet connected, rather than throwing', async () => {
      const session = new RemoteLinkSession({
        connect: () => new Promise(() => {}),
        localHandshake: localHandshake(),
        sdIds: ['sd-1'],
      });
      session.start();
      await jest.advanceTimersByTimeAsync(0);

      expect(session.getState()).toBe<RemoteLinkState>('connecting');
      expect(() => session.triggerPoll('sd-1')).not.toThrow();

      await session.stop();
    });
  });

  // E1: the periodic poll becomes a pure backstop against a missed fs-watch event once
  // Phase E lands, so its default interval is lengthened (it was 5s, tuned for being the
  // *only* sync trigger). `DEFAULT_POLL_INTERVAL_MS` is not exported yet — E2 exports it
  // and raises its value.
  describe('backstop poll interval (Phase E)', () => {
    it('defaults to a lengthened interval now that fs-watch triggers immediate syncs', () => {
      expect(DEFAULT_POLL_INTERVAL_MS).toBeGreaterThanOrEqual(30_000);
    });

    it('still eventually sends a sync-request via the backstop poll if triggerPoll is never called', async () => {
      const { a: local, b: remote } = InMemoryTransport.createPair();
      const requests: TransportMessage[] = [];
      remote.onMessage((m) => {
        if ((m.header as { type: string }).type === 'sync-request') requests.push(m);
      });

      const session = new RemoteLinkSession({
        connect: () => Promise.resolve(local),
        localHandshake: localHandshake(),
        sdIds: ['sd-1'],
        // This bare pair never echoes anything back, so nothing ever resets the
        // dead-man timer (unlike a real connection, where the remote's own replies do)
        // — give it enough headroom that it doesn't fire before the backstop poll this
        // test is actually exercising.
        heartbeatTimeoutMs: DEFAULT_POLL_INTERVAL_MS + 10_000,
      });
      session.start();
      await jest.advanceTimersByTimeAsync(0);

      await jest.advanceTimersByTimeAsync(DEFAULT_POLL_INTERVAL_MS);
      expect(requests).toHaveLength(1);

      await session.stop();
    });
  });

  // gh#111 Phase 4: --verify-interval is opt-in (off by default) -- `verifyIntervalMs`
  // being omitted must never start a timer or send anything. `verifyTimer` does not
  // exist on `RemoteLinkSession` yet.
  describe('verify timer (gh#111 Phase 4)', () => {
    it('sends a verify-request for each configured SD every verifyIntervalMs', async () => {
      const { a: local, b: remote } = InMemoryTransport.createPair();
      const requests: TransportMessage[] = [];
      remote.onMessage((m) => {
        if ((m.header as { type: string }).type === 'verify-request') requests.push(m);
      });

      const session = new RemoteLinkSession({
        connect: () => Promise.resolve(local),
        localHandshake: localHandshake(),
        sdIds: ['sd-1', 'sd-2'],
        verifyIntervalMs: 60_000,
        // This bare pair never echoes anything back, so nothing ever resets the
        // dead-man timer; give it enough headroom that it doesn't fire before the
        // verify tick this test is actually exercising (default heartbeatTimeoutMs is
        // 30s, well under the 60s verify interval).
        heartbeatTimeoutMs: 70_000,
      });
      session.start();
      await jest.advanceTimersByTimeAsync(0);

      await jest.advanceTimersByTimeAsync(60_000);
      expect(requests.map((m) => m.header)).toEqual([
        { type: 'verify-request', sdId: 'sd-1', includeHashes: false },
        { type: 'verify-request', sdId: 'sd-2', includeHashes: false },
      ]);

      await session.stop();
    });

    it('requests hashes when verifyHash is set', async () => {
      const { a: local, b: remote } = InMemoryTransport.createPair();
      const requests: TransportMessage[] = [];
      remote.onMessage((m) => {
        if ((m.header as { type: string }).type === 'verify-request') requests.push(m);
      });

      const session = new RemoteLinkSession({
        connect: () => Promise.resolve(local),
        localHandshake: localHandshake(),
        sdIds: ['sd-1'],
        verifyIntervalMs: 60_000,
        verifyHash: true,
        heartbeatTimeoutMs: 70_000,
      });
      session.start();
      await jest.advanceTimersByTimeAsync(0);

      await jest.advanceTimersByTimeAsync(60_000);
      expect(requests.map((m) => m.header)).toEqual([
        { type: 'verify-request', sdId: 'sd-1', includeHashes: true },
      ]);

      await session.stop();
    });

    it('never starts a verify timer when verifyIntervalMs is omitted (off by default)', async () => {
      const { a: local, b: remote } = InMemoryTransport.createPair();
      const requests: TransportMessage[] = [];
      remote.onMessage((m) => {
        if ((m.header as { type: string }).type === 'verify-request') requests.push(m);
      });

      const session = new RemoteLinkSession({
        connect: () => Promise.resolve(local),
        localHandshake: localHandshake(),
        sdIds: ['sd-1'],
      });
      session.start();
      await jest.advanceTimersByTimeAsync(0);

      await jest.advanceTimersByTimeAsync(10 * 60_000);
      expect(requests).toHaveLength(0);

      await session.stop();
    });

    it('still starts the verify timer when verifyIntervalMs is 0, not just when omitted (gh#111 code review: truthiness bug)', async () => {
      // A genuine 0ms `setInterval` fires on every tick without the virtual clock ever
      // advancing, which makes `jest.advanceTimersByTimeAsync` loop forever under fake
      // timers (Node's real timers clamp a 0ms delay to ~1ms, but jest's fake-timer
      // implementation does not). So rather than letting the timer actually fire, this
      // asserts directly that `setInterval` was scheduled at all with `0` as the
      // delay -- which is exactly what the `!== undefined` fix (replacing a truthiness
      // check that treated `0` as "unset") is responsible for.
      const { a: local } = InMemoryTransport.createPair();
      const setIntervalSpy = jest.spyOn(global, 'setInterval');

      const session = new RemoteLinkSession({
        connect: () => Promise.resolve(local),
        localHandshake: localHandshake(),
        sdIds: ['sd-1'],
        verifyIntervalMs: 0,
        heartbeatTimeoutMs: 70_000,
      });
      session.start();
      // Flush the `connect().then(onConnected)` microtask chain WITHOUT advancing the
      // fake clock at all -- `jest.advanceTimersByTimeAsync(0)` (used elsewhere in this
      // file to do the same thing) also runs any timer already due at virtual-time 0,
      // which for a genuine 0ms interval means it fires and reschedules itself at the
      // same virtual time forever.
      await Promise.resolve();
      await Promise.resolve();

      expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 0);

      setIntervalSpy.mockRestore();
      await session.stop();
    });

    it('fires onVerifyTick once per verify-request tick', async () => {
      const { a: local } = InMemoryTransport.createPair();
      const ticked: string[] = [];

      const session = new RemoteLinkSession({
        connect: () => Promise.resolve(local),
        localHandshake: localHandshake(),
        sdIds: ['sd-1'],
        verifyIntervalMs: 60_000,
        onVerifyTick: (sdId) => ticked.push(sdId),
        heartbeatTimeoutMs: 130_000,
      });
      session.start();
      await jest.advanceTimersByTimeAsync(0);

      await jest.advanceTimersByTimeAsync(60_000);
      expect(ticked).toEqual(['sd-1']);
      await jest.advanceTimersByTimeAsync(60_000);
      expect(ticked).toEqual(['sd-1', 'sd-1']);

      await session.stop();
    });
  });

  describe('triggerVerify', () => {
    it('immediately sends a verify-request for the given sdId without waiting for verifyIntervalMs', async () => {
      const { a: local, b: remote } = InMemoryTransport.createPair();
      const requests: TransportMessage[] = [];
      remote.onMessage((m) => {
        if ((m.header as { type: string }).type === 'verify-request') requests.push(m);
      });

      const session = new RemoteLinkSession({
        connect: () => Promise.resolve(local),
        localHandshake: localHandshake(),
        sdIds: ['sd-1'],
        verifyIntervalMs: 60_000,
      });
      session.start();
      await jest.advanceTimersByTimeAsync(0);

      session.triggerVerify('sd-1');
      await jest.advanceTimersByTimeAsync(0);

      expect(requests.map((m) => m.header)).toEqual([
        { type: 'verify-request', sdId: 'sd-1', includeHashes: false },
      ]);

      await session.stop();
    });

    it('invokes onVerifyTick for the triggered sdId, same as a regular verify tick', async () => {
      const { a: local } = InMemoryTransport.createPair();
      const ticked: string[] = [];

      const session = new RemoteLinkSession({
        connect: () => Promise.resolve(local),
        localHandshake: localHandshake(),
        sdIds: ['sd-1'],
        onVerifyTick: (sdId) => ticked.push(sdId),
      });
      session.start();
      await jest.advanceTimersByTimeAsync(0);

      session.triggerVerify('sd-1');
      await jest.advanceTimersByTimeAsync(0);

      expect(ticked).toEqual(['sd-1']);
      await session.stop();
    });

    it('is a no-op when not yet connected, rather than throwing', async () => {
      const session = new RemoteLinkSession({
        connect: () => new Promise(() => {}),
        localHandshake: localHandshake(),
        sdIds: ['sd-1'],
      });
      session.start();
      await jest.advanceTimersByTimeAsync(0);

      expect(session.getState()).toBe<RemoteLinkState>('connecting');
      expect(() => session.triggerVerify('sd-1')).not.toThrow();

      await session.stop();
    });
  });
});
