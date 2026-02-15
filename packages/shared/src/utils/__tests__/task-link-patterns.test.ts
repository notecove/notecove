/**
 * Tests for Task Link Pattern Utilities
 *
 * Task links use the syntax [[T:PROJECT-abc]] where:
 * - T: is a prefix to distinguish from note links
 * - PROJECT is the project slug prefix (1-10 lowercase alphanumeric/underscore)
 * - abc is the partial task ID (base32 or base64url characters)
 */

import {
  TASK_LINK_PATTERN,
  parseTaskLink,
  isTaskLink,
  formatTaskLinkSyntax,
} from '../task-link-patterns.js';

describe('TASK_LINK_PATTERN', () => {
  it('should match basic task link syntax', () => {
    const text = 'Check out [[T:myproj-abc]]';
    const matches = text.match(TASK_LINK_PATTERN);
    expect(matches).not.toBeNull();
    expect(matches![0]).toBe('[[T:myproj-abc]]');
  });

  it('should match task link with longer partial ID', () => {
    const text = '[[T:proj-abcdefgh]]';
    const matches = text.match(TASK_LINK_PATTERN);
    expect(matches).not.toBeNull();
    expect(matches![0]).toBe('[[T:proj-abcdefgh]]');
  });

  it('should match task link with full ID (colon separator)', () => {
    const text = '[[T:myproj-abc:defghijklmnopqrstuvwxy]]';
    const matches = text.match(TASK_LINK_PATTERN);
    expect(matches).not.toBeNull();
    expect(matches![0]).toBe('[[T:myproj-abc:defghijklmnopqrstuvwxy]]');
  });

  it('should match multiple task links in text', () => {
    const text = 'See [[T:proj-abc]] and [[T:other-xyz]]';
    const regex = new RegExp(TASK_LINK_PATTERN.source, TASK_LINK_PATTERN.flags);
    const matches = [...text.matchAll(regex)];
    expect(matches).toHaveLength(2);
    expect(matches[0][0]).toBe('[[T:proj-abc]]');
    expect(matches[1][0]).toBe('[[T:other-xyz]]');
  });

  it('should match task link with underscore in project prefix', () => {
    const text = '[[T:my_proj-abc]]';
    const matches = text.match(TASK_LINK_PATTERN);
    expect(matches).not.toBeNull();
    expect(matches![0]).toBe('[[T:my_proj-abc]]');
  });

  it('should match task link with numbers in project prefix', () => {
    const text = '[[T:proj2-abc]]';
    const matches = text.match(TASK_LINK_PATTERN);
    expect(matches).not.toBeNull();
    expect(matches![0]).toBe('[[T:proj2-abc]]');
  });

  it('should be case-insensitive for T: prefix', () => {
    const text1 = '[[T:proj-abc]]';
    const text2 = '[[t:proj-abc]]';
    expect(text1.match(TASK_LINK_PATTERN)).not.toBeNull();
    expect(text2.match(TASK_LINK_PATTERN)).not.toBeNull();
  });

  it('should NOT match inter-note links (no T: prefix)', () => {
    const text = '[[550e8400-e29b-41d4-a716-446655440000]]';
    const matches = text.match(TASK_LINK_PATTERN);
    expect(matches).toBeNull();
  });

  it('should NOT match malformed task links', () => {
    // Missing T: prefix
    expect('[[proj-abc]]'.match(TASK_LINK_PATTERN)).toBeNull();
    // Missing project prefix
    expect('[[T:abc]]'.match(TASK_LINK_PATTERN)).toBeNull();
    // Missing closing brackets
    expect('[[T:proj-abc'.match(TASK_LINK_PATTERN)).toBeNull();
    // Extra characters
    expect('[[T:proj-abc]]extra'.match(TASK_LINK_PATTERN)).not.toBeNull(); // This should still match the valid part
  });

  it('should NOT match if project prefix is too long (>10 chars)', () => {
    const text = '[[T:verylongprefix-abc]]'; // 14 chars before dash
    const matches = text.match(TASK_LINK_PATTERN);
    expect(matches).toBeNull();
  });
});

describe('parseTaskLink', () => {
  it('should parse basic task link', () => {
    const result = parseTaskLink('[[T:myproj-abc]]');
    expect(result).not.toBeNull();
    expect(result!.projectSlugPrefix).toBe('myproj');
    expect(result!.partialId).toBe('abc');
    expect(result!.isComplete).toBe(false);
  });

  it('should parse task link with full ID', () => {
    const result = parseTaskLink('[[T:proj-abc:defghijklmnopqrstuvwxy]]');
    expect(result).not.toBeNull();
    expect(result!.projectSlugPrefix).toBe('proj');
    expect(result!.partialId).toBe('abcdefghijklmnopqrstuvwxy');
  });

  it('should normalize project prefix to lowercase', () => {
    const result = parseTaskLink('[[T:MyProj-abc]]');
    expect(result).not.toBeNull();
    expect(result!.projectSlugPrefix).toBe('myproj');
  });

  it('should handle case-insensitive T: prefix', () => {
    const result1 = parseTaskLink('[[T:proj-abc]]');
    const result2 = parseTaskLink('[[t:proj-abc]]');
    expect(result1).not.toBeNull();
    expect(result2).not.toBeNull();
    expect(result1!.projectSlugPrefix).toBe('proj');
    expect(result2!.projectSlugPrefix).toBe('proj');
  });

  it('should return null for invalid task link', () => {
    expect(parseTaskLink('[[proj-abc]]')).toBeNull(); // Missing T:
    expect(parseTaskLink('not a link')).toBeNull();
    expect(parseTaskLink('')).toBeNull();
    expect(parseTaskLink('[[T:]]')).toBeNull(); // Empty slug
  });

  it('should return null for null/undefined input', () => {
    expect(parseTaskLink(null as unknown as string)).toBeNull();
    expect(parseTaskLink(undefined as unknown as string)).toBeNull();
  });

  it('should preserve case of partial ID (base64url is case-sensitive)', () => {
    const result = parseTaskLink('[[T:proj-AbCdEf]]');
    expect(result).not.toBeNull();
    expect(result!.partialId).toBe('AbCdEf');
  });
});

describe('isTaskLink', () => {
  it('should return true for valid task link syntax', () => {
    expect(isTaskLink('[[T:proj-abc]]')).toBe(true);
    expect(isTaskLink('[[t:proj-abc]]')).toBe(true);
    expect(isTaskLink('[[T:my_proj-abc:def]]')).toBe(true);
  });

  it('should return false for non-task links', () => {
    expect(isTaskLink('[[note-id]]')).toBe(false);
    expect(isTaskLink('[[550e8400-e29b-41d4-a716-446655440000]]')).toBe(false);
    expect(isTaskLink('plain text')).toBe(false);
    expect(isTaskLink('')).toBe(false);
  });
});

describe('formatTaskLinkSyntax', () => {
  it('should format task link syntax from components', () => {
    const result = formatTaskLinkSyntax('myproj', 'abc');
    expect(result).toBe('[[T:myproj-abc]]');
  });

  it('should format with full ID including colon', () => {
    const result = formatTaskLinkSyntax('proj', 'abc:defghijklmnop');
    expect(result).toBe('[[T:proj-abc:defghijklmnop]]');
  });

  it('should lowercase the project prefix', () => {
    const result = formatTaskLinkSyntax('MyProj', 'abc');
    expect(result).toBe('[[T:myproj-abc]]');
  });
});
