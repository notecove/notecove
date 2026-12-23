import { execFile } from 'child_process';

jest.mock('child_process', () => ({
  execFile: jest.fn(),
}));

import { sendDesktopNotification } from '../desktop-notifier';

const mockExecFile = execFile as unknown as jest.Mock;

function mockSuccess(): void {
  mockExecFile.mockImplementation((...args: unknown[]) => {
    const cb = args[args.length - 1] as (err: Error | null) => void;
    cb(null);
  });
}

function mockFailure(err: Error): void {
  mockExecFile.mockImplementation((...args: unknown[]) => {
    const cb = args[args.length - 1] as (err: Error | null) => void;
    cb(err);
  });
}

describe('sendDesktopNotification', () => {
  const originalPlatform = process.platform;

  function setPlatform(platform: string): void {
    Object.defineProperty(process, 'platform', { value: platform });
  }

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: originalPlatform });
    jest.resetAllMocks();
  });

  it('on darwin, invokes osascript with a display notification script', async () => {
    setPlatform('darwin');
    mockSuccess();

    await sendDesktopNotification({ title: 'link', message: '3 path(s) differ' });

    expect(mockExecFile).toHaveBeenCalledTimes(1);
    const [cmd, args] = mockExecFile.mock.calls[0] as [string, string[]];
    expect(cmd).toBe('osascript');
    expect(args[0]).toBe('-e');
    expect(args[1]).toContain('display notification');
    expect(args[1]).toContain('3 path(s) differ');
    expect(args[1]).toContain('link');
  });

  it('on darwin, safely escapes quotes and backslashes in title/message (no AppleScript injection)', async () => {
    setPlatform('darwin');
    mockSuccess();

    await sendDesktopNotification({
      title: 'link "soak"',
      message: 'bad\\path" display dialog "pwned',
    });

    const [, args] = mockExecFile.mock.calls[0] as [string, string[]];
    const script = args[1];
    // The raw unescaped quote must never appear unescaped inside the AppleScript string
    // literal boundaries; every quote/backslash from input must be preceded by a backslash.
    expect(script).not.toMatch(/[^\\]"pwned/);
    expect(script).toContain('\\"soak\\"');
  });

  it('on linux, invokes notify-send with title and message as separate argv entries', async () => {
    setPlatform('linux');
    mockSuccess();

    await sendDesktopNotification({ title: 'link', message: '3 path(s) differ' });

    expect(mockExecFile).toHaveBeenCalledTimes(1);
    const [cmd, args] = mockExecFile.mock.calls[0] as [string, string[]];
    expect(cmd).toBe('notify-send');
    expect(args).toEqual(['link', '3 path(s) differ']);
  });

  it('on an unsupported platform (e.g. win32), resolves without invoking any child process', async () => {
    setPlatform('win32');

    await expect(
      sendDesktopNotification({ title: 'link', message: '3 path(s) differ' })
    ).resolves.toBeUndefined();
    expect(mockExecFile).not.toHaveBeenCalled();
  });

  it('never rejects, even when the underlying command fails (ENOENT)', async () => {
    setPlatform('linux');
    const enoent = Object.assign(new Error('spawn notify-send ENOENT'), { code: 'ENOENT' });
    mockFailure(enoent);

    await expect(
      sendDesktopNotification({ title: 'link', message: '3 path(s) differ' })
    ).resolves.toBeUndefined();
  });

  it('never rejects on an unexpected command failure either', async () => {
    setPlatform('darwin');
    mockFailure(new Error('osascript: something went wrong'));

    await expect(
      sendDesktopNotification({ title: 'link', message: '3 path(s) differ' })
    ).resolves.toBeUndefined();
  });
});
