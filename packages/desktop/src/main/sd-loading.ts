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
 * Returns the subset of `allSDs` that were actually registered (not skipped).
 *
 * Throws if every SD was skipped — the app cannot function without at least
 * one loaded storage directory.
 *
 * @param allSDs - Full list of SDs from the database
 * @param skippedIds - IDs of SDs that were skipped during registration (e.g. dev SDs in prod)
 */
export function getLoadedSDs<T extends StorageDir>(allSDs: T[], skippedIds: Set<string>): T[] {
  const loaded = allSDs.filter((sd) => !skippedIds.has(sd.id));

  if (loaded.length === 0 && allSDs.length > 0) {
    throw new Error(
      'No production storage directories available. ' +
        'All registered storage directories were created by a development build ' +
        'and cannot be opened in a production build. ' +
        'Open the app with a development build to access your data.'
    );
  }

  return loaded;
}
