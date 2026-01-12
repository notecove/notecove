import {
  formatNoteSlug,
  parseNoteSlug,
  parsedNoteSlugToUuid,
  isNoteSlugPattern,
  NOTE_SLUG_PREFIX,
  NOTE_MIN_PREFIX_LENGTH,
} from '../note-slug';
import { FULL_ENCODED_LENGTH } from '../task-slug';
import { uuidToCompact } from '../uuid-encoding';

describe('note-slug', () => {
  // Test UUIDs and their compact forms
  const testUuid1 = '550e8400-e29b-41d4-a716-446655440000';
  const testUuid2 = '123e4567-e89b-12d3-a456-426614174000';

  describe('formatNoteSlug', () => {
    it('should format a note slug with minimum prefix length', () => {
      const encoded = uuidToCompact(testUuid1);
      const result = formatNoteSlug(testUuid1, NOTE_MIN_PREFIX_LENGTH);

      expect(result.uniquePrefix).toHaveLength(NOTE_MIN_PREFIX_LENGTH);
      expect(result.short).toBe(`${NOTE_SLUG_PREFIX}-${result.uniquePrefix}`);
      expect(result.full).toBe(`${NOTE_SLUG_PREFIX}-${result.uniquePrefix}:${result.rest}`);
      expect(result.uniquePrefix + result.rest).toBe(encoded);
    });

    it('should use longer prefix when specified', () => {
      const result = formatNoteSlug(testUuid1, 5);

      expect(result.uniquePrefix).toHaveLength(5);
      expect(result.rest).toHaveLength(FULL_ENCODED_LENGTH - 5);
    });

    it('should enforce minimum prefix length', () => {
      const result = formatNoteSlug(testUuid1, 1);

      expect(result.uniquePrefix).toHaveLength(NOTE_MIN_PREFIX_LENGTH);
    });

    it('should handle compact UUID input', () => {
      const encoded = uuidToCompact(testUuid1);
      const result = formatNoteSlug(encoded, NOTE_MIN_PREFIX_LENGTH);

      expect(result.short).toBe(
        `${NOTE_SLUG_PREFIX}-${encoded.substring(0, NOTE_MIN_PREFIX_LENGTH)}`
      );
    });
  });

  describe('parseNoteSlug', () => {
    it('should parse a short slug', () => {
      const result = parseNoteSlug('note-abc');

      expect(result).not.toBeNull();
      expect(result!.partialId).toBe('abc');
      expect(result!.isComplete).toBe(false);
    });

    it('should parse a full slug with colon', () => {
      const encoded = uuidToCompact(testUuid1);
      const prefix = encoded.substring(0, NOTE_MIN_PREFIX_LENGTH);
      const rest = encoded.substring(NOTE_MIN_PREFIX_LENGTH);
      const result = parseNoteSlug(`note-${prefix}:${rest}`);

      expect(result).not.toBeNull();
      expect(result!.partialId).toBe(encoded);
      expect(result!.isComplete).toBe(true);
    });

    it('should parse a full slug without colon', () => {
      const encoded = uuidToCompact(testUuid1);
      const result = parseNoteSlug(`note-${encoded}`);

      expect(result).not.toBeNull();
      expect(result!.partialId).toBe(encoded);
      expect(result!.isComplete).toBe(true);
    });

    it('should be case-insensitive for "note" prefix', () => {
      const result1 = parseNoteSlug('NOTE-abc');
      const result2 = parseNoteSlug('Note-abc');
      const result3 = parseNoteSlug('nOtE-abc');

      expect(result1).not.toBeNull();
      expect(result2).not.toBeNull();
      expect(result3).not.toBeNull();
      expect(result1!.partialId).toBe('abc');
      expect(result2!.partialId).toBe('abc');
      expect(result3!.partialId).toBe('abc');
    });

    it('should return null for invalid format', () => {
      expect(parseNoteSlug('invalid')).toBeNull(); // no "note-" prefix
      expect(parseNoteSlug('note-')).toBeNull(); // no ID after prefix
      expect(parseNoteSlug('notes-abc')).toBeNull(); // wrong prefix (notes instead of note)
      expect(parseNoteSlug('task-abc')).toBeNull(); // wrong prefix
      expect(parseNoteSlug('-abc')).toBeNull(); // missing "note" prefix
    });

    it('should handle base64url characters in ID including hyphen and underscore', () => {
      const result = parseNoteSlug('note-abc_def-ghi');

      expect(result).not.toBeNull();
      expect(result!.partialId).toBe('abc_def-ghi');
    });

    it('should return null for ID with invalid characters', () => {
      // Contains invalid characters like @ ! $ etc
      const result1 = parseNoteSlug('note-abc@def');
      const result2 = parseNoteSlug('note-abc!def');
      const result3 = parseNoteSlug('note-abc$def');

      expect(result1).toBeNull();
      expect(result2).toBeNull();
      expect(result3).toBeNull();
    });

  });

  describe('parsedNoteSlugToUuid', () => {
    it('should convert complete parsed slug to UUID', () => {
      const encoded = uuidToCompact(testUuid1);
      const parsed = parseNoteSlug(`note-${encoded}`);

      expect(parsed).not.toBeNull();
      expect(parsed!.isComplete).toBe(true);

      const uuid = parsedNoteSlugToUuid(parsed!);
      expect(uuid).toBe(testUuid1);
    });

    it('should return null for incomplete slug', () => {
      const parsed = parseNoteSlug('note-abc');

      expect(parsed).not.toBeNull();
      expect(parsed!.isComplete).toBe(false);

      const uuid = parsedNoteSlugToUuid(parsed!);
      expect(uuid).toBeNull();
    });

  });

  describe('isNoteSlugPattern', () => {
    it('should return true for valid note slug patterns', () => {
      expect(isNoteSlugPattern('note-abc')).toBe(true);
      expect(isNoteSlugPattern('note-ABC')).toBe(true);
      expect(isNoteSlugPattern('note-abc123')).toBe(true);
      expect(isNoteSlugPattern('note-abc_def')).toBe(true);
      expect(isNoteSlugPattern('note-abc-def')).toBe(true);
      expect(isNoteSlugPattern('NOTE-abc')).toBe(true);
      expect(isNoteSlugPattern('  note-abc  ')).toBe(true); // with whitespace
    });

    it('should return false for non-matching patterns', () => {
      expect(isNoteSlugPattern('note')).toBe(false);
      expect(isNoteSlugPattern('note-')).toBe(false);
      expect(isNoteSlugPattern('notes-abc')).toBe(false);
      expect(isNoteSlugPattern('task-abc')).toBe(false);
      expect(isNoteSlugPattern('abc')).toBe(false);
      expect(isNoteSlugPattern('')).toBe(false);
    });
  });

  describe('round-trip conversion', () => {
    it('should convert UUID to slug and back', () => {
      const encoded = uuidToCompact(testUuid1);
      const slug = formatNoteSlug(testUuid1, NOTE_MIN_PREFIX_LENGTH);

      const parsed = parseNoteSlug(slug.full);
      expect(parsed).not.toBeNull();
      expect(parsed!.isComplete).toBe(true);

      const recovered = parsedNoteSlugToUuid(parsed!);
      expect(recovered).toBe(testUuid1);
    });

    it('should work with different UUIDs', () => {
      for (const uuid of [testUuid1, testUuid2]) {
        const slug = formatNoteSlug(uuid, NOTE_MIN_PREFIX_LENGTH);
        const parsed = parseNoteSlug(slug.full);
        const recovered = parsedNoteSlugToUuid(parsed!);
        expect(recovered).toBe(uuid);
      }
    });
  });
});
