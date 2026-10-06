import fs from 'fs/promises';
import net from 'net';
import path from 'path';
import { app } from 'electron';
import type { RunningInstanceInfo } from '@notecove/shared/types/instance-types';
import {
  getInstanceRegistryDir,
  getInstanceFilePath,
  getSocketDir,
} from '@notecove/shared/constants/paths';

/** How long to wait for a connect to an unknown socket before treating it as busy (kept). */
const SOCKET_PROBE_TIMEOUT_MS = 500;

/** Windows named pipes (not files) have nothing to unlink. */
function isFileSocketPath(socketPath: string): boolean {
  return socketPath !== '' && !socketPath.startsWith('\\\\');
}

async function removeFile(filePath: string): Promise<void> {
  try {
    await fs.unlink(filePath);
  } catch {
    // Already gone, or not ours to remove
  }
}

/**
 * True when something is accepting connections on the Unix socket. Any failure
 * (ECONNREFUSED, ENOENT, ENOTSOCK) means nobody is serving it. A timeout means the
 * server is busy, not gone, so the socket is kept.
 */
function isSocketServed(socketPath: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect(socketPath);
    const finish = (served: boolean): void => {
      socket.destroy();
      resolve(served);
    };
    socket.setTimeout(SOCKET_PROBE_TIMEOUT_MS, () => finish(true));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

/**
 * Manages registration of this Notecove instance in a shared registry.
 * This allows CLI tools and other instances to discover and communicate
 * with running instances.
 */
export class InstanceRegistry {
  private instanceId: string;
  private filePath: string;
  private socketPath: string | null = null;

  constructor(
    instanceId: string,
    private profileId: string,
    private profileName: string
  ) {
    this.instanceId = instanceId;
    this.filePath = getInstanceFilePath(instanceId);
  }

  /**
   * Register this instance on startup.
   * Creates a JSON file in the registry directory with instance information.
   */
  async register(socketPath: string): Promise<void> {
    const dir = getInstanceRegistryDir();
    await fs.mkdir(dir, { recursive: true });
    this.socketPath = socketPath;

    const info: RunningInstanceInfo = {
      instanceId: this.instanceId,
      profileId: this.profileId,
      profileName: this.profileName,
      pid: process.pid,
      socketPath,
      startedAt: Date.now(),
      version: app.getVersion(),
    };

    await fs.writeFile(this.filePath, JSON.stringify(info, null, 2), 'utf-8');
  }

  /**
   * Unregister on shutdown.
   * Removes the instance file from the registry and the instance's socket file.
   */
  async unregister(): Promise<void> {
    await removeFile(this.filePath);
    if (this.socketPath && isFileSocketPath(this.socketPath)) {
      await removeFile(this.socketPath);
    }
  }

  /**
   * List all registered instances.
   * @returns Array of instance information, including potentially stale instances
   */
  static async listInstances(): Promise<RunningInstanceInfo[]> {
    const dir = getInstanceRegistryDir();

    try {
      const files = await fs.readdir(dir);
      const instances: RunningInstanceInfo[] = [];

      for (const file of files) {
        if (!file.endsWith('.json')) continue;

        try {
          const content = await fs.readFile(path.join(dir, file), 'utf-8');
          const info = JSON.parse(content) as RunningInstanceInfo;
          instances.push(info);
        } catch {
          // Skip invalid files
        }
      }

      return instances;
    } catch {
      return [];
    }
  }

  /**
   * Check if an instance is still alive by checking if its process exists.
   * @param info Instance information
   * @returns true if the process is still running
   */
  static isInstanceAlive(info: RunningInstanceInfo): boolean {
    try {
      // Sending signal 0 checks if process exists without actually sending a signal
      process.kill(info.pid, 0);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Clean up after previous crashes.
   * Removes registry files (and their sockets) for instances whose processes no
   * longer exist, then sweeps orphan `.sock` files from the sockets directory.
   */
  static async cleanupStale(): Promise<void> {
    const instances = await this.listInstances();
    const liveSockets = new Set<string>();

    for (const info of instances) {
      if (this.isInstanceAlive(info)) {
        liveSockets.add(info.socketPath);
        continue;
      }
      await removeFile(getInstanceFilePath(info.instanceId));
      if (isFileSocketPath(info.socketPath)) {
        await removeFile(info.socketPath);
      }
    }

    await this.sweepOrphanSockets(liveSockets);
  }

  /**
   * Remove `.sock` files in the default sockets directory that nobody serves.
   * A connect probe decides, so sockets of anything still running (including
   * `notecove serve`) are never touched.
   */
  private static async sweepOrphanSockets(liveSockets: Set<string>): Promise<void> {
    const dir = getSocketDir();
    if (!dir) return;

    let names: string[];
    try {
      names = await fs.readdir(dir);
    } catch {
      return;
    }

    for (const name of names) {
      if (!name.endsWith('.sock')) continue;
      const socketPath = path.join(dir, name);
      if (liveSockets.has(socketPath)) continue;
      if (await isSocketServed(socketPath)) continue;
      await removeFile(socketPath);
    }
  }
}
