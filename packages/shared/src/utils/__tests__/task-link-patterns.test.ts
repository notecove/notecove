/**
 * Tests for Task Link Pattern Utilities
 *
 * Task links use the syntax [[T:taskId|Title Text]] where:
 * - T: is a prefix to distinguish from note links
 * - taskId is the full task ID (26-char Base32 or 22-char legacy Base64)
 * - Title Text is the task title at time of insertion (fallback for deleted tasks)
 */

import {
  TASK_LINK_PATTERN,
  TASK_LINK_NEAR_MISS_PATTERN,
  parseTaskLink,
  isTaskLink,
  isNearMissTaskLink,
  formatTaskLinkSyntax,
  extractTaskLinks,
  findTaskLinksInSegments,
  splitInlineCode,
  mergeSplitTaskLinkNodes,
} from '../task-link-patterns.js';

// Example IDs for testing
const BASE32_ID = '7zjn42r72k7cgzy589m7jy7f7f'; // 26 chars
const BASE64_ID = 'VQ6EAOKbQdSnFkRmVUQAAA'; // 22 chars (legacy)
const SHORT_ID = 'abc123def456ghi789jkl'; // Not a valid full ID

describe('TASK_LINK_PATTERN', () => {
  it('should match task link with full Base32 ID and title', () => {
    const text = `Check out [[T:${BASE32_ID}|Fix login bug]]`;
    const matches = text.match(TASK_LINK_PATTERN);
    expect(matches).not.toBeNull();
    expect(matches![0]).toBe(`[[T:${BASE32_ID}|Fix login bug]]`);
  });

  it('should match task link with legacy Base64 ID and title', () => {
    const text = `See [[T:${BASE64_ID}|Update dashboard]]`;
    const matches = text.match(TASK_LINK_PATTERN);
    expect(matches).not.toBeNull();
    expect(matches![0]).toBe(`[[T:${BASE64_ID}|Update dashboard]]`);
  });

  it('should match multiple task links in text', () => {
    const text = `See [[T:${BASE32_ID}|Task One]] and [[T:${BASE64_ID}|Task Two]]`;
    const regex = new RegExp(TASK_LINK_PATTERN.source, TASK_LINK_PATTERN.flags);
    const matches = [...text.matchAll(regex)];
    expect(matches).toHaveLength(2);
    expect(matches[0][0]).toBe(`[[T:${BASE32_ID}|Task One]]`);
    expect(matches[1][0]).toBe(`[[T:${BASE64_ID}|Task Two]]`);
  });

  it('should be case-insensitive for T: prefix', () => {
    const text1 = `[[T:${BASE32_ID}|My Task]]`;
    const text2 = `[[t:${BASE32_ID}|My Task]]`;
    expect(text1.match(TASK_LINK_PATTERN)).not.toBeNull();
    expect(text2.match(TASK_LINK_PATTERN)).not.toBeNull();
  });

  it('should match task link with pipe character in title', () => {
    const text = `[[T:${BASE32_ID}|Fix A | B issue]]`;
    const matches = text.match(TASK_LINK_PATTERN);
    expect(matches).not.toBeNull();
    expect(matches![0]).toBe(`[[T:${BASE32_ID}|Fix A | B issue]]`);
  });

  it('should NOT match inter-note links (no T: prefix)', () => {
    const text = '[[550e8400-e29b-41d4-a716-446655440000|My Note]]';
    const matches = text.match(TASK_LINK_PATTERN);
    expect(matches).toBeNull();
  });

  it('should NOT match old format without title', () => {
    const text = `[[T:myproj-abc]]`;
    const matches = text.match(TASK_LINK_PATTERN);
    expect(matches).toBeNull();
  });

  it('should NOT match if missing title after pipe', () => {
    const text = `[[T:${BASE32_ID}|]]`;
    const matches = text.match(TASK_LINK_PATTERN);
    expect(matches).toBeNull();
  });

  it('should match title with a single [bracket] pair', () => {
    const text = `[[T:${BASE32_ID}|Fix [css] bug]]`;
    const matches = text.match(TASK_LINK_PATTERN);
    expect(matches).not.toBeNull();
    expect(matches![0]).toBe(`[[T:${BASE32_ID}|Fix [css] bug]]`);
  });

  it('should match title with multiple [bracket] pairs', () => {
    const text = `[[T:${BASE32_ID}|[feat] Fix [css] and [js] bugs]]`;
    const matches = text.match(TASK_LINK_PATTERN);
    expect(matches).not.toBeNull();
    expect(matches![0]).toBe(`[[T:${BASE32_ID}|[feat] Fix [css] and [js] bugs]]`);
  });

  it('should match the exact failing case from bug report', () => {
    const id = 'hkz61fg96nzckkc11tecrpb3cs';
    const title =
      'VIOLATION [task-crdt-structure] Priority direction inverted: code says 1=highest, ADR says 1=lowest';
    const text = `[[T:${id}|${title}]]`;
    const matches = text.match(TASK_LINK_PATTERN);
    expect(matches).not.toBeNull();
    expect(matches![0]).toBe(text);
  });
});

