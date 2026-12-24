/**
 * Pre-flight check for moving an item between storage directories.
 *
 * A cross-SD move is a logical copy (see copySdDir), so any plain/encrypted combination works
 * as long as both SDs are unlocked. The one combination with a security consequence is
 * encrypted -> plaintext, which must be explicitly confirmed.
 */

import { SdLockedError } from '@shared/crypto/sd-key-registry';
import { getSdKeyRegistry } from './sd-file-system';

export class PlaintextMoveNotConfirmedError extends Error {
  constructor(
    readonly sourcePath: string,
    readonly targetPath: string
  ) {
    super(
      'Moving from an encrypted storage directory to an unencrypted one stores the content ' +
        'unencrypted. Confirmation is required.'
    );
    this.name = 'PlaintextMoveNotConfirmedError';
  }
}

/** Throws SdLockedError if either side is locked, PlaintextMoveNotConfirmedError if unconfirmed. */
export function assertCrossSdMoveAllowed(
  sourcePath: string,
  targetPath: string,
  confirmPlaintext: boolean
): void {
  const registry = getSdKeyRegistry();
  const source = registry.resolve(sourcePath);
  const target = registry.resolve(targetPath);

  for (const [resolved, path] of [
    [source, sourcePath],
    [target, targetPath],
  ] as const) {
    if (resolved?.state.kind === 'locked') throw new SdLockedError(resolved.root || path);
  }

  if (source && !target && !confirmPlaintext) {
    throw new PlaintextMoveNotConfirmedError(sourcePath, targetPath);
  }
}
