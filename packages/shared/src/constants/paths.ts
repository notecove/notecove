import crypto from 'crypto';
import os from 'os';
import path from 'path';

// macOS/BSD's sockaddr_un.sun_path is 104 bytes including the NUL terminator, and Linux's is
// 108; bind()/connect() fail with ENAMETOOLONG past that. 103 is the safe cross-platform ceiling.
const MAX_UNIX_SOCKET_PATH_LENGTH = 103;

/**
 * Get the directory where instance registry files are stored.
 * Each running Notecove instance registers itself here.
 */
export function getInstanceRegistryDir(): string {
  switch (process.platform) {
    case 'darwin':
      return path.join(os.homedir(), 'Library', 'Application Support', 'Notecove', 'instances');
    case 'win32':
      return path.join(process.env.APPDATA || os.homedir(), 'Notecove', 'instances');
    case 'linux':
      return path.join(os.homedir(), '.config', 'notecove', 'instances');
    default:
      return path.join(os.homedir(), '.notecove', 'instances');
  }
}

/**
 * Get the file path for a specific instance's registration file.
 */
export function getInstanceFilePath(instanceId: string): string {
  return path.join(getInstanceRegistryDir(), `${instanceId}.json`);
}

/**
 * Get the directory where Unix sockets are stored.
 * Used for IPC communication between CLI and app.
 */
export function getSocketDir(): string {
  switch (process.platform) {
    case 'darwin':
      return path.join(os.homedir(), 'Library', 'Application Support', 'Notecove', 'sockets');
    case 'win32':
      // Windows uses named pipes, not file paths
      return '';
    case 'linux':
      // XDG_RUNTIME_DIR is the proper location for runtime sockets on Linux
      // Falls back to config dir if unavailable
      return process.env.XDG_RUNTIME_DIR
        ? path.join(process.env.XDG_RUNTIME_DIR, 'notecove')
        : path.join(os.homedir(), '.config', 'notecove', 'sockets');
    default:
      return path.join(os.homedir(), '.notecove', 'sockets');
  }
}

/**
 * Get the socket path for a specific instance.
 * On Windows, returns a named pipe path.
 * On Unix systems, returns a file path to a Unix socket.
 */
export function getSocketPath(instanceId: string): string {
  if (process.platform === 'win32') {
    // Windows named pipe
    return `\\\\.\\pipe\\notecove-${instanceId}`;
  }
  const dir = getSocketDir();
  const fullPath = path.join(dir, `${instanceId}.sock`);
  if (fullPath.length <= MAX_UNIX_SOCKET_PATH_LENGTH) {
    return fullPath;
  }
  // instanceId is too long to fit in a Unix domain socket path (e.g. a verbose e2e test
  // instance name, or a long $HOME). Hash it down to a fixed-width, collision-resistant
  // name so bind()/connect() still succeed; instanceId itself is left unchanged everywhere
  // else (registry files, logs, etc), so this only affects the socket filename.
  const shortId = crypto.createHash('sha256').update(instanceId).digest('hex').slice(0, 16);
  const shortenedPath = path.join(dir, `${shortId}.sock`);
  if (shortenedPath.length <= MAX_UNIX_SOCKET_PATH_LENGTH) {
    return shortenedPath;
  }
  // Even the shortest possible filename doesn't fit: `dir` itself (driven by a long $HOME or
  // $XDG_RUNTIME_DIR) already exceeds the limit on its own. Fall back to a short, deterministic
  // directory under the OS temp root rather than os.tmpdir() — on macOS that can itself be a
  // long sandboxed per-process path, which is exactly the kind of value that gets us here.
  const fallbackDirName = `nc-${crypto.createHash('sha256').update(dir).digest('hex').slice(0, 12)}`;
  const fallbackDir = path.join('/tmp', fallbackDirName);
  return path.join(fallbackDir, `${shortId}.sock`);
}

/**
 * Filename of the headless daemon's pre-shared CLI-auth token (GH #33), written under the
 * daemon's `dataDir`. Shared by desktop (writes/reads it) and the CLI's `install-headless`
 * (prints the path for the operator to pass to `--token-file`) so the two sides can't drift.
 */
export const HEADLESS_CLI_AUTH_TOKEN_FILENAME = 'cli-auth-token';

/** Default location of the headless daemon's pre-shared CLI-auth token under `dataDir`. */
export function getHeadlessCliAuthTokenPath(dataDir: string): string {
  return path.join(dataDir, HEADLESS_CLI_AUTH_TOKEN_FILENAME);
}

/**
 * Lines telling the operator how to authorize the CLI against a headless daemon via
 * `--token-file`, pointed at `authTokenPath`. Shared by the daemon's own startup banner
 * (`daemon-entry.ts`) and `notecove install-headless`'s post-install summary so the wording
 * and path construction can't drift between the two independently.
 */
export function formatHeadlessCliAuthInstructions(
  profileId: string,
  authTokenPath: string
): string[] {
  return [
    'To authorize the CLI on the remote, run on the remote:',
    `  notecove init --profile ${profileId} --token-file ${authTokenPath} <scope flags>`,
  ];
}
