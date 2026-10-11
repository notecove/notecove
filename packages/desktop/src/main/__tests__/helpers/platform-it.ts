/**
 * Platform-gated test declarations, for behavior that only exists on one kind of OS.
 *
 * Use `itUnixOnly` for tests of Unix filesystem semantics (socket files, mode bits) and pair them
 * with an `itWindowsOnly` test of what Windows does instead, so each platform covers its own path.
 */
const isWindows = process.platform === 'win32';

export const itUnixOnly: jest.It = isWindows ? it.skip : it;
export const itWindowsOnly: jest.It = isWindows ? it : it.skip;
