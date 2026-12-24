import * as fsSync from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Readable, PassThrough } from 'node:stream';
import { encodeFrame, tryDecodeFrame, type Frame } from '@notecove/shared';
import { pumpFrames, attachProactivePush } from '../sync-agent';

function collectFrames(output: PassThrough): Frame[] {
  const frames: Frame[] = [];
  let buffer = Buffer.alloc(0);
  output.on('data', (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const decoded = tryDecodeFrame(buffer, 0);
      if (!decoded) break;
      buffer = buffer.subarray(decoded.bytesRead);
      frames.push(decoded.frame);
    }
  });
  return frames;
}

describe('pumpFrames', () => {
  it('decodes frames split across multiple stream chunks and writes back replies', async () => {
    const pingBytes = encodeFrame({ type: 'ping' });
    // Split the single encoded frame into two chunks to exercise buffering.
    const chunk1 = pingBytes.subarray(0, 3);
    const chunk2 = pingBytes.subarray(3);

    const input = new Readable({ read() {} });
    const output = new PassThrough();
    const received = collectFrames(output);

    const bridge = {
      handleFrame: jest.fn((frame: Frame) => {
        expect(frame.header).toEqual({ type: 'ping' });
        return Promise.resolve([{ header: { type: 'pong' }, payload: new Uint8Array(0) }]);
      }),
    };

    const pumping = pumpFrames(bridge, input, output);

    input.push(Buffer.from(chunk1));
    input.push(Buffer.from(chunk2));
    input.push(null);

    await pumping;

    expect(bridge.handleFrame).toHaveBeenCalledTimes(1);
    expect(received).toEqual([{ header: { type: 'pong' }, payload: new Uint8Array(0) }]);
  });

  it('decodes two frames delivered in a single chunk', async () => {
    const combined = Buffer.concat([
      Buffer.from(encodeFrame({ type: 'ping' })),
      Buffer.from(encodeFrame({ type: 'ping' })),
    ]);

    const input = new Readable({ read() {} });
    const output = new PassThrough();
    const received = collectFrames(output);

    const bridge = {
      handleFrame: jest.fn(() =>
        Promise.resolve([{ header: { type: 'pong' }, payload: new Uint8Array(0) }])
      ),
    };

    const pumping = pumpFrames(bridge, input, output);
    input.push(combined);
    input.push(null);

    await pumping;

    expect(bridge.handleFrame).toHaveBeenCalledTimes(2);
    expect(received).toHaveLength(2);
  });

  it('rejects when the bridge rejects, surfacing the error to the caller', async () => {
    const input = new Readable({ read() {} });
    const output = new PassThrough();

    const bridge = {
      handleFrame: jest.fn(() => Promise.reject<Frame[]>(new Error('boom'))),
    };

    const pumping = pumpFrames(bridge, input, output);
    input.push(Buffer.from(encodeFrame({ type: 'ping' })));
    input.push(null);

    await expect(pumping).rejects.toThrow('boom');
  });

  // Crash-containment regression guard (gh#111 Phase 3). The ADR's Failure-Signaling
  // Contract requires that a bad frame (e.g. an unknown type, like `verify-request` sent
  // to a not-yet-upgraded peer) surface as a per-connection error, never an uncaught
  // exception/unhandled rejection. The test above already covers the *end* of the
  // contract (pumpFrames's returned promise rejects once `input` ends) but only because
  // it pushes EOF immediately after the bad frame -- that masks the real bug: before the
  // fix, the rejected `chain` promise had no handler attached until `input`'s `'end'`
  // event fired (`void processBuffered()` discarded it), so on a live connection that
  // stays open past the bad frame, Node's unhandled-rejection detector fires first and
  // (on Node >=15, by default) terminates the process outright -- before pumpFrames ever
  // gets the chance to reject in a way its caller could catch. This test keeps the
  // stream open for a couple of microtask turns after the bad frame, asserting no
  // `unhandledRejection` fires in that window, before finally ending the stream and
  // confirming pumpFrames still rejects as the earlier test expects.
  it('does not raise an unhandledRejection while the stream stays open after a bad frame', async () => {
    const input = new Readable({ read() {} });
    const output = new PassThrough();

    const bridge = {
      handleFrame: jest.fn(() =>
        Promise.reject<Frame[]>(
          new Error('Malformed sync frame header: unknown frame type "verify-request"')
        )
      ),
    };

    const unhandledRejections: unknown[] = [];
    const onUnhandledRejection = (reason: unknown): void => {
      unhandledRejections.push(reason);
    };
    process.on('unhandledRejection', onUnhandledRejection);

    try {
      const pumping = pumpFrames(bridge, input, output);
      input.push(Buffer.from(encodeFrame({ type: 'verify-request', sdId: 'sd-a' })));

      // Let Node's unhandled-rejection microtask checkpoint run several times while the
      // stream is still open -- the exact window the pre-fix implementation left exposed.
      for (let i = 0; i < 5; i++) {
        await new Promise((resolve) => setImmediate(resolve));
      }
      expect(unhandledRejections).toEqual([]);

      input.push(null);
      await expect(pumping).rejects.toThrow(/unknown frame type/);
    } finally {
      process.off('unhandledRejection', onUnhandledRejection);
    }
  });
});

