/**
 * Real-profile startup timing baseline.
 *
 * Unlike `startup-perf-smoke.spec.ts`, which runs against a fresh empty
 * user data dir, this spec launches Electron against a pre-populated
 * user data dir (typically a copy of the real production profile) so we
 * can measure cold/warm startup against the user's actual data set —
 * notes, folders, activity log, CRDTs.
 *
 * Set `NC_REAL_USERDATADIR` to the absolute path of a userDataDir copy
 * to enable. The spec is skipped otherwise so CI stays green.
 *
 * Usage:
 *   cp -R "~/Library/Application Support/NoteCove" /tmp/nc-real-baseline-userdata
 *   NC_REAL_USERDATADIR=/tmp/nc-real-baseline-userdata \
 *     pnpm --filter @notecove/desktop test:e2e \
 *       --grep "startup timing real-profile" --repeat-each=3
 *
 * Task 2.8 regression guard (INV-6):
 *   Warm-launch CRDT-load count must be <= 50. The first launch populates
 *   the watermark DB; subsequent launches skip already-seen lines and only
 *   re-seed pending rows for items not yet caught up.
 */

import { _electron as electron } from '@playwright/test';
import { test, expect, MAIN_PATH, clearMacOSSavedState } from './fixtures';
import type { StartupTimings } from '../src/main/startup-stage-tracker';
import { STARTUP_TIMING_PREFIX } from '../src/main/startup-timing-emitter';

const REAL_USERDATADIR = process.env.NC_REAL_USERDATADIR;
const ACTIVITY_SYNC_STATS_PREFIX = '[activity-sync-stats]';

/** Maximum total CRDT loads triggered on a warm launch (INV-6 regression guard). */
const WARM_LAUNCH_CRDT_LOAD_LIMIT = 50;

interface ActivitySyncStats {
  forInitialSync: boolean;
  reseeded: number;
  newItems: number;
  total: number;
}

/** Collect stdout from an Electron app into a line array. */
function collectStdout(app: Awaited<ReturnType<typeof electron.launch>>): string[] {
  const lines: string[] = [];
  let buffered = '';
  const stdout = app.process().stdout;
  if (!stdout) throw new Error('Electron child process has no stdout');
  stdout.setEncoding('utf8');
  stdout.on('data', (chunk: string) => {
    buffered += chunk;
    const parts = buffered.split('\n');
    buffered = parts.pop() ?? '';
    for (const line of parts) lines.push(line);
  });
  return lines;
}

/** Parse all [activity-sync-stats] lines from collected stdout. */
function parseActivitySyncStats(lines: string[]): ActivitySyncStats[] {
  return lines
    .filter((l) => l.includes(ACTIVITY_SYNC_STATS_PREFIX))
    .map((l) => {
      const jsonPart = l
        .slice(l.indexOf(ACTIVITY_SYNC_STATS_PREFIX) + ACTIVITY_SYNC_STATS_PREFIX.length)
        .trim();
      return JSON.parse(jsonPart) as ActivitySyncStats;
    });
}

/** Wait for the startup timing line to appear (app is ready). */
async function waitForStartupComplete(
  lines: string[],
  timeoutMs = 120_000
): Promise<StartupTimings> {
  await expect
    .poll(() => lines.find((l) => l.startsWith(STARTUP_TIMING_PREFIX)) ?? null, {
      timeout: timeoutMs,
      intervals: [250, 500, 1000],
    })
    .not.toBeNull();

  const timingLine = lines.find((l) => l.startsWith(STARTUP_TIMING_PREFIX))!;
  const jsonPart = timingLine.slice(STARTUP_TIMING_PREFIX.length).trim();
  return JSON.parse(jsonPart) as StartupTimings;
}

/**
 * Wait for at least one [activity-sync-stats] line to appear.
 * Used by INV-6 as a readiness signal — does not require [startup-timing],
 * which requires Phase 1 instrumentation wired into main/index.ts.
 */
async function waitForActivitySyncStats(
  lines: string[],
  timeoutMs = 120_000
): Promise<ActivitySyncStats[]> {
  await expect
    .poll(() => lines.find((l) => l.includes(ACTIVITY_SYNC_STATS_PREFIX)) ?? null, {
      timeout: timeoutMs,
      intervals: [250, 500, 1000],
    })
    .not.toBeNull();
  return parseActivitySyncStats(lines);
}

