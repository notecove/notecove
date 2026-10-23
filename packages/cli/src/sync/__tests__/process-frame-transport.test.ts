import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { TransportPair } from '../transport';
import { runTransportContractTests } from '../transport-contract';
import { ProcessFrameTransport, type ChildProcessLike } from '../process-frame-transport';

class FakeChildProcess extends EventEmitter implements ChildProcessLike {
  killed = false;
  constructor(
    readonly stdin: PassThrough,
    readonly stdout: PassThrough
  ) {
    super();
  }

  kill(): boolean {
    this.killed = true;
    this.emit('exit', null, 'SIGTERM');
    return true;
  }
}

/** Cross-wires two fake processes' stdio so they talk to each other, like a real pipe. */
function createCrossWiredPair(): TransportPair {
  const aToB = new PassThrough();
  const bToA = new PassThrough();
  const procA = new FakeChildProcess(aToB, bToA);
  const procB = new FakeChildProcess(bToA, aToB);
  return { a: new ProcessFrameTransport(procA), b: new ProcessFrameTransport(procB) };
}

runTransportContractTests('ProcessFrameTransport', createCrossWiredPair);

describe('ProcessFrameTransport', () => {
  function setup() {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const proc = new FakeChildProcess(stdin, stdout);
    const transport = new ProcessFrameTransport(proc);
    return { stdin, stdout, proc, transport };
  }

  it('surfaces an unexpected process exit through onError', () => {
    const { proc, transport } = setup();
    const errors: Error[] = [];
    transport.onError((err) => errors.push(err));

    proc.emit('exit', 1, null);

    expect(errors).toHaveLength(1);
    expect(errors[0].message).toMatch(/exited unexpectedly/);
  });

  it('does not report onError for an exit caused by its own close()', async () => {
    const { transport } = setup();
    const errors: Error[] = [];
    transport.onError((err) => errors.push(err));

    await transport.close();

    expect(errors).toHaveLength(0);
  });

  it('surfaces a process error event through onError', () => {
    const { proc, transport } = setup();
    const errors: Error[] = [];
    transport.onError((err) => errors.push(err));

    proc.emit('error', new Error('spawn failed'));

    expect(errors).toEqual([new Error('spawn failed')]);
  });

  it('kills the underlying process on close()', async () => {
    const { proc, transport } = setup();
    await transport.close();
    expect(proc.killed).toBe(true);
  });
});
