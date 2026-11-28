/**
 * Shared helpers for E2E tests that drive the `@notecove/cli` binary against
 * a running desktop instance, used to verify server-side state (attachments,
 * notes, etc.) that isn't easily observed through the UI alone.
 *
 * Extracted from gh#106's comment-attachment test suite, where each spec
 * file had reimplemented its own copy of these functions.
 */

import { execSync } from 'child_process';
import { readdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { homedir } from 'os';
import { ElectronApplication } from 'playwright';

export function runCLI(cliPath: string, testCwd: string, args: string): string {
  try {
    return execSync(`node "${cliPath}" ${args}`, {
      cwd: testCwd,
      encoding: 'utf-8',
      env: { ...process.env, NODE_ENV: 'test' },
    });
  } catch (error: any) {
    console.error('[CLI Error]:', error.message);
    if (error.stdout) console.error('[CLI stdout]:', error.stdout);
    if (error.stderr) console.error('[CLI stderr]:', error.stderr);
    throw error;
  }
}

export function runCLIJSON(cliPath: string, testCwd: string, args: string): any {
  const output = runCLI(cliPath, testCwd, `${args} --json`);
  return JSON.parse(output);
}

export function findInstanceByPid(pid: number): { profileId: string; instanceId: string } | null {
  const registryDir = join(homedir(), 'Library', 'Application Support', 'Notecove', 'instances');
  try {
    const files = readdirSync(registryDir);
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      try {
        const content = readFileSync(join(registryDir, file), 'utf-8');
        const info = JSON.parse(content);
        if (info.pid === pid) {
          return { profileId: info.profileId, instanceId: info.instanceId };
        }
      } catch {
        // Skip invalid files
      }
    }
  } catch {
    // Registry dir doesn't exist yet
  }
  return null;
}

/** Register a `.notecove` CLI config pointed at `electronApp`'s running instance, in `testCwd`. */
export async function initCLI(
  electronApp: ElectronApplication,
  cliPath: string,
  testCwd: string
): Promise<void> {
  const electronPid = electronApp.process().pid;
  if (electronPid === undefined) {
    throw new Error('electronApp.process().pid is undefined');
  }

  let profileId: string | undefined;
  for (let i = 0; i < 10; i++) {
    const instance = findInstanceByPid(electronPid);
    if (instance) {
      profileId = instance.profileId;
      break;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 1000));
  }
  if (!profileId) {
    throw new Error(`Failed to find instance with PID ${electronPid} in registry`);
  }

  writeFileSync(
    join(testCwd, '.notecove'),
    JSON.stringify({
      version: 2,
      profileId,
      scope: {
        projects: { mode: 'all', allowedSlugs: [] },
        storage: { mode: 'all' },
      },
      sharedSecret: 'test-secret',
    })
  );

  for (let i = 0; i < 10; i++) {
    try {
      execSync(`node "${cliPath}" debug`, {
        cwd: testCwd,
        encoding: 'utf-8',
        env: { ...process.env, NODE_ENV: 'test' },
        timeout: 5000,
      });
      return;
    } catch {
      if (i === 9) {
        throw new Error('CLI server failed to start after 10 attempts');
      }
      await new Promise((resolveWait) => setTimeout(resolveWait, 1000));
    }
  }
}
