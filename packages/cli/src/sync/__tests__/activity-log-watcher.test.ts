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

    fsSync.writeFileSync(path.join(dir, 'activity-000001.log'), 'line one\n');
    // `pnpm test` runs this package's suite concurrently with the rest of the monorepo
    // (no turbo concurrency cap), so the real FSEvents dispatch behind fs.watch can lag well
    // past the 50ms debounce under full-CI load; 200ms margin wasn't enough and flaked.
    await sleep(600);

    expect(calls).toHaveLength(1);
  });

  it('debounces a burst of rapid writes into exactly one onChange call', async () => {
    const calls: number[] = [];
    handle = watchActivityLog(dir, () => calls.push(Date.now()), { debounceMs: 100 });

    const file = path.join(dir, 'activity-000001.log');
    fsSync.writeFileSync(file, 'line one\n');
    await sleep(20);
    fsSync.appendFileSync(file, 'line two\n');
    await sleep(20);
    fsSync.appendFileSync(file, 'line three\n');
    await sleep(600);

    expect(calls).toHaveLength(1);
  });

  it('fires onChange again for a second burst once the first debounce window has settled', async () => {
    const calls: number[] = [];
    handle = watchActivityLog(dir, () => calls.push(Date.now()), { debounceMs: 50 });

    const file = path.join(dir, 'activity-000001.log');
    fsSync.writeFileSync(file, 'line one\n');
    // See the 600ms margin note on the first test above — same FSEvents-under-load lag applies
    // to each burst here, so 400ms was occasionally too tight under full-CI concurrent load.
    await sleep(600);
    fsSync.appendFileSync(file, 'line two\n');
    await sleep(600);

    expect(calls).toHaveLength(2);
  });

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
