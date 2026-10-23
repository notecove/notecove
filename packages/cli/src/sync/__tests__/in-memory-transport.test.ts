/**
 * Tests for the `InMemoryTransport` stub: runs the shared Transport contract suite,
 * plus the failure-signaling contract specific to this implementation's one failure
 * source (a simulated underlying-connection drop).
 */

import { runTransportContractTests } from '../transport-contract';
import { InMemoryTransport, createInMemoryTransportPair } from '../in-memory-transport';

runTransportContractTests('InMemoryTransport', createInMemoryTransportPair);

describe('InMemoryTransport failure signaling', () => {
  it('surfaces a simulated transport failure via onError, never as a process-wide uncaught exception', async () => {
    const { a } = InMemoryTransport.createPair();

    const uncaughtExceptions: unknown[] = [];
    const unhandledRejections: unknown[] = [];
    const onUncaught = (err: unknown): void => {
      uncaughtExceptions.push(err);
    };
    const onUnhandledRejection = (reason: unknown): void => {
      unhandledRejections.push(reason);
    };
    process.on('uncaughtException', onUncaught);
    process.on('unhandledRejection', onUnhandledRejection);

    try {
      const errorReceived = new Promise<Error>((resolve) => {
        a.onError((err) => resolve(err));
      });

      const injectedError = new Error('simulated dropped connection');
      a.simulateFailure(injectedError);

      const received = await errorReceived;
      expect(received).toBe(injectedError);

      // Give any stray unhandled-rejection/uncaught-exception microtask a chance to fire
      // before asserting none did.
      await new Promise((resolve) => setImmediate(resolve));

      expect(uncaughtExceptions).toEqual([]);
      expect(unhandledRejections).toEqual([]);
    } finally {
      process.off('uncaughtException', onUncaught);
      process.off('unhandledRejection', onUnhandledRejection);
      await a.close();
    }
  });

  it('does not invoke onError for an ordinary close()', async () => {
    const { a } = InMemoryTransport.createPair();
    const errorHandler = jest.fn();
    a.onError(errorHandler);

    await a.close();
    await new Promise((resolve) => setImmediate(resolve));

    expect(errorHandler).not.toHaveBeenCalled();
  });

  it('delivers a simulated failure to every registered onError handler', async () => {
    const { a } = InMemoryTransport.createPair();
    const first = jest.fn();
    const second = jest.fn();
    a.onError(first);
    a.onError(second);

    const injectedError = new Error('boom');
    a.simulateFailure(injectedError);
    await new Promise((resolve) => setImmediate(resolve));

    expect(first).toHaveBeenCalledWith(injectedError);
    expect(second).toHaveBeenCalledWith(injectedError);

    await a.close();
  });
});
