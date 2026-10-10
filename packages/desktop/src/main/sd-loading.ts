/**
 * SD Loading Helpers
 *
 * Pure utility functions for filtering the list of storage directories
 * that are actually loaded (registered) during app initialization.
 * Dev SDs skipped in prod builds must be excluded from all downstream
 * initialization loops to prevent panics.
 */

interface StorageDir {
  id: string;
  name: string;
  path: string;
}

/**
 * Returns the subset of `allSDs` that were actually registered (not skipped, not locked).
 *
 * Throws if every SD was skipped and none are merely locked: the app cannot function
 * without at least one storage directory. When some SDs are locked an empty result is
 * valid; the caller shows the unlock prompt before opening the main window.
 *
 * @param allSDs - Full list of SDs from the database
 * @param skippedIds - IDs of SDs that were skipped during registration (e.g. dev SDs in prod)
 * @param lockedIds - IDs of encrypted SDs that are locked and not yet initialised
 */
export function getLoadedSDs<T extends StorageDir>(
  allSDs: T[],
  skippedIds: Set<string>,
  lockedIds: Set<string> = new Set()
): T[] {
  const loaded = allSDs.filter((sd) => !skippedIds.has(sd.id) && !lockedIds.has(sd.id));

  if (loaded.length === 0 && allSDs.length > 0 && !allSDs.some((sd) => lockedIds.has(sd.id))) {
    throw new Error(
      'No production storage directories available. ' +
        'All registered storage directories were created by a development build ' +
        'and cannot be opened in a production build. ' +
        'Open the app with a development build to access your data.'
    );
  }

  return loaded;
}
