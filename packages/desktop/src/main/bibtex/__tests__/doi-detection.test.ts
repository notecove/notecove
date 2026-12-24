/**
 * Tests for DOI pattern detection
 *
 * Tests that DOIs are correctly detected in plain text and that the
 * normalization function strips URL prefixes.
 */

import { detectDOIs, normalizeDOI, isDOI } from '../doi-detection';

describe('isDOI', () => {
  it('recognizes a bare DOI', () => {
    expect(isDOI('10.1038/nature12373')).toBe(true);
  });

  it('recognizes a DOI with doi.org prefix', () => {
    expect(isDOI('https://doi.org/10.1038/nature12373')).toBe(true);
  });

  it('recognizes a DOI with dx.doi.org prefix', () => {
    expect(isDOI('https://dx.doi.org/10.1038/nature12373')).toBe(true);
  });

  it('recognizes a DOI with http prefix', () => {
    expect(isDOI('http://doi.org/10.1038/nature12373')).toBe(true);
  });

  it('returns false for an HTTPS URL that is not a DOI', () => {
    expect(isDOI('https://example.com/paper')).toBe(false);
  });

  it('returns false for empty string', () => {
    expect(isDOI('')).toBe(false);
  });

  it('returns false for plain text', () => {
    expect(isDOI('hello world')).toBe(false);
  });

  it('returns false for something that looks like a DOI prefix but has no suffix', () => {
    expect(isDOI('10.1038/')).toBe(false);
  });
});

describe('normalizeDOI', () => {
  it('returns bare DOI unchanged', () => {
    expect(normalizeDOI('10.1038/nature12373')).toBe('10.1038/nature12373');
  });

  it('strips https://doi.org/ prefix', () => {
    expect(normalizeDOI('https://doi.org/10.1038/nature12373')).toBe('10.1038/nature12373');
  });

  it('strips http://doi.org/ prefix', () => {
    expect(normalizeDOI('http://doi.org/10.1038/nature12373')).toBe('10.1038/nature12373');
  });

  it('strips https://dx.doi.org/ prefix', () => {
    expect(normalizeDOI('https://dx.doi.org/10.1038/nature12373')).toBe('10.1038/nature12373');
  });

  it('strips doi: prefix', () => {
    expect(normalizeDOI('doi:10.1038/nature12373')).toBe('10.1038/nature12373');
  });

  it('trims whitespace', () => {
    expect(normalizeDOI('  10.1038/nature12373  ')).toBe('10.1038/nature12373');
  });
});

describe('detectDOIs', () => {
  it('finds a bare DOI in text', () => {
    const dois = detectDOIs('The paper 10.1038/nature12373 was published.');
    expect(dois).toContain('10.1038/nature12373');
  });

  it('finds a doi.org URL in text', () => {
    const dois = detectDOIs('See https://doi.org/10.1038/nature12373 for details.');
    expect(dois).toContain('10.1038/nature12373');
  });

  it('finds multiple DOIs in text', () => {
    const text = 'Paper A (10.1038/nature12373) and Paper B (10.1145/1234567.1234568).';
    const dois = detectDOIs(text);
    expect(dois).toContain('10.1038/nature12373');
    expect(dois).toContain('10.1145/1234567.1234568');
  });

  it('returns empty array when no DOIs found', () => {
    expect(detectDOIs('No DOIs here.')).toEqual([]);
  });

  it('deduplicates repeated DOIs', () => {
    const text = '10.1038/nature12373 and 10.1038/nature12373 again';
    const dois = detectDOIs(text);
    expect(dois.filter((d) => d === '10.1038/nature12373')).toHaveLength(1);
  });

  it('returns normalized (bare) DOIs', () => {
    const dois = detectDOIs('https://doi.org/10.1038/nature12373');
    expect(dois[0]).toBe('10.1038/nature12373');
  });
});
