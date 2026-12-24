/**
 * Locks password-mode encrypted storage spaces after the machine has been idle for the time set in
 * Settings → Security. Passwordless spaces are never locked (they would just unlock again from the
 * keychain). The setting is re-read on every tick, so changes apply without a restart.
 */

import type { SdLockOperations } from './storage/sd-lock-operations';

export const AUTO_LOCK_STATE_KEY = 'autoLockMinutes';

/** Minutes of idle time before locking; 0 means off. Anything unparseable counts as off. */
export function parseAutoLockMinutes(raw: string | null): number {
  const n = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export interface SdAutoLockDeps {
  getSetting: (key: string) => Promise<string | null>;
  /** Seconds since the last user input anywhere on the machine */
  getIdleSeconds: () => number;
  lockOps: Pick<SdLockOperations, 'list' | 'lock'>;
}

export class SdAutoLock {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(private readonly deps: SdAutoLockDeps) {}

  start(intervalMs: number): void {
    this.stop();
    this.timer = setInterval(() => {
      void this.tick();
    }, intervalMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** One check; never throws */
  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const minutes = parseAutoLockMinutes(await this.deps.getSetting(AUTO_LOCK_STATE_KEY));
      if (minutes === 0 || this.deps.getIdleSeconds() < minutes * 60) return;
      for (const sd of await this.deps.lockOps.list()) {
        if (sd.locked || sd.mode !== 'password') continue;
        try {
          await this.deps.lockOps.lock(sd.sdId);
        } catch (err) {
          console.error('[SdAutoLock] Failed to lock', sd.sdId, err);
        }
      }
    } catch (err) {
      console.error('[SdAutoLock] Tick failed:', err);
    } finally {
      this.running = false;
    }
  }
}
