import { DiagnosticRequestCorrelator } from '../diagnostic-request-correlator';
import type { DiagnosticResponseHeader } from '../sync-protocol';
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
});
