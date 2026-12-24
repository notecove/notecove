/**
 * Sharding Utilities
 *
 * Helper functions for generating sharded directory paths to avoid
 * filesystem performance issues with large numbers of items in a single directory.
 *
 * Sharding uses the first two characters of the item ID to create a two-level
 * directory hierarchy:
 * - {baseDir}/{first_char}/{second_char}/{itemId}/
 *
 * Example:
 * - Item ID: "abc123-def456"
 * - Sharded path: "notes/a/b/abc123-def456/"
 *
 * This distributes items across up to 36*36 = 1,296 directories (a-z, 0-9),
 * keeping directory sizes manageable even with millions of items.
 */

/**
 * Generate a sharded path for an item.
 *
 * Creates a two-level directory hierarchy using the first two characters
 * of the item ID:
 * - {baseDir}/{first_char}/{second_char}/{itemId}/
 *
 * @param baseDir - Base directory (e.g., "notes", "tasks", "media/notes")
 * @param itemId - Item ID to shard (must be at least 2 characters)
 * @returns Sharded path with trailing slash
 *
 * @example
 * getShardedPath('notes', 'abc123') // → 'notes/a/b/abc123/'
 * getShardedPath('tasks', 'xyz456') // → 'tasks/x/y/xyz456/'
 * getShardedPath('media/notes', '01234567-89ab-cdef') // → 'media/notes/0/1/01234567-89ab-cdef/'
 *
 * @throws {Error} If itemId is less than 2 characters
 */
export function getShardedPath(baseDir: string, itemId: string): string {
  if (itemId.length < 2) {
    throw new Error(`Item ID must be at least 2 characters, got: "${itemId}"`);
  }

  validateItemId(itemId);

  const firstChar = itemId.charAt(0).toLowerCase();
  const secondChar = itemId.charAt(1).toLowerCase();

  return `${baseDir}/${firstChar}/${secondChar}/${itemId}/`;
}

/**
 * Generate a sharded directory path (without the item ID at the end).
 *
 * Useful for creating the parent directory before writing files.
 *
 * @param baseDir - Base directory (e.g., "notes", "tasks")
 * @param itemId - Item ID to shard (must be at least 2 characters)
 * @returns Sharded parent directory with trailing slash
 *
 * @example
 * getShardedDir('notes', 'abc123') // → 'notes/a/b/'
 *
 * @throws {Error} If itemId is less than 2 characters
 */
export function getShardedDir(baseDir: string, itemId: string): string {
  if (itemId.length < 2) {
    throw new Error(`Item ID must be at least 2 characters, got: "${itemId}"`);
  }

  validateItemId(itemId);

  const firstChar = itemId.charAt(0).toLowerCase();
  const secondChar = itemId.charAt(1).toLowerCase();

  return `${baseDir}/${firstChar}/${secondChar}/`;
}

/**
 * Validates that an item ID does not contain path traversal characters.
 * Rejects IDs containing: `/`, `\`, `..`, null bytes.
 */
function validateItemId(itemId: string): void {
  if (
    itemId.includes('/') ||
    itemId.includes('\\') ||
    itemId.includes('..') ||
    itemId.includes('\0')
  ) {
    throw new Error(`Item ID contains path traversal characters: "${itemId}"`);
  }
}

/**
 * Check if a path appears to be sharded (has the {first}/{second}/ structure).
 *
 * This is a heuristic check - it verifies that the path segments match the
 * expected pattern but doesn't validate the actual item ID.
 *
 * The function looks for a pattern of {single_char}/{single_char}/{itemId}
 * anywhere in the path, where itemId is at least 2 characters.
 *
 * @param path - Path to check
 * @returns True if the path appears to be sharded
 *
 * @example
 * isShardedPath('notes/a/b/abc123/') // → true
 * isShardedPath('notes/a/b/abc123/logs/') // → true
 * isShardedPath('notes/abc123/') // → false
 * isShardedPath('notes/a/abc123/') // → false (second level not single char)
 */
export function isShardedPath(path: string): boolean {
  const parts = path.split('/').filter((p) => p.length > 0);

  if (parts.length < 3) {
    return false;
  }

  // Look for the sharded pattern: {single_char}/{single_char}/{itemId (2+ chars)}
  // The pattern can appear anywhere in the path
  for (let i = 0; i <= parts.length - 3; i++) {
    const first = parts[i];
    const second = parts[i + 1];
    const third = parts[i + 2];

    if (
      first !== undefined &&
      first.length === 1 &&
      second !== undefined &&
      second.length === 1 &&
      third !== undefined &&
      third.length >= 2
    ) {
      return true;
    }
  }

  return false;
}