describe('parseTaskLink', () => {
  it('should parse task link with Base32 ID and title', () => {
    const result = parseTaskLink(`[[T:${BASE32_ID}|Fix login bug]]`);
    expect(result).not.toBeNull();
    expect(result!.taskId).toBe(BASE32_ID);
    expect(result!.title).toBe('Fix login bug');
  });

  it('should parse task link with legacy Base64 ID', () => {
    const result = parseTaskLink(`[[T:${BASE64_ID}|Update dashboard]]`);
    expect(result).not.toBeNull();
    expect(result!.taskId).toBe(BASE64_ID);
    expect(result!.title).toBe('Update dashboard');
  });

  it('should handle case-insensitive T: prefix', () => {
    const result1 = parseTaskLink(`[[T:${BASE32_ID}|My Task]]`);
    const result2 = parseTaskLink(`[[t:${BASE32_ID}|My Task]]`);
    expect(result1).not.toBeNull();
    expect(result2).not.toBeNull();
    expect(result1!.taskId).toBe(BASE32_ID);
    expect(result2!.taskId).toBe(BASE32_ID);
  });

  it('should handle title with pipe character', () => {
    const result = parseTaskLink(`[[T:${BASE32_ID}|Fix A | B issue]]`);
    expect(result).not.toBeNull();
    expect(result!.title).toBe('Fix A | B issue');
  });

  it('should handle title with special characters', () => {
    const result = parseTaskLink(`[[T:${BASE32_ID}|Task: "fix" <bugs> & more!]]`);
    expect(result).not.toBeNull();
    expect(result!.title).toBe('Task: "fix" <bugs> & more!');
  });

  it('should parse title containing a [bracket] pair', () => {
    const result = parseTaskLink(`[[T:${BASE32_ID}|Fix [css] bug]]`);
    expect(result).not.toBeNull();
    expect(result!.taskId).toBe(BASE32_ID);
    expect(result!.title).toBe('Fix [css] bug');
  });

  it('should parse title with multiple [bracket] pairs', () => {
    const result = parseTaskLink(`[[T:${BASE32_ID}|[feat] Fix [css] and [js] bugs]]`);
    expect(result).not.toBeNull();
    expect(result!.title).toBe('[feat] Fix [css] and [js] bugs');
  });

  it('should parse the exact failing case from bug report', () => {
    const id = 'hkz61fg96nzckkc11tecrpb3cs';
    const title =
      'VIOLATION [task-crdt-structure] Priority direction inverted: code says 1=highest, ADR says 1=lowest';
    const result = parseTaskLink(`[[T:${id}|${title}]]`);
    expect(result).not.toBeNull();
    expect(result!.taskId).toBe(id);
    expect(result!.title).toBe(title);
  });

  it('should preserve case of task ID', () => {
    const result = parseTaskLink(`[[T:${BASE64_ID}|My Task]]`);
    expect(result).not.toBeNull();
    expect(result!.taskId).toBe(BASE64_ID);
  });

  it('should return null for old format (no title)', () => {
    expect(parseTaskLink('[[T:myproj-abc]]')).toBeNull();
  });

  it('should return null for invalid input', () => {
    expect(parseTaskLink('[[proj-abc]]')).toBeNull();
    expect(parseTaskLink('not a link')).toBeNull();
    expect(parseTaskLink('')).toBeNull();
    expect(parseTaskLink(null as unknown as string)).toBeNull();
    expect(parseTaskLink(undefined as unknown as string)).toBeNull();
  });

  it('should return null for empty title', () => {
    expect(parseTaskLink(`[[T:${BASE32_ID}|]]`)).toBeNull();
  });
});

