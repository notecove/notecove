import os from 'os';
import path from 'path';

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
  return path.join(getSocketDir(), `${instanceId}.sock`);
}
