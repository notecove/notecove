/**
 * Startup performance smoke test (Phase 1)
 *
 * Launches Electron and verifies that the main process emits a structured
 * `[startup-timing] {...}` line on stdout. This is a smoke test for the
 * Phase 3 harness: it doesn't assert budgets, it just verifies the contract
 * that Phase 3 will consume.
 */

import { test, expect } from './fixtures';
import type { StartupTimings } from '../src/main/startup-stage-tracker';
import { STARTUP_TIMING_PREFIX } from '../src/main/startup-timing-emitter';

test.describe.serial('startup timing emitter smoke', () => {
  test.setTimeout(120_000);

  test('main process emits a parseable [startup-timing] line with expected marks', async ({
    electronApp,
  }) => {
    const stdoutLines: string[] = [];
    let buffered = '';
    const stdout = electronApp.process().stdout;
    if (!stdout) throw new Error('Electron child process has no stdout');
    stdout.setEncoding('utf8');
    stdout.on('data', (chunk: string) => {
      buffered += chunk;
      const lines = buffered.split('\n');
      buffered = lines.pop() ?? '';
      for (const line of lines) stdoutLines.push(line);
    });

    // Ensure the renderer window is up — startup-timing is emitted right
    // after the discovery pass completes, which is after the window is shown.
    await electronApp.firstWindow();

    await expect
      .poll(() => stdoutLines.find((l) => l.startsWith(STARTUP_TIMING_PREFIX)) ?? null, {
        timeout: 90_000,
        intervals: [250, 500, 1000],
      })
      .not.toBeNull();

    const timingLine = stdoutLines.find((l) => l.startsWith(STARTUP_TIMING_PREFIX))!;
    const jsonPart = timingLine.slice(STARTUP_TIMING_PREFIX.length).trim();
    const timings = JSON.parse(jsonPart) as StartupTimings;

    // Basic shape
    expect(Array.isArray(timings.stages)).toBe(true);
    expect(Array.isArray(timings.marks)).toBe(true);
    expect(typeof timings.totalMs).toBe('number');
    expect(timings.totalMs).toBeGreaterThan(0);

    // Four canonical stages in the expected order
    const stageIds = timings.stages.map((s) => s.id);
    expect(stageIds).toEqual(['profile', 'storage', 'scanning', 'loading']);
    for (const stage of timings.stages) {
      expect(stage.startedAtMs).toBeDefined();
      expect(stage.endedAtMs).toBeDefined();
      expect(stage.durationMs).toBeDefined();
    }

    // Key sub-stage marks that Phase 5 / Phase 6 decisions depend on
    const markLabels = timings.marks.map((m) => m.label);
    expect(markLabels).toContain('db-opened');
    expect(markLabels).toContain('sds-loaded');
    expect(markLabels).toContain('crdt-manager-created');
    expect(markLabels).toContain('folder-trees-loaded');
    expect(markLabels).toContain('projects-loaded');
    expect(markLabels).toContain('smart-folders-loaded');
    expect(markLabels).toContain('first-window-created');
    expect(markLabels).toContain('discovery:start');
    expect(markLabels).toContain('discovery:end');

    // Print a readable summary so baseline captures can be eyeballed from logs.
    console.log(
      '[startup-timing-summary]',
      JSON.stringify(
        {
          totalMs: timings.totalMs,
          stages: timings.stages.map((s) => ({ id: s.id, durationMs: s.durationMs })),
          marks: timings.marks.map((m) => ({ label: m.label, atMs: m.atMs })),
        },
        null,
        2
      )
    );
  });
});
