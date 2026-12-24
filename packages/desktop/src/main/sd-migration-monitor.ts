/**
 * Watches loaded storage directories for a `MIGRATED_TO` marker.
 *
 * Another instance (or this one) converting an SD between plain and encrypted writes the
 * marker into the old directory first. When it appears here, the old SD is frozen (writes
 * refused by the encrypting adapter) and the UI is told to attach the new copy. If the marker
 * disappears again (the conversion was rolled back) the SD is thawed.
 *
 * The marker syncs like any other file, so a poll is enough.
 */

import type { FileSystemAdapter } from '@notecove/shared';
import type { SdKeyRegistry } from '@shared/crypto/sd-key-registry';
import { readMigratedTo, type TranscodeDirection } from '@shared/crypto/sd-transcoder';

export interface MigratedSdInfo {
  sdId: string;
  name: string;
  targetSdId: string;
  direction: TranscodeDirection;
}

export interface SdMigrationMonitorDeps {
  fs: FileSystemAdapter;
  registry: Pick<SdKeyRegistry, 'freeze' | 'unfreeze'>;
  listSds: () =>
    | { id: string; name: string; path: string }[]
    | Promise<{ id: string; name: string; path: string }[]>;
  onMigrated: (info: MigratedSdInfo) => void;
  onCleared: (sdId: string) => void;
}

export class SdMigrationMonitor {
  private readonly migrated = new Map<string, MigratedSdInfo>();
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(private readonly deps: SdMigrationMonitorDeps) {}

  current(): MigratedSdInfo[] {
    return [...this.migrated.values()];
  }

  start(intervalMs: number): void {
    this.stop();
    this.timer = setInterval(() => {
      void this.checkOnce();
    }, intervalMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async checkOnce(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (const sd of await this.deps.listSds()) {
        try {
          await this.checkSd(sd);
        } catch (error) {
          console.warn(`[SdMigrationMonitor] Could not check ${sd.id}:`, error);
        }
      }
    } finally {
      this.running = false;
    }
  }

  private async checkSd(sd: { id: string; name: string; path: string }): Promise<void> {
    const marker = await readMigratedTo(this.deps.fs, sd.path);
    const known = this.migrated.get(sd.id);
    if (marker && !known) {
      const info: MigratedSdInfo = {
        sdId: sd.id,
        name: sd.name,
        targetSdId: marker.targetSdId,
        direction: marker.direction,
      };
      this.migrated.set(sd.id, info);
      this.deps.registry.freeze(sd.path);
      this.deps.onMigrated(info);
    } else if (!marker && known) {
      this.migrated.delete(sd.id);
      this.deps.registry.unfreeze(sd.path);
      this.deps.onCleared(sd.id);
    }
  }
}

let activeMonitor: SdMigrationMonitor | null = null;

/** The running monitor, for IPC handlers that report current state to new windows */
export function getSdMigrationMonitor(): SdMigrationMonitor | null {
  return activeMonitor;
}

export function setSdMigrationMonitor(monitor: SdMigrationMonitor | null): void {
  activeMonitor = monitor;
}
