/**
 * Tests for ios-bridge utility-operations.ts
 *
 * Regression guard: generateNoteId() must return Crockford Base32 IDs (26-char lowercase).
 * Bug: was calling generateCompactId() which produces 22-char mixed-case base64url IDs.
 */

import { generateNoteId } from '../utility-operations.js';

describe('generateNoteId', () => {
  it('returns a 26-character ID', () => {
    const id = generateNoteId();
    expect(id).toHaveLength(26);
  });

  it('returns only Crockford Base32 characters (0-9, a-z excluding i, l, o, u)', () => {
    const id = generateNoteId();
    expect(id).toMatch(/^[0-9a-hj-km-np-tv-z]+$/);
  });

  it('returns no uppercase characters', () => {
    const id = generateNoteId();
    expect(id).toBe(id.toLowerCase());
  });

  it('returns unique IDs on successive calls', () => {
    const ids = new Set(Array.from({ length: 20 }, () => generateNoteId()));
    expect(ids.size).toBe(20);
  });
});
