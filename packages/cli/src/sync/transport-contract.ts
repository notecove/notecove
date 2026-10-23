/**
 * Shared contract test suite for {@link Transport} implementations.
 *
 * Call `runTransportContractTests` from a `*.test.ts` file for each concrete
 * implementation (the `InMemoryTransport` stub today; `ssh-frame` and `local-fs` once
 * Phases C/D land), passing a factory that produces a connected pair. Every
 * implementation must pass this same suite, so the orchestration code built on top
 * (the background poller, per-remote/per-SD/per-destination isolation) can treat all
 * Transports identically.
 *
 * This suite covers the common lifecycle (handshake/sync-batch/ack round-trip,
 * ordering, close semantics). It deliberately does NOT cover implementation-specific
 * failure injection (e.g. simulating a dropped SSH connection) — each concrete
 * implementation needs its own tests for the failure sources particular to its
 * medium, asserting the same per-instance failure-signaling contract documented on
 * {@link Transport}. See `in-memory-transport.test.ts` for that contract exercised
 * against the one failure source available to `local-fs`-style in-process transports.
 */

import type { Transport, TransportMessage, TransportPair } from './transport';

/**
 * Collects frames delivered to a Transport's `onMessage` handler, resolving a promise
 * once `count` have arrived.
 */
function collectMessages(transport: Transport, count: number): Promise<TransportMessage[]> {
  return new Promise((resolve) => {
    const received: TransportMessage[] = [];
    transport.onMessage((message) => {
      received.push(message);
      if (received.length >= count) {
        resolve(received);
      }
    });
  });
}

export function runTransportContractTests(
  label: string,
  createPair: () => Promise<TransportPair> | TransportPair
): void {
  describe(`Transport contract: ${label}`, () => {
    let pair: TransportPair;

    beforeEach(async () => {
      pair = await createPair();
    });

    afterEach(async () => {
      await pair.a.close();
      await pair.b.close();
    });

    it('delivers a handshake frame from a to b', async () => {
      const received = collectMessages(pair.b, 1);
      const handshake: TransportMessage = {
        header: { type: 'handshake', instanceId: 'inst-a', sdIds: ['sd-1'], watermarks: {} },
        payload: new Uint8Array(0),
      };

      await pair.a.send(handshake);

      expect(await received).toEqual([handshake]);
    });

    it('delivers a sync-batch frame with a binary payload from b to a', async () => {
      const received = collectMessages(pair.a, 1);
      const syncBatch: TransportMessage = {
        header: { type: 'sync-batch', sdId: 'sd-1', files: [{ path: 'a.crdtlog', offset: 0 }] },
        payload: new Uint8Array([1, 2, 3, 4, 5]),
      };

      await pair.b.send(syncBatch);

      const [message] = await received;
      expect(message.header).toEqual(syncBatch.header);
      expect(message.payload).toEqual(syncBatch.payload);
    });

    it('delivers an ack frame', async () => {
      const received = collectMessages(pair.b, 1);
      const ack: TransportMessage = {
        header: { type: 'ack', watermarks: { activitySeq: 5, deletionSeq: 2 } },
        payload: new Uint8Array(0),
      };

      await pair.a.send(ack);

      expect(await received).toEqual([ack]);
    });

    it('preserves send order when multiple frames are sent back-to-back', async () => {
      const received = collectMessages(pair.b, 3);
      const frames: TransportMessage[] = [
        { header: { type: 'ping' }, payload: new Uint8Array(0) },
        { header: { type: 'sync-batch', sdId: 'sd-1' }, payload: new Uint8Array([9]) },
        { header: { type: 'ack', watermarks: {} }, payload: new Uint8Array(0) },
      ];

      for (const frame of frames) {
        await pair.a.send(frame);
      }

      expect(await received).toEqual(frames);
    });

    it('supports both directions concurrently', async () => {
      const receivedByA = collectMessages(pair.a, 1);
      const receivedByB = collectMessages(pair.b, 1);
      const toA: TransportMessage = { header: { type: 'ping' }, payload: new Uint8Array(0) };
      const toB: TransportMessage = { header: { type: 'pong' }, payload: new Uint8Array(0) };

      await Promise.all([pair.b.send(toA), pair.a.send(toB)]);

      expect(await receivedByA).toEqual([toA]);
      expect(await receivedByB).toEqual([toB]);
    });

    it('close() resolves without throwing', async () => {
      await expect(pair.a.close()).resolves.toBeUndefined();
    });

    it('close() is idempotent', async () => {
      await pair.a.close();
      await expect(pair.a.close()).resolves.toBeUndefined();
    });

    it('rejects send() after close(), rather than throwing synchronously or hanging', async () => {
      await pair.a.close();

      await expect(
        pair.a.send({ header: { type: 'ping' }, payload: new Uint8Array(0) })
      ).rejects.toThrow();
    });
  });
}
