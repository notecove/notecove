/**
 * Interactive confirmation for encrypted -> plaintext cross-SD moves.
 *
 * The UI paths (note:move, task:moveToProject) attempt the move unconfirmed; if the guard
 * refuses, the main process asks the user once and retries. A confirmation covers further
 * moves between the same two SDs for a short window so a multi-select move prompts once.
 */

import { PlaintextMoveNotConfirmedError } from './cross-sd-move-guard';

const CONFIRMATION_WINDOW_MS = 30_000;
const confirmedAt = new Map<string, number>();

export class MoveCancelledError extends Error {
  constructor() {
    super('Move cancelled: the user declined to store the content unencrypted');
    this.name = 'MoveCancelledError';
  }
}

export function resetPlaintextConfirmationsForTests(): void {
  confirmedAt.clear();
}

export async function migrateWithPlaintextConfirmation<
  T extends { sourceSdId: string; targetSdId: string },
>(
  migrate: (input: T & { confirmPlaintext: boolean }) => Promise<void>,
  input: T,
  ask: (sourceSdId: string, targetSdId: string) => Promise<boolean>
): Promise<void> {
  const key = `${input.sourceSdId}>${input.targetSdId}`;
  const at = confirmedAt.get(key);
  const preConfirmed = at !== undefined && Date.now() - at < CONFIRMATION_WINDOW_MS;

  try {
    await migrate({ ...input, confirmPlaintext: preConfirmed });
    return;
  } catch (e) {
    if (!(e instanceof PlaintextMoveNotConfirmedError)) throw e;
  }

  if (!(await ask(input.sourceSdId, input.targetSdId))) throw new MoveCancelledError();
  confirmedAt.set(key, Date.now());
  await migrate({ ...input, confirmPlaintext: true });
}
