import { DiagnosticRequestCorrelator } from '../diagnostic-request-correlator';
import type { DiagnosticRequestHeader, DiagnosticResponseHeader } from '../sync-protocol';
import type { Frame } from '@notecove/shared';

function responseHeader(sdId: string): DiagnosticResponseHeader {
  return {
    type: 'diagnostic-response',
    sdId,
    watermarks: { sdId, key: { state: 'unencrypted' }, destinations: [] },
    crdtHealth: '{}',
    files: [],
  };
}

describe('DiagnosticRequestCorrelator (gh#111 Phase 5)', () => {
  it('sends a diagnostic-request frame for the given paths and resolves with the matching response', async () => {
    const sent: Frame[] = [];
    const correlator = new DiagnosticRequestCorrelator((frame) => sent.push(frame), 'sd-a');

    const promise = correlator.request(['notes/a.json', 'notes/b.json']);

    expect(sent).toHaveLength(1);
    expect(sent[0].header).toEqual({
      type: 'diagnostic-request',
      sdId: 'sd-a',
      paths: ['notes/a.json', 'notes/b.json'],
      requestId: expect.any(String),
    });

    const payload = new Uint8Array([1, 2, 3]);
    const handled = correlator.handleResponse(responseHeader('sd-a'), payload);

    expect(handled).toBe(true);
    await expect(promise).resolves.toEqual({ header: responseHeader('sd-a'), payload });
  });

  it('ignores a diagnostic-response when no request is in flight (unsolicited/stale)', () => {
    const correlator = new DiagnosticRequestCorrelator(() => undefined, 'sd-a');
    const handled = correlator.handleResponse(responseHeader('sd-a'), new Uint8Array(0));
    expect(handled).toBe(false);
  });

  it('rejects a second concurrent request rather than silently dropping the first', async () => {
    const correlator = new DiagnosticRequestCorrelator(() => undefined, 'sd-a');
    const first = correlator.request(['a']);
    await expect(correlator.request(['b'])).rejects.toThrow(/already in flight/);
    correlator.handleResponse(responseHeader('sd-a'), new Uint8Array(0));
    await first;
  });

  it('times out when no response arrives within timeoutMs, and a late response is then ignored', async () => {
    jest.useFakeTimers();
    try {
      const correlator = new DiagnosticRequestCorrelator(() => undefined, 'sd-a', 1_000);
      const promise = correlator.request(['a']);
      const assertion = expect(promise).rejects.toThrow(/timed out/);

      await jest.advanceTimersByTimeAsync(1_000);
      await assertion;

      // A response arriving after the timeout has nothing pending to resolve.
      expect(correlator.handleResponse(responseHeader('sd-a'), new Uint8Array(0))).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it('allows a fresh request after a prior one resolved', async () => {
    const correlator = new DiagnosticRequestCorrelator(() => undefined, 'sd-a');
    const first = correlator.request(['a']);
    correlator.handleResponse(responseHeader('sd-a'), new Uint8Array(0));
    await first;

    const second = correlator.request(['b']);
    correlator.handleResponse(responseHeader('sd-a'), new Uint8Array(1));
    await expect(second).resolves.toBeDefined();
  });

  it('cancel() rejects an in-flight request and clears its timeout (gh#111 code review: no teardown)', async () => {
    jest.useFakeTimers();
    try {
      const correlator = new DiagnosticRequestCorrelator(() => undefined, 'sd-a', 1_000);
      const promise = correlator.request(['a']);

      correlator.cancel('connection closed');
      await expect(promise).rejects.toThrow(/cancelled: connection closed/);

      // The timeout that would have rejected it again must have been cleared --
      // advancing past it should not throw or otherwise blow up.
      await jest.advanceTimersByTimeAsync(1_000);

      // And a fresh request can start right away rather than being stuck
      // "already in flight" forever.
      const next = correlator.request(['b']);
      correlator.handleResponse(responseHeader('sd-a'), new Uint8Array(0));
      await expect(next).resolves.toBeDefined();
    } finally {
      jest.useRealTimers();
    }
  });

  it('cancel() is a no-op when nothing is in flight', () => {
    const correlator = new DiagnosticRequestCorrelator(() => undefined, 'sd-a');
    expect(() => correlator.cancel()).not.toThrow();
  });

  it('drops a late response for an already-cancelled request instead of misattributing it to a freshly-issued one (gh#111 code review finding #10)', async () => {
    const sent: Frame[] = [];
    const correlator = new DiagnosticRequestCorrelator((frame) => sent.push(frame), 'sd-a');

    const first = correlator.request(['a']);
    const firstRequestId = (sent[0].header as DiagnosticRequestHeader).requestId;
    correlator.cancel('connection closed');
    await expect(first).rejects.toThrow(/cancelled/);

    const second = correlator.request(['b']);
    const secondRequestId = (sent[1].header as DiagnosticRequestHeader).requestId;
    expect(secondRequestId).not.toBe(firstRequestId);

    // A late response for the cancelled first request must not resolve the second --
    // handleResponse should report it as unhandled, leaving `second` still pending.
    const staleResponse: DiagnosticResponseHeader = {
      ...responseHeader('sd-a'),
      requestId: firstRequestId,
    };
    expect(correlator.handleResponse(staleResponse, new Uint8Array([9]))).toBe(false);

    // The second request resolves only once its own matching response arrives.
    const freshResponse: DiagnosticResponseHeader = {
      ...responseHeader('sd-a'),
      requestId: secondRequestId,
    };
    const freshPayload = new Uint8Array([1]);
    expect(correlator.handleResponse(freshResponse, freshPayload)).toBe(true);
    await expect(second).resolves.toEqual({ header: freshResponse, payload: freshPayload });
  });

  it('still resolves against a response that omits requestId entirely (a peer predating this field)', async () => {
    const correlator = new DiagnosticRequestCorrelator(() => undefined, 'sd-a');
    const promise = correlator.request(['a']);
    const payload = new Uint8Array([7]);
    expect(correlator.handleResponse(responseHeader('sd-a'), payload)).toBe(true);
    await expect(promise).resolves.toEqual({ header: responseHeader('sd-a'), payload });
  });
});
