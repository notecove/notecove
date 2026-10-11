/**
 * Socket path for CLI server tests.
 *
 * Unix domain sockets live under /tmp on macOS/Linux. Windows has no equivalent
 * path-based sockets, so the server (like production) listens on a named pipe there.
 */
export function testSocketPath(name: string): string {
  if (process.platform === 'win32') {
    return `\\\\.\\pipe\\notecove-test-${name}`;
  }
  return `/tmp/test-${name}.sock`;
}
