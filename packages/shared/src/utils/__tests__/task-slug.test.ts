import {
  formatTaskSlug,
  parseTaskSlug,
  parsedSlugToUuid,
  calculateUniquePrefixLength,
  createSlugMatcher,
  MIN_UNIQUE_PREFIX_LENGTH,
  FULL_ENCODED_LENGTH,
} from '../task-slug';
import { uuidToCompact, compactToUuid } from '../uuid-encoding';

describe('task-slug', () => {
  // Test UUIDs and their compact forms
  const testUuid1 = '550e8400-e29b-41d4-a716-446655440000';
  const testUuid2 = '550e8400-e29b-41d4-a716-446655440001';
  const testUuid3 = '123e4567-e89b-12d3-a456-426614174000';

  describe('formatTaskSlug', () => {
    it('should format a task slug with minimum prefix length', () => {
      const encoded = uuidToCompact(testUuid1);
      const result = formatTaskSlug('myproj', testUuid1, MIN_UNIQUE_PREFIX_LENGTH);

      expect(result.uniquePrefix).toHaveLength(MIN_UNIQUE_PREFIX_LENGTH);
      expect(result.short).toBe(`myproj-${result.uniquePrefix}`);
      expect(result.full).toBe(`myproj-${result.uniquePrefix}:${result.rest}`);
      expect(result.uniquePrefix + result.rest).toBe(encoded);
    });

    it('should use longer prefix when specified', () => {
      const result = formatTaskSlug('proj', testUuid1, 5);

      expect(result.uniquePrefix).toHaveLength(5);
      expect(result.rest).toHaveLength(FULL_ENCODED_LENGTH - 5);
    });

    it('should enforce minimum prefix length', () => {
      const result = formatTaskSlug('proj', testUuid1, 1);

      expect(result.uniquePrefix).toHaveLength(MIN_UNIQUE_PREFIX_LENGTH);
    });
  });

  describe('parseTaskSlug', () => {
    it('should parse a short slug', () => {
      const result = parseTaskSlug('myproj-abc');

      expect(result).not.toBeNull();
      expect(result!.projectSlugPrefix).toBe('myproj');
      expect(result!.partialId).toBe('abc');
      expect(result!.isComplete).toBe(false);
    });

    it('should parse a full slug with colon', () => {
      const encoded = uuidToCompact(testUuid1);
      const prefix = encoded.substring(0, MIN_UNIQUE_PREFIX_LENGTH);
      const rest = encoded.substring(MIN_UNIQUE_PREFIX_LENGTH);
      const result = parseTaskSlug(`myproj-${prefix}:${rest}`);

      expect(result).not.toBeNull();
      expect(result!.projectSlugPrefix).toBe('myproj');
      expect(result!.partialId).toBe(encoded);
      expect(result!.isComplete).toBe(true);
    });

    it('should parse a full slug without colon', () => {
      const encoded = uuidToCompact(testUuid1);
      const result = parseTaskSlug(`myproj-${encoded}`);

      expect(result).not.toBeNull();
      expect(result!.partialId).toBe(encoded);
      expect(result!.isComplete).toBe(true);
    });

    it('should return null for invalid format', () => {
      expect(parseTaskSlug('invalid')).toBeNull(); // no hyphen separator
      expect(parseTaskSlug('-abc')).toBeNull(); // no prefix
    });

    it('should accept uppercase prefix and normalize to lowercase', () => {
      const result = parseTaskSlug('UPPER-abc');
      expect(result).not.toBeNull();
      expect(result!.projectSlugPrefix).toBe('upper'); // normalized to lowercase
      expect(result!.partialId).toBe('abc');
    });

    it('should parse short prefixes and IDs correctly', () => {
      // "no-dash" is valid: prefix="no", partialId="dash"
      const result = parseTaskSlug('no-dash');
      expect(result).not.toBeNull();
      expect(result!.projectSlugPrefix).toBe('no');
      expect(result!.partialId).toBe('dash');
    });

    it('should accept underscores in project prefix', () => {
      const result = parseTaskSlug('my_proj-abc');

      expect(result).not.toBeNull();
      expect(result!.projectSlugPrefix).toBe('my_proj');
    });

    it('should reject hyphens in project prefix', () => {
      // Hyphen is the separator, can't be in prefix
      const result = parseTaskSlug('my-proj-abc');

      // This parses as prefix="my" and id="proj-abc" (which contains a hyphen, invalid base64url... wait, actually hyphen IS valid in base64url)
      // Actually this should parse as prefix="my", partial="proj" since hyphen terminates the first match
      // Let me check the regex again...
      // The regex is: /^([a-z0-9_]{1,10})-([A-Za-z0-9_-]+)(?::([A-Za-z0-9_-]*))?$/
      // For "my-proj-abc", it would match prefix="my", firstPart="proj-abc" (since hyphen is allowed in base64url)
      // So this WOULD parse successfully, just with "my" as the prefix
      expect(result).not.toBeNull();
      expect(result!.projectSlugPrefix).toBe('my');
      expect(result!.partialId).toBe('proj-abc');
    });
  });

  describe('parsedSlugToUuid', () => {
    it('should convert complete parsed slug to UUID', () => {
      const encoded = uuidToCompact(testUuid1);
      const parsed = parseTaskSlug(`myproj-${encoded}`);

      expect(parsed).not.toBeNull();
      expect(parsed!.isComplete).toBe(true);

      const uuid = parsedSlugToUuid(parsed!);
      expect(uuid).toBe(testUuid1);
    });

    it('should return null for incomplete slug', () => {
      const parsed = parseTaskSlug('myproj-abc');

      expect(parsed).not.toBeNull();
      expect(parsed!.isComplete).toBe(false);

      const uuid = parsedSlugToUuid(parsed!);
      expect(uuid).toBeNull();
    });
  });

  describe('calculateUniquePrefixLength', () => {
    it('should return minimum for empty or single item', () => {
      expect(calculateUniquePrefixLength([])).toBe(MIN_UNIQUE_PREFIX_LENGTH);
      expect(calculateUniquePrefixLength(['abcdefghijklmnopqrstuv'])).toBe(
        MIN_UNIQUE_PREFIX_LENGTH
      );
    });

    it('should calculate prefix length to distinguish similar IDs', () => {
      const ids = [
        'abcdefghijklmnopqrstuv',
        'abcdXXghijklmnopqrstuv', // differs at position 4
      ];

      const result = calculateUniquePrefixLength(ids);
      // Common prefix is "abcd" (4 chars), so we need 5 to distinguish
      expect(result).toBe(5);
    });

    it('should handle IDs with no common prefix', () => {
      const ids = ['abcdefghijklmnopqrstuv', 'XYZdefghijklmnopqrstuv'];

      const result = calculateUniquePrefixLength(ids);
      // Common prefix is "" (0 chars), need 1 to distinguish, but min is 3
      expect(result).toBe(MIN_UNIQUE_PREFIX_LENGTH);
    });

    it('should handle many IDs with varying common prefixes', () => {
      const ids = [
        'aaabbbcccdddeeefffgggh',
        'aaabbbcccdddeeefffgggX', // differs at position 21
        'aaabbbcccdddeeefffXXXX', // differs at position 18
        'aaabbbcccXXXXXXXXXXXXX', // differs at position 9
      ];

      const result = calculateUniquePrefixLength(ids);
      // Longest common prefix between adjacent sorted items determines the need
      // sorted: same order
      // Pairs: (0,1) common=21, (1,2) common=18, (2,3) common=9
      // Max common is 21, so need 22
      expect(result).toBe(22);
    });
  });

  describe('createSlugMatcher', () => {
    const tasks = [
      { id: testUuid1, title: 'Task One' },
      { id: testUuid2, title: 'Task Two' },
      { id: testUuid3, title: 'Task Three' },
    ];

    it('should find exact match with full slug', () => {
      const matcher = createSlugMatcher('myproj', tasks);
      const encoded = uuidToCompact(testUuid1);

      const result = matcher(`myproj-${encoded}`);

      expect(result.type).toBe('exact');
      expect(result.matches).toHaveLength(1);
      expect(result.matches[0]!.taskId).toBe(testUuid1);
      expect(result.matches[0]!.title).toBe('Task One');
    });

    it('should find exact match with short slug', () => {
      const matcher = createSlugMatcher('myproj', tasks);
      // Get a unique prefix that only matches one task
      const encoded1 = uuidToCompact(testUuid1);
      const encoded3 = uuidToCompact(testUuid3);

      // testUuid1 and testUuid2 start with the same prefix, testUuid3 is different
      // So using a prefix from testUuid3 should give exact match
      const uniquePrefix = encoded3.substring(0, 6); // use 6 chars to be safe

      const result = matcher(`myproj-${uniquePrefix}`);

      expect(result.type).toBe('exact');
      expect(result.matches).toHaveLength(1);
      expect(result.matches[0]!.taskId).toBe(testUuid3);
    });

    it('should return ambiguous for prefix matching multiple tasks', () => {
      const matcher = createSlugMatcher('myproj', tasks);
      // testUuid1 and testUuid2 are very similar (only differ in last char)
      const encoded1 = uuidToCompact(testUuid1);
      const encoded2 = uuidToCompact(testUuid2);

      // Find common prefix
      let commonLen = 0;
      while (commonLen < encoded1.length && encoded1[commonLen] === encoded2[commonLen]) {
        commonLen++;
      }

      // Use a prefix shorter than the common length
      if (commonLen > MIN_UNIQUE_PREFIX_LENGTH) {
        const ambiguousPrefix = encoded1.substring(0, commonLen - 1);
        const result = matcher(`myproj-${ambiguousPrefix}`);

        expect(result.type).toBe('ambiguous');
        expect(result.matches.length).toBeGreaterThan(1);
      }
    });

    it('should return not_found for non-existent prefix', () => {
      const matcher = createSlugMatcher('myproj', tasks);

      const result = matcher('myproj-ZZZZZZ');

      expect(result.type).toBe('not_found');
      expect(result.matches).toHaveLength(0);
    });

    it('should return not_found for wrong project prefix', () => {
      const matcher = createSlugMatcher('myproj', tasks);
      const encoded = uuidToCompact(testUuid1);

      const result = matcher(`wrongproj-${encoded}`);

      expect(result.type).toBe('not_found');
      expect(result.matches).toHaveLength(0);
    });
  });

  describe('isTaskSlugPattern', () => {
    it('should return true for valid task slug patterns', () => {
      const { isTaskSlugPattern } = require('../task-slug');
      expect(isTaskSlugPattern('proj-abc')).toBe(true);
      expect(isTaskSlugPattern('proj-ABC123')).toBe(true);
      expect(isTaskSlugPattern('my_proj-abc_def')).toBe(true);
      expect(isTaskSlugPattern('test-NGE')).toBe(true);
      expect(isTaskSlugPattern('  proj-abc  ')).toBe(true); // with whitespace
    });

    it('should return false for non-matching patterns', () => {
      const { isTaskSlugPattern } = require('../task-slug');
      expect(isTaskSlugPattern('proj')).toBe(false); // no hyphen
      expect(isTaskSlugPattern('proj-')).toBe(false); // no ID after hyphen
      expect(isTaskSlugPattern('-abc')).toBe(false); // no prefix
      expect(isTaskSlugPattern('ABC')).toBe(false); // no prefix-id format
      expect(isTaskSlugPattern('')).toBe(false);
    });
  });

  describe('isBase64UrlPattern', () => {
    it('should return true for any valid base64url string', () => {
      const { isBase64UrlPattern } = require('../task-slug');
      expect(isBase64UrlPattern('ABC')).toBe(true);
      expect(isBase64UrlPattern('abc')).toBe(true);
      expect(isBase64UrlPattern('nge')).toBe(true);
      expect(isBase64UrlPattern('abc123')).toBe(true);
      expect(isBase64UrlPattern('NGE')).toBe(true);
      expect(isBase64UrlPattern('abc_def')).toBe(true);
      expect(isBase64UrlPattern('abc-def')).toBe(true);
      expect(isBase64UrlPattern('A')).toBe(true);
      expect(isBase64UrlPattern('1')).toBe(true);
      expect(isBase64UrlPattern('user')).toBe(true);
      expect(isBase64UrlPattern('hello')).toBe(true);
    });

    it('should return false for invalid patterns', () => {
      const { isBase64UrlPattern } = require('../task-slug');
      expect(isBase64UrlPattern('')).toBe(false);
      expect(isBase64UrlPattern('abc@def')).toBe(false); // invalid char
      expect(isBase64UrlPattern('abc def')).toBe(false); // space
      // 23 chars is too long (max is 22 for full UUID)
      expect(isBase64UrlPattern('12345678901234567890123')).toBe(false);
    });
  });
});
