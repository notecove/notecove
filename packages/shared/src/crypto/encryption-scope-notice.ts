/**
 * What encryption of a storage directory does not cover. Shown wherever a user turns encryption
 * on (desktop dialogs, profile wizard, CLI) so every entry point says the same thing. Encryption
 * of the local database is a separate follow-up.
 */
export const ENCRYPTION_SCOPE_NOTICE =
  'Encryption protects the notes in the storage space itself, for example in your cloud drive. ' +
  'This computer’s local database, thumbnail cache and temporary files are not encrypted.';
