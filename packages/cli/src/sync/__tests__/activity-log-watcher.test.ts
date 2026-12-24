/**
 * E1: unit tests for the fs.watch-based primitive behind Phase E's file-watch-triggered
 * proactive push (see `ADR/architecture/headless-disconnected-mode.md`, "Component:
 * File-Watch-Triggered Proactive Push"). `watchActivityLog` itself is deliberately
 * generic — it knows nothing about `notecove link`/`notecove sync-agent`, sync-requests,
 * or Transports — so it can be reused unchanged by both sides (see
 * `remote-link-session.test.ts`'s `triggerPoll` tests for the `notecove link` side, and
 * `sync-agent.test.ts`'s proactive-push tests for the `notecove sync-agent` side).
 *
 * `watchActivityLog` does not exist yet — this file is the failing (red) half of E1's
 * TDD pass; E2 implements `../activity-log-watcher` to make it pass.
 */

import * as fsSync from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { watchActivityLog, type ActivityLogWatcherHandle } from '../activity-log-watcher';

function mkTempDir(label: string): string {
  return fsSync.mkdtempSync(path.join(os.tmpdir(), `nc-activity-log-watcher-${label}-`));
}

function rmTempDir(dir: string): void {
  fsSync.rmSync(dir, { recursive: true, force: true });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Polls instead of a fixed sleep: under heavy parallel-test CPU contention, the real
// FSEvents dispatch behind fs.watch can lag well past the debounce window by an amount
// that varies run to run, so no fixed margin is reliably enough (200ms, then 600ms, then
// a bare 10s poll all still flaked under full-CI load — see activity-log-watcher.ts's own
// doc comment: fs.watch is a best-effort primitive that can silently drop an event, not
// merely deliver it late, which is exactly why production treats it as one input backed by
// a poll backstop rather than the sole signal). `retrigger`, when given, re-pokes the
// filesystem every `retriggerEveryMs` while still waiting — harmless for what these tests
// assert, since any extra write that lands before the debounced callback fires just resets
// the same debounce window rather than producing an extra call.
async function waitFor(
  predicate: () => boolean,
  options?: { timeoutMs?: number; retrigger?: () => void; retriggerEveryMs?: number }
): Promise<void> {
  const timeoutMs = options?.timeoutMs ?? 10000;
  const retriggerEveryMs = options?.retriggerEveryMs ?? 2000;
  const deadline = Date.now() + timeoutMs;
  let nextRetrigger = Date.now() + retriggerEveryMs;
  while (!predicate()) {
    if (Date.now() >= deadline) {
      throw new Error(`waitFor: condition not met within ${timeoutMs}ms`);
    }
    if (options?.retrigger && Date.now() >= nextRetrigger) {
      options.retrigger();
      nextRetrigger = Date.now() + retriggerEveryMs;
    }
    await sleep(10);
  }
}

describe('watchActivityLog', () => {
  let dir: string;
  let handle: ActivityLogWatcherHandle | null;

  beforeEach(() => {
    dir = mkTempDir('basic');
    handle = null;
  });

  afterEach(() => {
    // Close unconditionally (not just after a trailing `expect`): if an assertion above
    // throws, a close() call that came after it would never run, leaking this fs.watch()
    // (opened with `persistent: true`) and hanging the Jest worker on exit. close() is
    // idempotent, so re-closing an already-closed handle here is harmless.
    handle?.close();
    rmTempDir(dir);
  });

  it('fires onChange after a debounce window following a single write', async () => {
    const calls: number[] = [];
    handle = watchActivityLog(dir, () => calls.push(Date.now()), { debounceMs: 50 });

    const file = path.join(dir, 'activity-000001.log');
    fsSync.writeFileSync(file, 'line one\n');
    await waitFor(() => calls.length > 0, {
      retrigger: () => fsSync.appendFileSync(file, 'retrigger\n'),
    });
    // Give any (incorrect) extra firing a further chance to land before asserting.
    await sleep(200);

    expect(calls).toHaveLength(1);
  }, 15000);

  it('debounces a burst of rapid writes into exactly one onChange call', async () => {
    const calls: number[] = [];
    // debounceMs is well above the inter-write sleeps so that, even if full-monorepo CPU
    // contention stretches those sleeps well past their nominal 20ms, each write still
    // lands inside the same debounce window instead of letting an earlier window expire
    // and fire before the next write arrives (observed under load: two calls 113ms apart).
    handle = watchActivityLog(dir, () => calls.push(Date.now()), { debounceMs: 500 });

    const file = path.join(dir, 'activity-000001.log');
    fsSync.writeFileSync(file, 'line one\n');
    await sleep(20);
    fsSync.appendFileSync(file, 'line two\n');
    await sleep(20);
    fsSync.appendFileSync(file, 'line three\n');
    await waitFor(() => calls.length > 0, {
      retrigger: () => fsSync.appendFileSync(file, 'retrigger\n'),
    });
    // Give any (incorrect) extra debounced firing a further chance to land before asserting.
    // Kept above debounceMs so a spurious extra window has time to fire before we check.
    await sleep(600);

    expect(calls).toHaveLength(1);
  }, 15000);

  it('fires onChange again for a second burst once the first debounce window has settled', async () => {
    const calls: number[] = [];
    handle = watchActivityLog(dir, () => calls.push(Date.now()), { debounceMs: 50 });

    const file = path.join(dir, 'activity-000001.log');
    fsSync.writeFileSync(file, 'line one\n');
    await waitFor(() => calls.length === 1, {
      retrigger: () => fsSync.appendFileSync(file, 'retrigger\n'),
    });
    fsSync.appendFileSync(file, 'line two\n');
    await waitFor(() => calls.length === 2, {
      retrigger: () => fsSync.appendFileSync(file, 'retrigger\n'),
    });

    expect(calls).toHaveLength(2);
  }, 15000);

  it('does not call onChange again after close()', async () => {
    const calls: number[] = [];
    handle = watchActivityLog(dir, () => calls.push(Date.now()), { debounceMs: 20 });
    handle.close();

    fsSync.writeFileSync(path.join(dir, 'activity-000001.log'), 'line one\n');
    await sleep(200);

    expect(calls).toHaveLength(0);
  });

  it('tolerates a directory that does not exist yet without throwing', () => {
    const missing = path.join(dir, 'does-not-exist-yet');
    expect(() => {
      const handle = watchActivityLog(missing, () => undefined, { debounceMs: 20 });
      handle.close();
    }).not.toThrow();
  });
});
