/**
 * Parses a duration given as a bare number of milliseconds, or a number with a
 * `d`/`h`/`m`/`s` suffix. Shared by `activity.ts`'s `--since`/`--before` and
 * `link.ts`'s `--verify-interval` (gh#111 code review: these were previously two
 * copy-pasted, independently-maintained implementations).
 */
export function parseDuration(value: string): number {
  const match = /^(\d+)(d|h|m|s)?$/.exec(value.trim());
  if (!match) {
    throw new Error(`Invalid duration "${value}". Use a number (ms) or suffix: 1d, 12h, 30m, 60s`);
  }
  const n = parseInt(match[1], 10);
  switch (match[2]) {
    case 'd':
      return n * 24 * 60 * 60 * 1000;
    case 'h':
      return n * 60 * 60 * 1000;
    case 'm':
      return n * 60 * 1000;
    case 's':
      return n * 1000;
    default:
      return n;
  }
}
