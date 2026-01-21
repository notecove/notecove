import fs from 'fs/promises';
import path from 'path';
import { app } from 'electron';
import type { RunningInstanceInfo } from '@notecove/shared/types/instance-types';
import { getInstanceRegistryDir, getInstanceFilePath } from '@notecove/shared/constants/paths';

/**
 * Manages registration of this Notecove instance in a shared registry.
 * This allows CLI tools and other instances to discover and communicate
 * with running instances.
 */
export class InstanceRegistry {
  private instanceId: string;
  private filePath: string;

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
   * Removes the instance file from the registry.
   */
  async unregister(): Promise<void> {
    try {
      await fs.unlink(this.filePath);
    } catch {
      // Ignore if already deleted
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
   * Clean up stale instances from previous crashes.
   * Removes registry files for instances whose processes no longer exist.
   */
  static async cleanupStale(): Promise<void> {
    const instances = await this.listInstances();

    for (const info of instances) {
      if (!this.isInstanceAlive(info)) {
        try {
          await fs.unlink(getInstanceFilePath(info.instanceId));
        } catch {
          // Ignore errors during cleanup
        }
      }
    }
  }
}
