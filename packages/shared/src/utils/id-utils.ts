/**
 * Note ID Utility Functions
 *
 * Utilities for handling different note ID formats:
 * - Full EntityId: 36 chars with dashes (e.g., 550e8400-e29b-41d4-a716-446655440000)
 * - Base32 ID: 26 chars Crockford Base32 (e.g., 7zjn42r72k7cgzy589m7jy7f7f)
 * - Compact EntityId: 22 chars base64url (e.g., VQ6EAOKbQdSnFkRmVUQAAA)
 */

/**
 * Normalizes a note ID to its canonical form.
 *
 * Normalization rules:
 * - Full UUIDs (36 chars with dashes): Convert to lowercase
 * - Base32 IDs (26 chars): Convert to lowercase
 * - Compact UUIDs (22 chars): Preserve case (base64url is case-sensitive)
 * - Invalid/unknown formats: Return unchanged
 * - Null/undefined: Return null
 *
 * @param noteId The note ID to normalize, or null/undefined
 * @returns The normalized note ID, or null if input was null/undefined
 *
 * @example
 * normalizeNoteId('550E8400-E29B-41D4-A716-446655440000') // => '550e8400-e29b-41d4-a716-446655440000'
 * normalizeNoteId('0A1B2C3D4E5F6G7H8J9KMN0PQR')          // => '0a1b2c3d4e5f6g7h8j9kmn0pqr'
 * normalizeNoteId('VQ6EAOKbQdSnFkRmVUQAAA')              // => 'VQ6EAOKbQdSnFkRmVUQAAA' (unchanged)
 * normalizeNoteId(null)                                  // => null
 */
export function normalizeNoteId(noteId: string | null | undefined): string | null {
  // Handle null/undefined
  if (noteId === null || noteId === undefined) {
    return null;
  }

  // Full EntityId (36 chars with dashes): lowercase
  if (noteId.length === 36) {
    return noteId.toLowerCase();
  }

  // Base32 ID (26 chars): lowercase
  if (noteId.length === 26) {
    return noteId.toLowerCase();
  }

  // Compact EntityId (22 chars): preserve case (base64url is case-sensitive)
  // Everything else: return unchanged
  return noteId;
}
