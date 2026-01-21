import fs from 'fs/promises';
import path from 'path';
import type { RunningInstanceInfo } from '../types/instance-types.js';
import { getInstanceRegistryDir, getInstanceFilePath } from './paths.js';

/**
 * List all registered instances from the registry directory.
 * @returns Array of instance information, including potentially stale instances
 */
export async function listInstances(): Promise<RunningInstanceInfo[]> {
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
export function isInstanceAlive(info: RunningInstanceInfo): boolean {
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
export async function cleanupStaleInstances(): Promise<void> {
  const instances = await listInstances();

  for (const info of instances) {
    if (!isInstanceAlive(info)) {
      try {
        await fs.unlink(getInstanceFilePath(info.instanceId));
      } catch {
        // Ignore errors during cleanup
      }
    }
  }
}