describe('isTaskLink', () => {
  it('should return true for valid task link syntax', () => {
    expect(isTaskLink(`[[T:${BASE32_ID}|My Task]]`)).toBe(true);
    expect(isTaskLink(`[[t:${BASE64_ID}|Another Task]]`)).toBe(true);
  });

  it('should return false for old format', () => {
    expect(isTaskLink('[[T:proj-abc]]')).toBe(false);
  });

  it('should return false for non-task links', () => {
    expect(isTaskLink('[[note-id|title]]')).toBe(false);
    expect(isTaskLink('plain text')).toBe(false);
    expect(isTaskLink('')).toBe(false);
  });

  it('should handle whitespace around the link', () => {
    expect(isTaskLink(`  [[T:${BASE32_ID}|My Task]]  `)).toBe(true);
  });

  it('should return true for title with [bracket] pair', () => {
    expect(isTaskLink(`[[T:${BASE32_ID}|Fix [css] bug]]`)).toBe(true);
  });

  it('should return true for the exact failing case from bug report', () => {
    const id = 'hkz61fg96nzckkc11tecrpb3cs';
    const title =
      'VIOLATION [task-crdt-structure] Priority direction inverted: code says 1=highest, ADR says 1=lowest';
    expect(isTaskLink(`[[T:${id}|${title}]]`)).toBe(true);
  });
});

describe('formatTaskLinkSyntax', () => {
  it('should format task link with ID and title', () => {
    const result = formatTaskLinkSyntax(BASE32_ID, 'Fix login bug');
    expect(result).toBe(`[[T:${BASE32_ID}|Fix login bug]]`);
  });

  it('should format with legacy Base64 ID', () => {
    const result = formatTaskLinkSyntax(BASE64_ID, 'My Task');
    expect(result).toBe(`[[T:${BASE64_ID}|My Task]]`);
  });

  it('should preserve title with pipe characters', () => {
    const result = formatTaskLinkSyntax(BASE32_ID, 'Fix A | B issue');
    expect(result).toBe(`[[T:${BASE32_ID}|Fix A | B issue]]`);
  });
});

describe('extractTaskLinks', () => {
  it('should extract task IDs from text', () => {
    const text = `See [[T:${BASE32_ID}|Fix bug]] for details`;
    const result = extractTaskLinks(text);
    expect(result).toEqual([BASE32_ID]);
  });

  it('should extract multiple unique task IDs', () => {
    const text = `See [[T:${BASE32_ID}|Task 1]] and [[T:${BASE64_ID}|Task 2]]`;
    const result = extractTaskLinks(text);
    expect(result).toHaveLength(2);
    expect(result).toContain(BASE32_ID);
    expect(result).toContain(BASE64_ID);
  });

  it('should deduplicate task IDs', () => {
    const text = `See [[T:${BASE32_ID}|Task]] and [[T:${BASE32_ID}|Same Task]]`;
    const result = extractTaskLinks(text);
    expect(result).toEqual([BASE32_ID]);
  });

  it('should not confuse note links with task links', () => {
    const text = `[[${BASE32_ID}|My Note]] and [[T:${BASE32_ID}|My Task]]`;
    const result = extractTaskLinks(text);
    expect(result).toEqual([BASE32_ID]);
  });

  it('should return empty array for text with no task links', () => {
    expect(extractTaskLinks('no links here')).toEqual([]);
    expect(extractTaskLinks('')).toEqual([]);
  });

  it('should handle null/undefined input', () => {
    expect(extractTaskLinks(null as unknown as string)).toEqual([]);
    expect(extractTaskLinks(undefined as unknown as string)).toEqual([]);
  });

  it('should extract task ID from link with [bracket] pair in title', () => {
    const id = 'hkz61fg96nzckkc11tecrpb3cs';
    const title =
      'VIOLATION [task-crdt-structure] Priority direction inverted: code says 1=highest, ADR says 1=lowest';
    const text = `See [[T:${id}|${title}]] for details`;
    const result = extractTaskLinks(text);
    expect(result).toEqual([id]);
  });
});

