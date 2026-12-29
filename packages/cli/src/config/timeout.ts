export const DEFAULT_TIMEOUT_MS = 30_000;

let _explicitTimeoutMs: number | undefined;

/** Override the effective timeout. Intended for the --timeout CLI option. */
export function setExplicitTimeoutMs(ms: number): void {
  _explicitTimeoutMs = ms;
}

/** Clear the explicit timeout override, restoring env-var/default resolution. */
export function resetExplicitTimeoutMs(): void {
  _explicitTimeoutMs = undefined;
}

/**
 * Resolves the CLI socket request timeout: an explicit --timeout flag value
 * takes precedence, then NOTECOVE_TIMEOUT, then DEFAULT_TIMEOUT_MS. An
 * invalid NOTECOVE_TIMEOUT (non-numeric, empty, zero, or negative) falls back
 * to the default rather than producing NaN or throwing. Zero/negative are
 * rejected rather than passed through because Node's req.setTimeout(0, ...)
 * disables the socket timeout entirely (silently reopening gh#116) and a
 * negative value throws a RangeError from deep inside the http module.
 */
export function getEffectiveTimeoutMs(): number {
  if (_explicitTimeoutMs !== undefined) {
    return _explicitTimeoutMs;
  }
  const envValue = process.env.NOTECOVE_TIMEOUT;
  if (envValue) {
    const parsed = Number(envValue);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return DEFAULT_TIMEOUT_MS;
}
