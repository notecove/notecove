import { createSyncLinkLogger } from '../sync-link-event';

function fakeStream(): { write: jest.Mock; lines: () => string[] } {
  const write = jest.fn();
  return {
    write,
    lines: () =>
      write.mock.calls.map((call) => (call[0] as string).trimEnd()).filter((l) => l.length > 0),
  };
}

describe('createSyncLinkLogger', () => {
  it('writes one JSON line per event, carrying all of the event fields plus a timestamp', () => {
    const stream = fakeStream();
    const logger = createSyncLinkLogger(stream as unknown as NodeJS.WritableStream, () => 'T0');

    logger.log({ type: 'ack', direction: 'received', sdId: 'sd1', activitySeq: 5, deletionSeq: 0 });

    const lines = stream.lines();
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toEqual({
      ts: 'T0',
      type: 'ack',
      direction: 'received',
      sdId: 'sd1',
      activitySeq: 5,
      deletionSeq: 0,
    });
  });

  it('includes an optional host tag when given', () => {
    const stream = fakeStream();
    const logger = createSyncLinkLogger(stream as unknown as NodeJS.WritableStream, () => 'T0');

    logger.log({ type: 'heartbeat', direction: 'ping-sent', host: 'remote1' });

    expect(JSON.parse(stream.lines()[0])).toMatchObject({ host: 'remote1', type: 'heartbeat' });
  });

  it('logs an initial-sync-complete event with its sdId', () => {
    const stream = fakeStream();
    const logger = createSyncLinkLogger(stream as unknown as NodeJS.WritableStream, () => 'T0');

    logger.log({ type: 'initial-sync-complete', sdId: 'sd1', host: 'remote1' });

    expect(JSON.parse(stream.lines()[0])).toEqual({
      ts: 'T0',
      type: 'initial-sync-complete',
      sdId: 'sd1',
      host: 'remote1',
    });
  });

  it('never emits a line containing a secret-shaped field name', () => {
    const stream = fakeStream();
    const logger = createSyncLinkLogger(stream as unknown as NodeJS.WritableStream, () => 'T0');

    logger.log({
      type: 'reconnect',
      state: 'connected',
      attempt: 0,
    });

    const line = stream.lines()[0];
    expect(line).not.toMatch(/passphrase|recoveryKey|contentKey/i);
  });
});