// Near-miss task link detection
const NEAR_MISS_27_CHAR_ID = 'rd811a679g0r4dtpa6b7rxdsnag'; // 27 chars — the original bug
const NEAR_MISS_21_CHAR_ID = 'abc123def456ghi789jkl'; // 21 chars — too short
const NEAR_MISS_30_CHAR_ID = 'abcdefghjkmnpqrstvwxyz01234567'; // 30 chars — too long

describe('TASK_LINK_NEAR_MISS_PATTERN', () => {
  it('should match a 27-char ID (the original bug)', () => {
    const text = `[[T:${NEAR_MISS_27_CHAR_ID}|Step 1: Write failing tests]]`;
    const matches = text.match(TASK_LINK_NEAR_MISS_PATTERN);
    expect(matches).not.toBeNull();
    expect(matches![0]).toBe(text);
  });

  it('should match a 21-char ID (too short for any valid format)', () => {
    const text = `[[T:${NEAR_MISS_21_CHAR_ID}|Some task]]`;
    const matches = text.match(TASK_LINK_NEAR_MISS_PATTERN);
    expect(matches).not.toBeNull();
  });

  it('should match a 30-char ID', () => {
    const text = `[[T:${NEAR_MISS_30_CHAR_ID}|Some task]]`;
    const matches = text.match(TASK_LINK_NEAR_MISS_PATTERN);
    expect(matches).not.toBeNull();
  });

  it('should NOT match a valid 26-char Base32 ID (that is a real link, not a near-miss)', () => {
    const text = `[[T:${BASE32_ID}|Fix login bug]]`;
    const matches = text.match(TASK_LINK_NEAR_MISS_PATTERN);
    expect(matches).toBeNull();
  });

  it('should NOT match a valid 22-char Base64 ID', () => {
    const text = `[[T:${BASE64_ID}|Update dashboard]]`;
    const matches = text.match(TASK_LINK_NEAR_MISS_PATTERN);
    expect(matches).toBeNull();
  });

  it('should NOT match text without [[T: prefix', () => {
    const text = `[[${NEAR_MISS_27_CHAR_ID}|Not a task link]]`;
    const matches = text.match(TASK_LINK_NEAR_MISS_PATTERN);
    expect(matches).toBeNull();
  });

  it('should capture the ID and title', () => {
    const text = `[[T:${NEAR_MISS_27_CHAR_ID}|My Task Title]]`;
    const regex = new RegExp(TASK_LINK_NEAR_MISS_PATTERN.source, TASK_LINK_NEAR_MISS_PATTERN.flags);
    const match = regex.exec(text);
    expect(match).not.toBeNull();
    expect(match![1]).toBe(NEAR_MISS_27_CHAR_ID);
    expect(match![2]).toBe('My Task Title');
  });
});

describe('isNearMissTaskLink', () => {
  it('should return true for a near-miss task link with wrong-length ID', () => {
    expect(isNearMissTaskLink(`[[T:${NEAR_MISS_27_CHAR_ID}|Some task]]`)).toBe(true);
  });

  it('should return false for a valid task link', () => {
    expect(isNearMissTaskLink(`[[T:${BASE32_ID}|Fix login bug]]`)).toBe(false);
  });

  it('should return false for a valid legacy Base64 task link', () => {
    expect(isNearMissTaskLink(`[[T:${BASE64_ID}|Update dashboard]]`)).toBe(false);
  });

  it('should return false for plain text', () => {
    expect(isNearMissTaskLink('not a link')).toBe(false);
  });

  it('should return false for empty string', () => {
    expect(isNearMissTaskLink('')).toBe(false);
  });
});

