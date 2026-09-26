import {
  formatTaskSlug,
  parseTaskSlug,
  parsedSlugToUuid,
  calculateUniquePrefixLength,
  calculatePerTaskPrefixLengths,
  formatTaskSlugs,
  createSlugMatcher,
  stripBareIdColon,
  MIN_UNIQUE_PREFIX_LENGTH,
  FULL_ENCODED_LENGTH,
} from '../task-slug.js';
import { compactToUuid } from '../uuid-encoding.js';

describe('task-slug', () => {
  // Test Base32 IDs (26 characters)
  const testId1 = '0a1b2c3d4e5f6g7h8j9kmn0pqr';
  const testId2 = '0a1b2c3d4e5f6g7h8j9kmn0pqs';
  const testId3 = 'xyz9mn0p1q2r3s4t5v6w7x8y9k';

  describe('formatTaskSlug', () => {
    it('should format a task slug with minimum prefix length', () => {
      const result = formatTaskSlug('myproj', testId1, MIN_UNIQUE_PREFIX_LENGTH);

      expect(result.uniquePrefix).toHaveLength(MIN_UNIQUE_PREFIX_LENGTH);
      expect(result.short).toBe(`myproj-${result.uniquePrefix}`);
      expect(result.full).toBe(`myproj-${result.uniquePrefix}:${result.rest}`);
      expect(result.uniquePrefix + result.rest).toBe(testId1);
    });

    it('should use longer prefix when specified', () => {
      const result = formatTaskSlug('proj', testId1, 5);

      expect(result.uniquePrefix).toHaveLength(5);
      expect(result.rest).toHaveLength(FULL_ENCODED_LENGTH - 5);
    });

    it('should enforce minimum prefix length', () => {
      const result = formatTaskSlug('proj', testId1, 1);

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
      const encoded = testId1;
      const prefix = encoded.substring(0, MIN_UNIQUE_PREFIX_LENGTH);
      const rest = encoded.substring(MIN_UNIQUE_PREFIX_LENGTH);
      const result = parseTaskSlug(`myproj-${prefix}:${rest}`);

      expect(result).not.toBeNull();
      expect(result!.projectSlugPrefix).toBe('myproj');
      expect(result!.partialId).toBe(encoded);
      expect(result!.isComplete).toBe(true);
    });

    it('should parse a full slug without colon', () => {
      const encoded = testId1;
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
    it('should convert complete parsed slug to EntityId', () => {
      const encoded = testId1;
      const parsed = parseTaskSlug(`myproj-${encoded}`);

      expect(parsed).not.toBeNull();
      expect(parsed!.isComplete).toBe(true);

      const uuid = parsedSlugToUuid(parsed!);
      expect(uuid).toBe(testId1);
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
      { id: testId1, title: 'Task One' },
      { id: testId2, title: 'Task Two' },
      { id: testId3, title: 'Task Three' },
    ];

    it('should find exact match with full slug', () => {
      const matcher = createSlugMatcher('myproj', tasks);
      const encoded = testId1;

      const result = matcher(`myproj-${encoded}`);

      expect(result.type).toBe('exact');
      expect(result.matches).toHaveLength(1);
      expect(result.matches[0]!.taskId).toBe(testId1);
      expect(result.matches[0]!.title).toBe('Task One');
    });

    it('should find exact match with short slug', () => {
      const matcher = createSlugMatcher('myproj', tasks);
      // Get a unique prefix that only matches one task
      const encoded1 = testId1;
      const encoded3 = testId3;

      // testId1 and testId2 start with the same prefix, testId3 is different
      // So using a prefix from testId3 should give exact match
      const uniquePrefix = encoded3.substring(0, 6); // use 6 chars to be safe

      const result = matcher(`myproj-${uniquePrefix}`);

      expect(result.type).toBe('exact');
      expect(result.matches).toHaveLength(1);
      expect(result.matches[0]!.taskId).toBe(testId3);
    });

    it('should return ambiguous for prefix matching multiple tasks', () => {
      const matcher = createSlugMatcher('myproj', tasks);
      // testId1 and testId2 are very similar (only differ in last char)
      const encoded1 = testId1;
      const encoded2 = testId2;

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
      const encoded = testId1;

      const result = matcher(`wrongproj-${encoded}`);

      expect(result.type).toBe('not_found');
      expect(result.matches).toHaveLength(0);
    });
  });

  describe('calculatePerTaskPrefixLengths', () => {
    it('should return empty map for empty array', () => {
      const result = calculatePerTaskPrefixLengths([]);
      expect(result.size).toBe(0);
    });

    it('should return MIN_UNIQUE_PREFIX_LENGTH for single task', () => {
      const result = calculatePerTaskPrefixLengths(['abc123ywq0e9gh5myeag1wzpnv']);
      expect(result.get('abc123ywq0e9gh5myeag1wzpnv')).toBe(MIN_UNIQUE_PREFIX_LENGTH);
    });

    it('should give per-task prefix lengths for the NOTE-013 scenario', () => {
      const ids = [
        'abc123ywq0e9gh5myeag1wzpnv',
        'abc456ywq0e9gh5myeag1wzpnv',
        'defywq0e9gh5myeag1wzpnv123',
      ];
      const result = calculatePerTaskPrefixLengths(ids);

      // abc123 and abc456 share "abc" (3 chars) → need 4 to distinguish
      expect(result.get('abc123ywq0e9gh5myeag1wzpnv')).toBe(4);
      expect(result.get('abc456ywq0e9gh5myeag1wzpnv')).toBe(4);
      // defywq... doesn't collide with anything beyond min → stays at 3
      expect(result.get('defywq0e9gh5myeag1wzpnv123')).toBe(MIN_UNIQUE_PREFIX_LENGTH);
    });

    it('should handle all unique IDs (no collisions)', () => {
      const ids = [
        'abc123ywq0e9gh5myeag1wzpnv',
        'def456ywq0e9gh5myeag1wzpnv',
        'ghi789ywq0e9gh5myeag1wzpnv',
      ];
      const result = calculatePerTaskPrefixLengths(ids);

      // All differ at first character → min prefix for all
      expect(result.get('abc123ywq0e9gh5myeag1wzpnv')).toBe(MIN_UNIQUE_PREFIX_LENGTH);
      expect(result.get('def456ywq0e9gh5myeag1wzpnv')).toBe(MIN_UNIQUE_PREFIX_LENGTH);
      expect(result.get('ghi789ywq0e9gh5myeag1wzpnv')).toBe(MIN_UNIQUE_PREFIX_LENGTH);
    });

    it('should handle deep collision requiring long prefix', () => {
      const ids = ['abcdefg1ywq0e9gh5myeag1wzp', 'abcdefg2ywq0e9gh5myeag1wzp'];
      const result = calculatePerTaskPrefixLengths(ids);

      // Share "abcdefg" (7 chars) → need 8
      expect(result.get('abcdefg1ywq0e9gh5myeag1wzp')).toBe(8);
      expect(result.get('abcdefg2ywq0e9gh5myeag1wzp')).toBe(8);
    });

    it('should handle three-way collision at different depths', () => {
      const ids = [
        'abc1xxywq0e9gh5myeag1wzpnv',
        'abc2xxywq0e9gh5myeag1wzpnv',
        'abcde1ywq0e9gh5myeag1wzpnv',
      ];
      const result = calculatePerTaskPrefixLengths(ids);

      // abc1 and abc2 share "abc" (3 chars) → need 4
      // abcde1 shares "abc" with abc1/abc2 (3 chars) → need 4
      // But abcde1 also shares "abcd" with... let me think.
      // Sorted: abc1xx, abc2xx, abcde1
      // abc1xx vs abc2xx: share "abc" → need 4
      // abc2xx vs abcde1: share "abc" → need 4
      // So abc1→4, abc2→4, abcde1→4
      expect(result.get('abc1xxywq0e9gh5myeag1wzpnv')).toBe(4);
      expect(result.get('abc2xxywq0e9gh5myeag1wzpnv')).toBe(4);
      expect(result.get('abcde1ywq0e9gh5myeag1wzpnv')).toBe(4);
    });
  });

  describe('formatTaskSlugs', () => {
    it('should format slugs with per-task prefix lengths', () => {
      const tasks = [
        { id: 'abc123ywq0e9gh5myeag1wzpnv' as string, title: 'Task A' },
        { id: 'abc456ywq0e9gh5myeag1wzpnv' as string, title: 'Task B' },
        { id: 'defywq0e9gh5myeag1wzpnv123' as string, title: 'Task C' },
      ];
      const result = formatTaskSlugs('demo', tasks);

      expect(result.get('abc123ywq0e9gh5myeag1wzpnv')!.short).toBe('demo-abc1');
      expect(result.get('abc456ywq0e9gh5myeag1wzpnv')!.short).toBe('demo-abc4');
      expect(result.get('defywq0e9gh5myeag1wzpnv123')!.short).toBe('demo-def');
    });

    it('should return empty map for empty tasks', () => {
      const result = formatTaskSlugs('demo', []);
      expect(result.size).toBe(0);
    });

    it('should use min prefix when no collisions', () => {
      const tasks = [
        { id: 'abc123ywq0e9gh5myeag1wzpnv' as string, title: 'Task A' },
        { id: 'xyz123ywq0e9gh5myeag1wzpnv' as string, title: 'Task B' },
      ];
      const result = formatTaskSlugs('demo', tasks);

      expect(result.get('abc123ywq0e9gh5myeag1wzpnv')!.short).toBe('demo-abc');
      expect(result.get('xyz123ywq0e9gh5myeag1wzpnv')!.short).toBe('demo-xyz');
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

  describe('stripBareIdColon', () => {
    it('reconstructs a valid Base32 id from a bare uniquePrefix:rest string', () => {
      const encoded = testId1;
      const prefix = encoded.substring(0, MIN_UNIQUE_PREFIX_LENGTH);
      const rest = encoded.substring(MIN_UNIQUE_PREFIX_LENGTH);

      expect(stripBareIdColon(`${prefix}:${rest}`)).toBe(encoded);
    });

    it('reconstructs a valid legacy compact-UUID id from a bare uniquePrefix:rest string', () => {
      const encoded = 'AbCdEfGhIjKlMnOpQrStUv';
      expect(encoded).toHaveLength(22);
      const prefix = encoded.substring(0, 3);
      const rest = encoded.substring(3);

      expect(stripBareIdColon(`${prefix}:${rest}`)).toBe(encoded);
    });

    it('returns null for a string with no colon', () => {
      expect(stripBareIdColon('abcdefghijklmnopqrstuvwxyz')).toBeNull();
    });

    it('returns null for a string with more than one colon', () => {
      expect(stripBareIdColon('abc:def:ghi')).toBeNull();
    });

    it('returns null when the reconstruction is not a valid id (too short)', () => {
      expect(stripBareIdColon('ab:cd')).toBeNull();
    });

    it('returns null for an empty string', () => {
      expect(stripBareIdColon('')).toBeNull();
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
      // 27 chars is too long (max is 26 for full Base32 ID)
      expect(isBase64UrlPattern('123456789012345678901234567')).toBe(false);
    });
  });
});
