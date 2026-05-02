/**
 * Discriminated union type for Yjs transaction/update origins.
 *
 * Every call to `doc.transact()` or `Y.applyUpdate()` should pass one of these // adr-lint-ignore: apply-update-origin
 * values as the origin parameter. Update handlers (`doc.on('update', ...)`) can
 * then use the typed origin to decide how to handle each update.
 *
 * - `'user'`    — User-initiated change (should be persisted to disk)
 * - `'load'`    — Initial load from disk (suppress persistence)
 * - `'reload'`  — Full reload from disk for cross-instance sync (suppress persistence)
 * - `'ipc'`     — Update from renderer via IPC (already persisted, prevent double-write)
 * - `'sync'`    — Incremental sync from other instances (already on disk)
 * - `'remote'`  — Applied from another doc instance (e.g., NoteDoc.applyUpdate default)
 * - `'warmup'`    — iOS editor warmup transact on focus
 * - `'migration'` — Data migration transact (content reference updates, etc.)
 * - `'peer'`      — Update received from a peer device via MPC (suppress disk write, broadcast only)
 */
export type UpdateOrigin =
  | 'user'
  | 'load'
  | 'reload'
  | 'ipc'
  | 'sync'
  | 'remote'
  | 'warmup'
  | 'migration'
  | 'peer';

/** Runtime array of all valid UpdateOrigin values, for iteration and validation. */
export const UPDATE_ORIGINS: readonly UpdateOrigin[] = [
  'user',
  'load',
  'reload',
  'ipc',
  'sync',
  'remote',
  'warmup',
  'migration',
  'peer',
] as const;
