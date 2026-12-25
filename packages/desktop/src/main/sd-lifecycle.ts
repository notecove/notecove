/**
 * SdLifecycle: which encrypted SDs are locked, and the transitions between locked and live.
 *
 * Startup: encrypted SDs the key service cannot unlock from its cache stay locked and are kept
 * out of every initialisation loop. Unlock runs the same init path as adding an SD. Lock tears
 * the SD down (watchers, storage manager registration, cached docs, windows) *before* the key is
 * forgotten, so nothing is mid-write when the key disappears.
 *
 * Lock applies only to password-mode SDs; a passwordless SD would just unlock itself again.
 */

import { randomUUID } from 'node:crypto';
import type {
  SdKeyService,
  SdRef,
  SdUnlockInput,
  UnlockOptions,
  UnlockOutcome,
} from './storage/sd-key-service';

/** Minimal surface SdLifecycle needs to announce lock/unlock over SSE. */
export interface SdLifecycleEventBus {
  emit(event: {
    id: string;
    type: string;
    timestamp: string;
    source: 'local';
    item: { type: 'storage_dir'; id: string };
    payload: { sdId: string };
  }): void;
}

export interface SdLifecycleSd extends SdRef {
  /** `storage_dirs.encrypted` */
  encrypted?: boolean | undefined;
}

export interface SdLifecycleDeps {
  keyService: Pick<SdKeyService, 'restore' | 'unlock' | 'lock' | 'status'>;
  /** The createSDInitHandler path: structure, storage manager, docs, watchers, initial sync */
  initSd: (sdId: string, sdPath: string) => Promise<void>;
  /** Stop watchers, unregister from the storage manager, drop cached docs, close windows */
  teardownSd: (sdId: string) => Promise<void>;
  /** Runs after a previously-locked SD is initialised (e.g. to seed the welcome note); failures are logged, not fatal */
  afterUnlockInit?: (sdId: string) => Promise<void>;
  /** Tell the rest of the app (renderer, sidebar) that an SD changed state */
  onStateChanged: (sdId: string, state: 'locked' | 'unlocked') => void;
}

export class SdLifecycle {
  private readonly locked = new Set<string>();
  private readonly unlocking = new Map<string, Promise<UnlockOutcome>>();
  private eventBus: SdLifecycleEventBus | null = null;

  constructor(private readonly deps: SdLifecycleDeps) {}

  /** Set after construction: the EventBus isn't ready until the IPC layer is. */
  setEventBus(eventBus: SdLifecycleEventBus): void {
    this.eventBus = eventBus;
  }

  private emitLockStateChanged(
    sdId: string,
    type: 'storage_dir.locked' | 'storage_dir.unlocked'
  ): void {
    this.eventBus?.emit({
      id: randomUUID(),
      type,
      timestamp: new Date().toISOString(),
      source: 'local',
      item: { type: 'storage_dir', id: sdId },
      payload: { sdId },
    });
  }

  isLocked(sdId: string): boolean {
    return this.locked.has(sdId);
  }

  lockedIds(): Set<string> {
    return new Set(this.locked);
  }

  /** Bring every encrypted SD to its cached state; returns the ids that remain locked. */
  async restoreAtStartup(sds: SdLifecycleSd[]): Promise<Set<string>> {
    for (const sd of sds) {
      if (!sd.encrypted) continue;
      try {
        const result = await this.deps.keyService.restore(sd);
        if (result.state === 'locked') this.locked.add(sd.id);
      } catch (e) {
        console.error(`[SdLifecycle] Restore failed for ${sd.id}; leaving it locked:`, e);
        this.locked.add(sd.id);
      }
    }
    return this.lockedIds();
  }

  unlock(sd: SdRef, input: SdUnlockInput, opts?: UnlockOptions): Promise<UnlockOutcome> {
    const pending = this.unlocking.get(sd.id);
    if (pending) return pending;
    const run = this.doUnlock(sd, input, opts).finally(() => this.unlocking.delete(sd.id));
    this.unlocking.set(sd.id, run);
    return run;
  }

  private async doUnlock(
    sd: SdRef,
    input: SdUnlockInput,
    opts: UnlockOptions | undefined
  ): Promise<UnlockOutcome> {
    const outcome = await this.deps.keyService.unlock(sd, input, opts);
    if (outcome.status !== 'unlocked' || !this.locked.has(sd.id)) return outcome;

    try {
      await this.deps.initSd(sd.id, sd.path);
    } catch (e) {
      // Do not leave a key registered for an SD that never came up
      await this.deps.keyService.lock(sd);
      throw e;
    }
    this.locked.delete(sd.id);
    try {
      await this.deps.afterUnlockInit?.(sd.id);
    } catch (e) {
      console.error(`[SdLifecycle] Post-unlock setup failed for ${sd.id}:`, e);
    }
    this.deps.onStateChanged(sd.id, 'unlocked');
    this.emitLockStateChanged(sd.id, 'storage_dir.unlocked');
    return outcome;
  }

  async lock(sd: SdRef): Promise<{ status: 'locked' } | { status: 'not-lockable' }> {
    if (this.locked.has(sd.id)) return { status: 'locked' };
    const status = await this.deps.keyService.status(sd);
    if (status.mode !== 'password') return { status: 'not-lockable' };

    try {
      await this.deps.teardownSd(sd.id);
    } finally {
      // Forget the key even if teardown failed: lock must always leave the SD sealed
      await this.deps.keyService.lock(sd);
      this.locked.add(sd.id);
      this.deps.onStateChanged(sd.id, 'locked');
      this.emitLockStateChanged(sd.id, 'storage_dir.locked');
    }
    return { status: 'locked' };
  }
}
