import { Readable, PassThrough } from 'node:stream';
import { encodeFrame, tryDecodeFrame, type Frame } from '@notecove/shared';
import { pumpFrames } from '../sync-agent';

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
});