describe('findTaskLinksInSegments', () => {
  it('should find a link within a single segment with document positions', () => {
    const text = `see [[T:${BASE32_ID}|Fix login bug]]`;
    const result = findTaskLinksInSegments([{ text, pos: 10 }]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      from: 14,
      to: 10 + text.length,
      taskId: BASE32_ID,
      title: 'Fix login bug',
      titleSegments: [{ text: 'Fix login bug', code: false }],
    });
  });

  it('should find a link split across code-marked segments (inline code in title)', () => {
    const segments = [
      { text: `[[T:${BASE32_ID}|Review: `, pos: 1 },
      { text: 'meta tag --from', pos: 1 + `[[T:${BASE32_ID}|Review: `.length, code: true },
      { text: ' moves ownership]]', pos: 1 + `[[T:${BASE32_ID}|Review: `.length + 15 },
    ];
    const result = findTaskLinksInSegments(segments);
    expect(result).toHaveLength(1);
    expect(result[0]?.from).toBe(1);
    expect(result[0]?.to).toBe(
      1 + `[[T:${BASE32_ID}|Review: meta tag --from moves ownership]]`.length
    );
    expect(result[0]?.title).toBe('Review: meta tag --from moves ownership');
    expect(result[0]?.titleSegments).toEqual([
      { text: 'Review: ', code: false },
      { text: 'meta tag --from', code: true },
      { text: ' moves ownership', code: false },
    ]);
  });

  it('should find multiple links, including ones starting in different segments', () => {
    const a = `[[T:${BASE32_ID}|One]]`;
    const b = `[[T:${BASE64_ID}|Two]]`;
    const result = findTaskLinksInSegments([
      { text: `${a} and `, pos: 0 },
      { text: 'code', pos: a.length + 5, code: true },
      { text: ` ${b}`, pos: a.length + 9 },
    ]);
    expect(result.map((r) => r.taskId)).toEqual([BASE32_ID, BASE64_ID]);
  });

  it('should return nothing when no link is present or segments are empty', () => {
    expect(findTaskLinksInSegments([])).toEqual([]);
    expect(findTaskLinksInSegments([{ text: 'plain `code`', pos: 0 }])).toEqual([]);
  });
});

describe('splitInlineCode', () => {
  it('should split backtick-delimited spans into code segments', () => {
    expect(splitInlineCode('Review `meta tag --from` now')).toEqual([
      { text: 'Review ', code: false },
      { text: 'meta tag --from', code: true },
      { text: ' now', code: false },
    ]);
  });

  it('should leave unbalanced backticks and plain text alone', () => {
    expect(splitInlineCode('a ` b')).toEqual([{ text: 'a ` b', code: false }]);
    expect(splitInlineCode('plain')).toEqual([{ text: 'plain', code: false }]);
    expect(splitInlineCode('')).toEqual([]);
  });
});

describe('mergeSplitTaskLinkNodes', () => {
  const code = [{ type: 'code' }];
  const bold = [{ type: 'bold' }];

  it('should merge a link split by a code mark into one text node, keeping backticks', () => {
    const nodes = [
      { type: 'text', text: `see [[T:${BASE32_ID}|Review: `, marks: bold },
      { type: 'text', text: 'meta tag --from', marks: code },
      { type: 'text', text: ' moves]] done' },
    ];
    expect(mergeSplitTaskLinkNodes(nodes)).toEqual([
      { type: 'text', text: 'see ', marks: bold },
      { type: 'text', text: `[[T:${BASE32_ID}|Review: \`meta tag --from\` moves]]` },
      { type: 'text', text: ' done' },
    ]);
  });

  it('should leave nodes untouched when no link spans several nodes', () => {
    const nodes = [
      { type: 'text', text: `[[T:${BASE32_ID}|Plain]]` },
      { type: 'text', text: 'x', marks: code },
    ];
    expect(mergeSplitTaskLinkNodes(nodes)).toEqual(nodes);
  });

  it('should not merge across non-text nodes', () => {
    const nodes = [
      { type: 'text', text: `[[T:${BASE32_ID}|a` },
      { type: 'hardBreak' },
      { type: 'text', text: 'b]]' },
    ];
    expect(mergeSplitTaskLinkNodes(nodes)).toEqual(nodes);
  });
});