// E1 (Phase E: file-watch-triggered proactive push). `notecove sync-agent`'s
// `pumpFrames` loop is purely reactive to inbound frames on stdin — it has no mechanism
// to write to stdout on its own initiative. `attachProactivePush` is the new entry point
// that lets an fs-watch event on the local SD's activity log trigger a `sync-request`
// into the bridge immediately (same frame shape the poller on the `notecove link` side
// already sends) and push whatever the bridge replies with straight to `output`, without
// any inbound frame arriving first. Neither it nor its dependency, `watchActivityLog`
// (see `../../sync/activity-log-watcher.ts`), exists yet — E2 implements both.
describe('attachProactivePush', () => {
  function mkTempDir(label: string): string {
    return fsSync.mkdtempSync(path.join(os.tmpdir(), `nc-sync-agent-proactive-push-${label}-`));
  }

  function rmTempDir(targetDir: string): void {
    fsSync.rmSync(targetDir, { recursive: true, force: true });
  }

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // Polls instead of a fixed sleep: under heavy parallel-test CPU contention, a fixed
  // wait can elapse before the real fs.watch event + debounce + handleFrame microtask
  // chain actually completes, producing a flaky failure despite correct behavior.
  // `retrigger`, when given, re-pokes the filesystem every `retriggerEveryMs` while still
  // waiting: fs.watch is a best-effort primitive that can silently drop an event outright
  // (not merely deliver it late — see activity-log-watcher.test.ts's analogous helper,
  // which this mirrors), and under heavy load even a 20000ms timeout was observed to
  // expire with zero fs.watch delivery. Safe to use for a calledTimes(1)-style assertion
  // because any extra write that lands before the debounced callback fires just resets
  // the same debounce window rather than producing an extra call; retriggering stops the
  // moment the predicate goes true.
  async function waitFor(
    predicate: () => boolean,
    options?: { timeoutMs?: number; retrigger?: () => void; retriggerEveryMs?: number }
  ): Promise<void> {
    const timeoutMs = options?.timeoutMs ?? 20000;
    const retriggerEveryMs = options?.retriggerEveryMs ?? 2000;
    const deadline = Date.now() + timeoutMs;
    let nextRetrigger = Date.now() + retriggerEveryMs;
    while (!predicate()) {
      if (Date.now() >= deadline) {
        throw new Error(`waitFor: condition not met within ${timeoutMs}ms`);
      }
      if (options?.retrigger && Date.now() >= nextRetrigger) {
        options.retrigger();
        nextRetrigger = Date.now() + retriggerEveryMs;
      }
      await sleep(10);
    }
  }

  // Tracked here (rather than a local `const` in each test) so afterEach can always close
  // it, even when an assertion or waitFor throws mid-test — otherwise a failed test under
  // CPU-contention flakiness leaks its fs.watch handle/debounce timer, which keeps Jest's
  // worker alive after the run completes ("Jest did not exit one second after the test run
  // has completed").
  let dir: string | undefined;
  let handle: ReturnType<typeof attachProactivePush> | undefined;

  afterEach(() => {
    handle?.close();
    if (dir) rmTempDir(dir);
    dir = undefined;
    handle = undefined;
  });

  // waitFor's own budget is 20000ms; Jest's 5000ms default test timeout was killing the
  // test before waitFor ever got the chance to use that budget under full-CI contention
  // (8000ms was still observed to time out under heavy full-monorepo `pnpm test` load).
  it('pushes the bridge-produced frames to output when the watched directory changes, with no inbound frame', async () => {
    dir = mkTempDir('push');
    const output = new PassThrough();
    const received = collectFrames(output);

    const pong: Frame = { header: { type: 'pong' }, payload: new Uint8Array(0) };
    const bridge = {
      handleFrame: jest.fn((frame: Frame) => {
        expect(frame.header).toEqual({ type: 'sync-request', sdId: 'sd-1' });
        return Promise.resolve([pong]);
      }),
    };

    handle = attachProactivePush(bridge, 'sd-1', dir, output, { debounceMs: 20 });

    const file = path.join(dir, 'activity-000001.log');
    fsSync.writeFileSync(file, 'line one\n');
    await waitFor(() => (bridge.handleFrame as jest.Mock).mock.calls.length > 0, {
      retrigger: () => fsSync.appendFileSync(file, 'retrigger\n'),
    });
    await waitFor(() => received.length > 0);

    expect(bridge.handleFrame).toHaveBeenCalledTimes(1);
    expect(received).toEqual([pong]);
  }, 30000);

  it('debounces a burst of rapid local writes into a single proactive sync-request', async () => {
    dir = mkTempDir('debounce');
    const output = new PassThrough();

    const bridge = {
      handleFrame: jest.fn(() =>
        Promise.resolve([{ header: { type: 'pong' }, payload: new Uint8Array(0) }])
      ),
    };

    // debounceMs is well above the inter-write sleeps so that, even if full-monorepo CPU
    // contention stretches those sleeps well past their nominal 20ms, each write still
    // lands inside the same debounce window (see activity-log-watcher.test.ts's analogous
    // burst test for the same fix and rationale).
    handle = attachProactivePush(bridge, 'sd-1', dir, output, { debounceMs: 500 });

    const file = path.join(dir, 'activity-000001.log');
    fsSync.writeFileSync(file, 'line one\n');
    await sleep(20);
    fsSync.appendFileSync(file, 'line two\n');
    await sleep(20);
    fsSync.appendFileSync(file, 'line three\n');
    await waitFor(() => (bridge.handleFrame as jest.Mock).mock.calls.length > 0, {
      retrigger: () => fsSync.appendFileSync(file, 'retrigger\n'),
    });
    // Give any (incorrect) extra debounced firing a further chance to land before asserting.
    await sleep(600);

    expect(bridge.handleFrame).toHaveBeenCalledTimes(1);
  }, 30000);

  it('does not push anything once closed', async () => {
    dir = mkTempDir('closed');
    const output = new PassThrough();

    const bridge = { handleFrame: jest.fn(() => Promise.resolve<Frame[]>([])) };

    handle = attachProactivePush(bridge, 'sd-1', dir, output, { debounceMs: 20 });
    handle.close();

    fsSync.writeFileSync(path.join(dir, 'activity-000001.log'), 'line one\n');
    await sleep(200);

    expect(bridge.handleFrame).not.toHaveBeenCalled();
  });
});
