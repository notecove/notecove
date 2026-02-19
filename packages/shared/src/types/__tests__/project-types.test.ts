import {
  validateSlugPrefix,
  SLUG_PREFIX_REGEX,
  SLUG_PREFIX_MAX_LENGTH,
  DEFAULT_TYPES,
  TASK_TYPE_ICONS,
} from '../project-types.js';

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

  describe('TASK_TYPE_ICONS', () => {
    it('should contain all expected icon IDs', () => {
      const expectedIds = [
        'bug',
        'feature',
        'chore',
        'task',
        'question',
        'docs',
        'security',
        'performance',
        'config',
      ];
      for (const id of expectedIds) {
        expect(TASK_TYPE_ICONS).toContainEqual(expect.objectContaining({ id }));
      }
    });

    it('should have name and id for each entry', () => {
      for (const icon of TASK_TYPE_ICONS) {
        expect(icon.id).toBeTruthy();
        expect(icon.name).toBeTruthy();
      }
    });
  });

  describe('DEFAULT_TYPES', () => {
    it('should use icon IDs from TASK_TYPE_ICONS, not emoji', () => {
      const validIds = TASK_TYPE_ICONS.map((i) => i.id);
      for (const type of DEFAULT_TYPES) {
        expect(type.icon).toBeDefined();
        expect(validIds).toContain(type.icon);
        // Ensure not an emoji (emoji chars are multi-byte)
        if (type.icon) {
          expect(type.icon).toMatch(/^[a-z_]+$/);
        }
      }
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
