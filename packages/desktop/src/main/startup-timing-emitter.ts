/**
 * Structured emitter for StartupStageTracker timings.
 *
 * Writes a single line prefixed with STARTUP_TIMING_PREFIX followed by
 * the JSON-serialized timings and a trailing newline. Downstream
 * consumers (Playwright harness, baseline tooling) parse the line by
 * locating the prefix and JSON-decoding the remainder.
 *
 * The format is stable — changing it breaks the Phase 3 harness.
 */

import type { StartupTimings } from './startup-stage-tracker';

export const STARTUP_TIMING_PREFIX = '[startup-timing] ';

type OutputFn = (line: string) => void;

const defaultOutput: OutputFn = (line: string) => {
  process.stdout.write(line);
};

export function emitStartupTimings(
  timings: StartupTimings,
  output: OutputFn = defaultOutput
): void {
  // JSON.stringify escapes interior newlines/tabs/quotes, so the emitted line
  // contains exactly one newline (the trailing one).
  output(`${STARTUP_TIMING_PREFIX}${JSON.stringify(timings)}\n`);
}
