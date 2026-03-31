import http from 'http';
import { dialog } from 'electron';
import { InstanceRegistry } from './instance-registry.js';
import type { RunningInstanceInfo } from '@notecove/shared/types/instance-types';

/**
 * Check whether a running instance's CLI server is accepting requests.
 * Uses the unauthenticated /cli/health endpoint with a short timeout.
 */
export async function pingInstance(socketPath: string, timeoutMs = 2000): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      req.destroy();
      resolve(false);
    }, timeoutMs);

    const req = http.request(
      {
        socketPath,
        path: '/cli/health',
        method: 'GET',
      },
      (res) => {
        clearTimeout(timer);
        res.resume();
        resolve(res.statusCode === 200);
      }
    );
    req.on('error', () => {
      clearTimeout(timer);
      resolve(false);
    });
    req.end();
  });
}

/**
 * Send a file path to a running NoteCove instance via its CLI server socket.
 * POSTs to the /instance/open-file endpoint (no auth required).
 */
export async function sendFileToInstance(socketPath: string, filePath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ filePath });
    const req = http.request(
      {
        socketPath,
        path: '/instance/open-file',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
      },
      (res) => {
        // Consume the response body to release the socket
        res.resume();
        if (res.statusCode === 200) {
          resolve();
        } else {
          reject(new Error(`Instance returned status ${res.statusCode}`));
        }
      }
    );
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

interface RouteOptions {
  /** Injectable for testing — defaults to pingInstance */
  ping?: (socketPath: string) => Promise<boolean>;
  /** Injectable for testing — defaults to sendFileToInstance */
  sendFile?: (socketPath: string, filePath: string) => Promise<void>;
}

/**
 * Try to route a file path to an already-running NoteCove instance.
 *
 * Only instances whose CLI servers are actually responding (health-checked)
 * are considered, to avoid routing to stale registry entries or instances
 * that are still initializing.
 *
 * - 0 responsive instances → returns false (proceed with normal startup).
 * - 1 responsive instance  → sends file directly, returns true.
 * - N responsive instances → shows a native dialog listing profile names,
 *                            sends to chosen instance, returns true.
 *
 * Caller must exit the process (app.exit(0)) when this returns true.
 */
export async function tryRouteFileToRunningInstance(
  filePath: string,
  options?: RouteOptions
): Promise<boolean> {
  const ping = options?.ping ?? pingInstance;
  const sendFile = options?.sendFile ?? sendFileToInstance;

  await InstanceRegistry.cleanupStale();
  const all = await InstanceRegistry.listInstances();
  const alive = all.filter((inst: RunningInstanceInfo) => InstanceRegistry.isInstanceAlive(inst));

  // Health-check each alive instance in parallel to filter out stale entries
  // and instances whose CLI servers haven't finished initializing yet.
  const healthResults = await Promise.all(
    alive.map(async (inst: RunningInstanceInfo) => ({
      inst,
      ok: await ping(inst.socketPath),
    }))
  );
  const responsive = healthResults.filter(({ ok }) => ok).map(({ inst }) => inst);

  if (responsive.length === 0) {
    return false;
  }

  let target: RunningInstanceInfo;

  if (responsive.length === 1) {
    target = responsive[0]!;
  } else {
    const buttons = responsive.map((inst: RunningInstanceInfo) => inst.profileName);
    const { response } = await dialog.showMessageBox({
      type: 'question',
      title: 'NoteCove — Choose Profile',
      message: 'NoteCove is already open. Which profile should open this file?',
      buttons,
    });
    target = responsive[response]!;
  }

  try {
    await sendFile(target.socketPath, filePath);
    return true;
  } catch (err) {
    console.warn('[OpenWithRouter] Failed to route file to running instance:', err);
    return false;
  }
}
