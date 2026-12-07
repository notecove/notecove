import { VerifyMonitor, DEFAULT_RECHECK_DELAY_MS } from '../verify-monitor';
import type { SdManifest } from '../sd-manifest';

function manifest(files: { path: string; size: number }[] = [], dirs: string[] = []): SdManifest {
  return { files, dirs };
}

describe('VerifyMonitor (gh#111 Phase 4)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('does nothing further when the response matches the local manifest', async () => {
    const onTransient = jest.fn();
    const onConfirmed = jest.fn();
    const local = manifest([{ path: 'notes/a.json', size: 10 }]);

    const monitor = new VerifyMonitor({
      sdId: 'sd-1',
      sendVerifyRequest: jest.fn(),
      buildLocalManifest: () => Promise.resolve(local),
      onTransient,
      onConfirmed,
    });

    monitor.noteSent();
    await monitor.handleResponse(manifest([{ path: 'notes/a.json', size: 10 }]));

    expect(onTransient).not.toHaveBeenCalled();
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it('ignores a verify-response when no pass is in flight (unsolicited/stale)', async () => {
    const onTransient = jest.fn();
    const onConfirmed = jest.fn();
    const monitor = new VerifyMonitor({
      sdId: 'sd-1',
      sendVerifyRequest: jest.fn(),
      buildLocalManifest: () => Promise.resolve(manifest([{ path: 'x', size: 1 }])),
      onTransient,
      onConfirmed,
    });

    // noteSent() was never called.
    await monitor.handleResponse(manifest());

    expect(onTransient).not.toHaveBeenCalled();
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it('on a mismatch, schedules exactly one recheck after recheckDelayMs rather than acting immediately', async () => {
    const sendVerifyRequest = jest.fn();
    const onTransient = jest.fn();
    const onConfirmed = jest.fn();
    const monitor = new VerifyMonitor({
      sdId: 'sd-1',
      sendVerifyRequest,
      buildLocalManifest: () => Promise.resolve(manifest([{ path: 'notes/a.json', size: 10 }])),
      onTransient,
      onConfirmed,
      recheckDelayMs: 5_000,
    });

    monitor.noteSent();
    await monitor.handleResponse(manifest([{ path: 'notes/a.json', size: 999 }]));

    // Not acted on immediately, and the recheck is self-driven -- not sent yet.
    expect(onTransient).not.toHaveBeenCalled();
    expect(onConfirmed).not.toHaveBeenCalled();
    expect(sendVerifyRequest).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(5_000);
    expect(sendVerifyRequest).toHaveBeenCalledWith('sd-1');
    expect(sendVerifyRequest).toHaveBeenCalledTimes(1);
  });

  it('classifies as transient when the recheck shows the diff resolved', async () => {
    const onTransient = jest.fn();
    const onConfirmed = jest.fn();
    const monitor = new VerifyMonitor({
      sdId: 'sd-1',
      sendVerifyRequest: jest.fn(),
      buildLocalManifest: () => Promise.resolve(manifest([{ path: 'notes/a.json', size: 10 }])),
      onTransient,
      onConfirmed,
      recheckDelayMs: 5_000,
    });

    monitor.noteSent();
    await monitor.handleResponse(manifest([{ path: 'notes/a.json', size: 999 }]));
    await jest.advanceTimersByTimeAsync(5_000);
    // Recheck's response: now resolved.
    await monitor.handleResponse(manifest([{ path: 'notes/a.json', size: 10 }]));

    expect(onConfirmed).not.toHaveBeenCalled();
    expect(onTransient).toHaveBeenCalledTimes(1);
    const diff = onTransient.mock.calls[0][0];
    expect(diff.changed).toEqual(['notes/a.json']);
  });

  it('classifies as confirmed when the recheck still shows a mismatch', async () => {
    const onTransient = jest.fn();
    const onConfirmed = jest.fn();
    const monitor = new VerifyMonitor({
      sdId: 'sd-1',
      sendVerifyRequest: jest.fn(),
      buildLocalManifest: () => Promise.resolve(manifest([{ path: 'notes/a.json', size: 10 }])),
      onTransient,
      onConfirmed,
      recheckDelayMs: 5_000,
    });

    monitor.noteSent();
    await monitor.handleResponse(manifest([{ path: 'notes/a.json', size: 999 }]));
    await jest.advanceTimersByTimeAsync(5_000);
    await monitor.handleResponse(manifest([{ path: 'notes/a.json', size: 999 }]));

    expect(onTransient).not.toHaveBeenCalled();
    expect(onConfirmed).toHaveBeenCalledTimes(1);
    const diff = onConfirmed.mock.calls[0][0];
    expect(diff.changed).toEqual(['notes/a.json']);
  });

  it('passes the local and remote manifests used for the recheck diff to onConfirmed (gh#111 Phase 5)', async () => {
    const onConfirmed = jest.fn();
    const local = manifest([{ path: 'notes/a.json', size: 10 }]);
    const remote = manifest([{ path: 'notes/a.json', size: 999 }]);
    const monitor = new VerifyMonitor({
      sdId: 'sd-1',
      sendVerifyRequest: jest.fn(),
      buildLocalManifest: () => Promise.resolve(local),
      onConfirmed,
      recheckDelayMs: 5_000,
    });

    monitor.noteSent();
    await monitor.handleResponse(remote);
    await jest.advanceTimersByTimeAsync(5_000);
    await monitor.handleResponse(remote);

    expect(onConfirmed).toHaveBeenCalledTimes(1);
    const [, calledLocal, calledRemote] = onConfirmed.mock.calls[0];
    expect(calledLocal).toBe(local);
    expect(calledRemote).toBe(remote);
  });

  it('a fresh noteSent() cancels a pending recheck rather than racing with it', async () => {
    const sendVerifyRequest = jest.fn();
    const onTransient = jest.fn();
    const onConfirmed = jest.fn();
    const monitor = new VerifyMonitor({
      sdId: 'sd-1',
      sendVerifyRequest,
      buildLocalManifest: () => Promise.resolve(manifest([{ path: 'a', size: 1 }])),
      onTransient,
      onConfirmed,
      recheckDelayMs: 5_000,
    });

    monitor.noteSent();
    await monitor.handleResponse(manifest([{ path: 'a', size: 2 }])); // mismatch -> recheck scheduled

    monitor.noteSent(); // a regular tick fires again before the recheck
    await jest.advanceTimersByTimeAsync(10_000);

    // The superseded recheck never fired its own send.
    expect(sendVerifyRequest).not.toHaveBeenCalled();

    // The new cycle's response is classified fresh, independent of the old mismatch.
    await monitor.handleResponse(manifest([{ path: 'a', size: 1 }]));
    expect(onTransient).not.toHaveBeenCalled();
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it('defaults recheckDelayMs when not given', async () => {
    expect(DEFAULT_RECHECK_DELAY_MS).toBeGreaterThan(0);

    const sendVerifyRequest = jest.fn();
    const monitor = new VerifyMonitor({
      sdId: 'sd-1',
      sendVerifyRequest,
      buildLocalManifest: () => Promise.resolve(manifest([{ path: 'a', size: 1 }])),
    });

    monitor.noteSent();
    await monitor.handleResponse(manifest([{ path: 'a', size: 2 }]));

    await jest.advanceTimersByTimeAsync(DEFAULT_RECHECK_DELAY_MS - 1);
    expect(sendVerifyRequest).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(sendVerifyRequest).toHaveBeenCalledTimes(1);
  });

  it('stop() cancels a pending recheck, so a late response is ignored', async () => {
    const onTransient = jest.fn();
    const onConfirmed = jest.fn();
    const sendVerifyRequest = jest.fn();
    const monitor = new VerifyMonitor({
      sdId: 'sd-1',
      sendVerifyRequest,
      buildLocalManifest: () => Promise.resolve(manifest([{ path: 'a', size: 1 }])),
      onTransient,
      onConfirmed,
      recheckDelayMs: 5_000,
    });

    monitor.noteSent();
    await monitor.handleResponse(manifest([{ path: 'a', size: 2 }]));
    monitor.stop();

    await jest.advanceTimersByTimeAsync(10_000);
    // The scheduled recheck never fired.
    expect(sendVerifyRequest).not.toHaveBeenCalled();

    // And a response arriving after stop() (e.g. a stale one from before disconnect) is
    // ignored rather than being treated as answering a non-existent in-flight pass.
    await monitor.handleResponse(manifest([{ path: 'a', size: 1 }]));
    expect(onTransient).not.toHaveBeenCalled();
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it('classifies as confirmed even when sendVerifyRequest synchronously calls noteSent() again, as the real RemoteLinkSession.triggerVerify/onVerifyTick wiring does for every send including the recheck (gh#111 Phase 5 regression)', async () => {
    const onTransient = jest.fn();
    const onConfirmed = jest.fn();
    const monitor = new VerifyMonitor({
      sdId: 'sd-1',
      // Mirrors link.ts's real `sendVerifyRequest: (sdId) => session.triggerVerify(sdId)`,
      // where `RemoteLinkSession.triggerVerify` unconditionally fires `onVerifyTick` ->
      // `verifyMonitor.noteSent()` synchronously for every send it makes, including this
      // monitor's own self-driven recheck send -- not just externally-sourced ticks.
      sendVerifyRequest: () => monitor.noteSent(),
      buildLocalManifest: () => Promise.resolve(manifest([{ path: 'notes/a.json', size: 10 }])),
      onTransient,
      onConfirmed,
      recheckDelayMs: 5_000,
    });

    monitor.noteSent();
    await monitor.handleResponse(manifest([{ path: 'notes/a.json', size: 999 }]));
    await jest.advanceTimersByTimeAsync(5_000);
    // The recheck's own response, for the SAME mismatch -- still unresolved.
    await monitor.handleResponse(manifest([{ path: 'notes/a.json', size: 999 }]));

    expect(onTransient).not.toHaveBeenCalled();
    expect(onConfirmed).toHaveBeenCalledTimes(1);
  });

  it('does not start building the local manifest for a second handleResponse call until the first one has fully finished (gh#111 code review: concurrency/serialization)', async () => {
    const resolvers: Array<(m: SdManifest) => void> = [];
    const buildLocalManifest = jest.fn(
      () => new Promise<SdManifest>((resolve) => resolvers.push(resolve))
    );

    const monitor = new VerifyMonitor({
      sdId: 'sd-1',
      sendVerifyRequest: jest.fn(),
      buildLocalManifest,
    });

    monitor.noteSent();
    const p1 = monitor.handleResponse(manifest());
    await Promise.resolve();
    expect(buildLocalManifest).toHaveBeenCalledTimes(1);

    // A second cycle starts (its own noteSent()+handleResponse) before the first
    // call's buildLocalManifest has resolved. Without serialization, this second
    // call's synchronous prologue (check-and-clear `inFlight`, then call
    // buildLocalManifest) runs immediately, invoking buildLocalManifest a second
    // time while the first is still pending -- letting the two calls' later
    // mutations of the shared `firstMismatch`/`recheckTimer` fields interleave
    // unpredictably.
    monitor.noteSent();
    const p2 = monitor.handleResponse(manifest());
    await Promise.resolve();
    await Promise.resolve();
    expect(buildLocalManifest).toHaveBeenCalledTimes(1);

    resolvers[0](manifest());
    await p1;
    expect(buildLocalManifest).toHaveBeenCalledTimes(2);

    resolvers[1](manifest());
    await p2;
  });

  it('a stop() that lands while handleResponse is suspended mid-await on buildLocalManifest() prevents the resumed continuation from mutating state or firing callbacks (gh#111 code review, Concurrency finding #2: disconnect-cleanup race)', async () => {
    const onTransient = jest.fn();
    const onConfirmed = jest.fn();
    const sendVerifyRequest = jest.fn();
    let resolveBuild: ((m: SdManifest) => void) | undefined;
    const monitor = new VerifyMonitor({
      sdId: 'sd-1',
      sendVerifyRequest,
      buildLocalManifest: () => new Promise<SdManifest>((resolve) => (resolveBuild = resolve)),
      onTransient,
      onConfirmed,
      recheckDelayMs: 5_000,
    });

    monitor.noteSent();
    const handled = monitor.handleResponse(manifest([{ path: 'a', size: 999 }]));
    await Promise.resolve();

    // The connection drops (e.g. transport torn down) while `buildLocalManifest()` -- a
    // real disk walk -- is still suspended mid-await. `link.ts`'s onStateChange handler
    // calls stop() right here, believing it has fully quiesced this monitor.
    monitor.stop();

    // The disk walk that started before the drop finishes anyway, resuming the
    // continuation for a cycle that's already dead.
    resolveBuild?.(manifest([{ path: 'a', size: 1 }]));
    await handled;

    // The stale continuation must not mutate `firstMismatch`/schedule a recheck, nor
    // fire any callback for the dead connection's cycle.
    expect(onTransient).not.toHaveBeenCalled();
    expect(onConfirmed).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(10_000);
    expect(sendVerifyRequest).not.toHaveBeenCalled();
  });
});