function makeEnv(): Record<string, string> {
  return {
    ...process.env,
    NODE_ENV: 'test',
    E2E_HEADLESS: '1',
    E2E_SUPPRESS_STARTUP_TIPS: '1',
  } as Record<string, string>;
}

test.describe.serial('startup timing real-profile baseline', () => {
  test.setTimeout(180_000);

  test.skip(
    !REAL_USERDATADIR,
    'Set NC_REAL_USERDATADIR to an absolute userDataDir path to enable.'
  );

  test('main process emits [startup-timing] against real userDataDir', async () => {
    clearMacOSSavedState();

    const app = await electron.launch({
      args: [MAIN_PATH, `--user-data-dir=${REAL_USERDATADIR!}`],
      env: makeEnv(),
      timeout: 120_000,
    });

    try {
      const lines = collectStdout(app);
      await app.firstWindow();
      const timings = await waitForStartupComplete(lines);

      console.log(
        '[startup-timing-real-summary]',
        JSON.stringify(
          {
            totalMs: timings.totalMs,
            stages: timings.stages.map((s) => ({ id: s.id, durationMs: s.durationMs })),
            marks: timings.marks.map((m) => ({ label: m.label, atMs: m.atMs, data: m.data })),
          },
          null,
          2
        )
      );

      const stats = parseActivitySyncStats(lines);
      console.log('[activity-sync-stats-summary]', JSON.stringify(stats));
    } finally {
      try {
        await app.close();
      } catch {
        // ignore close errors
      }
      clearMacOSSavedState();
    }
  });
});

// ── INV-6 regression guard ─────────────────────────────────────────────────

test.describe.serial('startup timing warm-launch regression (INV-6)', () => {
  test.setTimeout(300_000);

  test.skip(
    !REAL_USERDATADIR,
    'Set NC_REAL_USERDATADIR to an absolute userDataDir path to enable.'
  );

  test(`warm-launch CRDT-load count <= ${WARM_LAUNCH_CRDT_LOAD_LIMIT} (INV-6)`, async () => {
    clearMacOSSavedState();
    const env = makeEnv();

    // First launch: cold or warm — populates watermark DB if not already present.
    // We don't assert on count here; just let it complete.
    const app1 = await electron.launch({
      args: [MAIN_PATH, `--user-data-dir=${REAL_USERDATADIR!}`],
      env,
      timeout: 120_000,
    });
    const lines1 = collectStdout(app1);
    await app1.firstWindow();
    const stats1 = await waitForActivitySyncStats(lines1);
    console.log('[inv6-launch-1]', JSON.stringify(stats1));
    await app1.close().catch(() => undefined);
    clearMacOSSavedState();

    // Second launch: warm — watermarks and pending rows already in DB.
    // Total CRDT loads (reseeded + newItems) must be <= WARM_LAUNCH_CRDT_LOAD_LIMIT.
    const app2 = await electron.launch({
      args: [MAIN_PATH, `--user-data-dir=${REAL_USERDATADIR!}`],
      env,
      timeout: 120_000,
    });
    const lines2 = collectStdout(app2);
    await app2.firstWindow();
    const stats2 = await waitForActivitySyncStats(lines2);
    console.log('[inv6-launch-2]', JSON.stringify(stats2));
    await app2.close().catch(() => undefined);
    clearMacOSSavedState();

    const totalWarm2 = stats2.reduce((sum, s) => sum + s.total, 0);
    expect(
      totalWarm2,
      `warm launch 2 CRDT loads (${totalWarm2}) must be <= ${WARM_LAUNCH_CRDT_LOAD_LIMIT}`
    ).toBeLessThanOrEqual(WARM_LAUNCH_CRDT_LOAD_LIMIT);

    // Third launch: same assertion.
    const app3 = await electron.launch({
      args: [MAIN_PATH, `--user-data-dir=${REAL_USERDATADIR!}`],
      env,
      timeout: 120_000,
    });
    const lines3 = collectStdout(app3);
    await app3.firstWindow();
    const stats3 = await waitForActivitySyncStats(lines3);
    console.log('[inv6-launch-3]', JSON.stringify(stats3));
    await app3.close().catch(() => undefined);
    clearMacOSSavedState();

    const totalWarm3 = stats3.reduce((sum, s) => sum + s.total, 0);
    expect(
      totalWarm3,
      `warm launch 3 CRDT loads (${totalWarm3}) must be <= ${WARM_LAUNCH_CRDT_LOAD_LIMIT}`
    ).toBeLessThanOrEqual(WARM_LAUNCH_CRDT_LOAD_LIMIT);
  });
});
