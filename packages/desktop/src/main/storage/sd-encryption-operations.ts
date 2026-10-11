/**
 * Per-SD encryption settings (unlock mode, local password, SD passphrase, key slots), independent
 * of any UI. Driven by both the IPC handlers and the cli-server.
 */

import type { SdLifecycle } from '../sd-lifecycle';
import type { SlotSummary } from '@shared/crypto/sd-key-material';
import type { SdKeyService, UnlockMode } from './sd-key-service';
import { SdLockError, resolveEncryptedSd, type SdLockDeps } from './sd-lock-operations';

export const MIN_PASSPHRASE_LENGTH = 8;
export const MIN_LOCAL_PASSWORD_LENGTH = 8;

function requireLocalPassword(password: string): void {
  if (password.length < MIN_LOCAL_PASSWORD_LENGTH) {
    throw new SdLockError(
      'invalid',
      `Local password must be at least ${MIN_LOCAL_PASSWORD_LENGTH} characters`
    );
  }
}

export interface SdEncryptionDetails {
  sdId: string;
  name: string;
  locked: boolean;
  /** How this device unlocks the SD; null when there is no cached key */
  mode: UnlockMode | null;
  /** False when the OS keyring is missing or weak, so passwordless mode cannot be chosen */
  passwordlessAvailable: boolean;
  slots: SlotSummary[];
}

export interface SdEncryptionDeps {
  keyService: Pick<
    SdKeyService,
    | 'status'
    | 'listSlots'
    | 'removeSlot'
    | 'setUnlockMode'
    | 'changeLocalPassword'
    | 'changeSdPassphrase'
    | 'passwordlessAvailable'
  >;
  lifecycle: Pick<SdLifecycle, 'isLocked'>;
  db: SdLockDeps['db'];
}

export class SdEncryptionOperations {
  constructor(private readonly deps: SdEncryptionDeps) {}

  async details(sdId: string): Promise<SdEncryptionDetails> {
    const sd = await resolveEncryptedSd(this.deps.db, sdId);
    const [status, slots] = await Promise.all([
      this.deps.keyService.status(sd.ref),
      this.deps.keyService.listSlots(sd.ref),
    ]);
    return {
      sdId,
      name: sd.name,
      locked: this.deps.lifecycle.isLocked(sdId),
      mode: status.mode,
      passwordlessAvailable: this.deps.keyService.passwordlessAvailable(),
      slots,
    };
  }

  async setUnlockMode(sdId: string, mode: UnlockMode, localPassword?: string) {
    const { ref } = await resolveEncryptedSd(this.deps.db, sdId);
    if (mode === 'password' && localPassword !== undefined) requireLocalPassword(localPassword);
    return this.deps.keyService.setUnlockMode(ref, mode, localPassword);
  }

  async changeLocalPassword(sdId: string, oldPassword: string, newPassword: string) {
    const { ref } = await resolveEncryptedSd(this.deps.db, sdId);
    requireLocalPassword(newPassword);
    return this.deps.keyService.changeLocalPassword(ref, oldPassword, newPassword);
  }

  /** Replaces the SD passphrase. Does not revoke anyone who already holds the content key. */
  async changePassphrase(sdId: string, oldPassphrase: string, newPassphrase: string) {
    const { ref } = await resolveEncryptedSd(this.deps.db, sdId);
    if (newPassphrase.length < MIN_PASSPHRASE_LENGTH) {
      throw new SdLockError(
        'invalid',
        `Passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters`
      );
    }
    return this.deps.keyService.changeSdPassphrase(ref, oldPassphrase, newPassphrase);
  }

  async removeSlot(sdId: string, slotId: string) {
    const { ref } = await resolveEncryptedSd(this.deps.db, sdId);
    return this.deps.keyService.removeSlot(ref, slotId);
  }
}
