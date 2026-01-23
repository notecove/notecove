import { validateSlugPrefix, SLUG_PREFIX_REGEX, SLUG_PREFIX_MAX_LENGTH } from '../project-types.js';

describe('project-types', () => {
  describe('validateSlugPrefix', () => {
    it('should accept valid slug prefixes', () => {
      expect(validateSlugPrefix('abc')).toBeNull();
      expect(validateSlugPrefix('project1')).toBeNull();
      expect(validateSlugPrefix('my_proj')).toBeNull();
      expect(validateSlugPrefix('a')).toBeNull();
      expect(validateSlugPrefix('1234567890')).toBeNull(); // max length
    });

    it('should reject empty prefix', () => {
      expect(validateSlugPrefix('')).toBe('Slug prefix is required');
    });

    it('should reject prefix longer than max length', () => {
      expect(validateSlugPrefix('12345678901')).toBe(
        `Slug prefix must be at most ${SLUG_PREFIX_MAX_LENGTH} characters`
      );
    });

    it('should reject uppercase letters', () => {
      expect(validateSlugPrefix('ABC')).toBe(
        'Slug prefix must contain only lowercase letters, numbers, and underscores'
      );
      expect(validateSlugPrefix('aBc')).toBe(
        'Slug prefix must contain only lowercase letters, numbers, and underscores'
      );
    });

    it('should reject hyphens (reserved for separator)', () => {
      expect(validateSlugPrefix('my-proj')).toBe(
        'Slug prefix must contain only lowercase letters, numbers, and underscores'
      );
    });

    it('should reject special characters', () => {
      expect(validateSlugPrefix('my.proj')).toBe(
        'Slug prefix must contain only lowercase letters, numbers, and underscores'
      );
      expect(validateSlugPrefix('my@proj')).toBe(
        'Slug prefix must contain only lowercase letters, numbers, and underscores'
      );
      expect(validateSlugPrefix('my proj')).toBe(
        'Slug prefix must contain only lowercase letters, numbers, and underscores'
      );
    });
  });

  describe('SLUG_PREFIX_REGEX', () => {
    it('should match valid prefixes', () => {
      expect(SLUG_PREFIX_REGEX.test('abc')).toBe(true);
      expect(SLUG_PREFIX_REGEX.test('a')).toBe(true);
      expect(SLUG_PREFIX_REGEX.test('123')).toBe(true);
      expect(SLUG_PREFIX_REGEX.test('my_proj')).toBe(true);
      expect(SLUG_PREFIX_REGEX.test('1234567890')).toBe(true);
    });

    it('should not match invalid prefixes', () => {
      expect(SLUG_PREFIX_REGEX.test('')).toBe(false);
      expect(SLUG_PREFIX_REGEX.test('12345678901')).toBe(false); // too long
      expect(SLUG_PREFIX_REGEX.test('ABC')).toBe(false);
      expect(SLUG_PREFIX_REGEX.test('my-proj')).toBe(false);
    });
  });
});
