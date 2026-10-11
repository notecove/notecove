import { withConversionProgress } from '../shared';

describe('withConversionProgress', () => {
  let write: jest.SpyInstance;
  beforeEach(() => {
    jest.useFakeTimers();
    write = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });
  afterEach(() => {
    jest.useRealTimers();
    write.mockRestore();
  });
  const output = () => write.mock.calls.map((c: unknown[]) => String(c[0])).join('');

  it('reports the file count as it changes, one line each when not a TTY', async () => {
    let n = 0;
    const client = {
      getConversionProgress: jest.fn().mockImplementation(() => {
        n = Math.min(n + 5, 10);
        return Promise.resolve({ active: true, operation: 'encrypt', filesCopied: n });
      }),
    };
    const work = jest.fn(() => new Promise<string>((r) => setTimeout(() => r('done'), 3500)));
    const p = withConversionProgress(client, 'a', 'Encrypting', work, { tty: false });
    await jest.advanceTimersByTimeAsync(3600);
    await expect(p).resolves.toBe('done');
    expect(output()).toBe('Encrypting: 5 files copied\nEncrypting: 10 files copied\n');
  });

  it('overwrites one line on a TTY and ends it', async () => {
    const client = {
      getConversionProgress: jest
        .fn()
        .mockResolvedValue({ active: true, operation: 'decrypt', filesCopied: 1 }),
    };
    const p = withConversionProgress(
      client,
      'a',
      'Decrypting',
      () => new Promise<void>((r) => setTimeout(r, 1500)),
      { tty: true }
    );
    await jest.advanceTimersByTimeAsync(1600);
    await p;
    expect(output()).toBe('\rDecrypting: 1 file copied\n');
  });

  it('ignores polling failures and stops polling when the work settles', async () => {
    const client = { getConversionProgress: jest.fn().mockRejectedValue(new Error('down')) };
    const p = withConversionProgress(
      client,
      'a',
      'Encrypting',
      () => new Promise<void>((r) => setTimeout(r, 1500)),
      { tty: false }
    );
    await jest.advanceTimersByTimeAsync(1600);
    await p;
    const calls = client.getConversionProgress.mock.calls.length;
    await jest.advanceTimersByTimeAsync(5000);
    expect(client.getConversionProgress.mock.calls.length).toBe(calls);
    expect(output()).toBe('');
  });

  it('propagates errors from the work and stops polling', async () => {
    const client = { getConversionProgress: jest.fn().mockResolvedValue({ active: false }) };
    const p = withConversionProgress(
      client,
      'a',
      'Encrypting',
      () => Promise.reject(new Error('disk full')),
      { tty: false }
    );
    await expect(p).rejects.toThrow('disk full');
  });
});
