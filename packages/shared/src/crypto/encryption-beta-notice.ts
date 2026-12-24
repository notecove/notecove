/**
 * Encryption is in beta (GH #49). Every place that turns encryption on shows this warning and
 * makes the user acknowledge it. Set `ENCRYPTION_BETA` to false to remove the warning and the
 * acknowledgement requirement everywhere.
 */
export const ENCRYPTION_BETA = true;

export const ENCRYPTION_BETA_WARNING =
  'Encryption is in beta. It should work, but it has not been tested enough for us to trust it ' +
  'with notes you cannot afford to lose. It may break, and you could lose notes. Keep a separate ' +
  'backup of your notes before enabling it.';

export const ENCRYPTION_BETA_ACK_LABEL = 'I understand encryption is in beta and I could lose data';

/** Shown when converting an existing storage space to an encrypted one. */
export const ENCRYPTION_BETA_CONVERT_NOTE =
  'Converting copies your notes into a new encrypted storage space. Your original, unencrypted ' +
  'storage space is left untouched on disk.';
