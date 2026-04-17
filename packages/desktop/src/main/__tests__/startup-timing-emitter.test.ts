/**
 * StartupTimingEmitter Tests
 *
 * Emits a structured line summarizing startup timings. The format must be
 * stable so Phase 3's Playwright harness can parse it from Electron stdout.
 */

import type { StartupTimings } from '../startup-stage-tracker';
import { emitStartupTimings, STARTUP_TIMING_PREFIX } from '../startup-timing-emitter';

describe('emitStartupTimings', () => {
  const sampleTimings: StartupTimings = {
    stages: [
      { id: 'profile', label: 'Profile', startedAtMs: 0, endedAtMs: 50, durationMs: 50 },
      { id: 'storage', label: 'Storage', startedAtMs: 50, endedAtMs: 300, durationMs: 250 },
      { id: 'scanning', label: 'Scanning', startedAtMs: 300, endedAtMs: 400, durationMs: 100 },
      { id: 'loading', label: 'Loading', startedAtMs: 400, endedAtMs: 600, durationMs: 200 },
    ],
    marks: [
      { label: 'db-opened', atMs: 30 },
      { label: 'sds-loaded', atMs: 60, data: { count: 2 } },
    ],
    totalMs: 600,
  };

  it('emits a single line with the documented prefix', () => {
    const lines: string[] = [];
    emitStartupTimings(sampleTimings, (line) => lines.push(line));
    expect(lines).toHaveLength(1);
    expect(lines[0]!.startsWith(STARTUP_TIMING_PREFIX)).toBe(true);
  });

  it('emits a line terminated with a newline', () => {
    const lines: string[] = [];
    emitStartupTimings(sampleTimings, (line) => lines.push(line));
    expect(lines[0]!.endsWith('\n')).toBe(true);
  });

  it('emits JSON after the prefix that roundtrips to the original timings', () => {
    const lines: string[] = [];
    emitStartupTimings(sampleTimings, (line) => lines.push(line));
    const jsonPart = lines[0]!.slice(STARTUP_TIMING_PREFIX.length).trim();
    const parsed = JSON.parse(jsonPart) as StartupTimings;
    expect(parsed).toEqual(sampleTimings);
  });

  it('preserves mark data payloads in the JSON output', () => {
    const lines: string[] = [];
    emitStartupTimings(sampleTimings, (line) => lines.push(line));
    const jsonPart = lines[0]!.slice(STARTUP_TIMING_PREFIX.length).trim();
    const parsed = JSON.parse(jsonPart) as StartupTimings;
    expect(parsed.marks.find((m) => m.label === 'sds-loaded')?.data).toEqual({ count: 2 });
  });

  it('exposes a STARTUP_TIMING_PREFIX constant for downstream consumers', () => {
    expect(typeof STARTUP_TIMING_PREFIX).toBe('string');
    expect(STARTUP_TIMING_PREFIX.length).toBeGreaterThan(0);
    // Must not start with whitespace — downstream grep patterns rely on this
    expect(STARTUP_TIMING_PREFIX).toBe(STARTUP_TIMING_PREFIX.trimStart());
  });

  it('handles timings with no marks', () => {
    const empty: StartupTimings = { stages: [], marks: [], totalMs: 0 };
    const lines: string[] = [];
    emitStartupTimings(empty, (line) => lines.push(line));
    const jsonPart = lines[0]!.slice(STARTUP_TIMING_PREFIX.length).trim();
    const parsed = JSON.parse(jsonPart) as StartupTimings;
    expect(parsed.marks).toEqual([]);
    expect(parsed.totalMs).toBe(0);
  });

  it('escapes special characters in mark labels so the output stays on one line', () => {
    const withNewline: StartupTimings = {
      stages: [],
      marks: [{ label: 'weird\nlabel\twith"quotes', atMs: 1 }],
      totalMs: 1,
    };
    const lines: string[] = [];
    emitStartupTimings(withNewline, (line) => lines.push(line));
    // Exactly one \n at the very end — no interior newlines from the payload
    expect(lines[0]!.match(/\n/g)?.length).toBe(1);
    const jsonPart = lines[0]!.slice(STARTUP_TIMING_PREFIX.length).trim();
    const parsed = JSON.parse(jsonPart) as StartupTimings;
    expect(parsed.marks[0]!.label).toBe('weird\nlabel\twith"quotes');
  });
});
