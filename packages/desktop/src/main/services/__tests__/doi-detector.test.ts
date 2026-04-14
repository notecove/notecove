/**
 * Tests for DOI detection in extracted PDF text
 */

import { extractDois, normalizeDoi } from '../doi-detector';

describe('DOI detector', () => {
  describe('extractDois', () => {
    it('extracts a simple DOI', () => {
      const text = 'See Smith et al. 2022 doi:10.1234/some-paper for details.';
      expect(extractDois(text)).toEqual(['10.1234/some-paper']);
    });

    it('extracts DOI with https://doi.org/ prefix', () => {
      const text = 'Available at https://doi.org/10.1038/nature12345';
      expect(extractDois(text)).toContain('10.1038/nature12345');
    });

    it('extracts DOI with http://dx.doi.org/ prefix', () => {
      const text = 'Reference: http://dx.doi.org/10.1016/j.cell.2020.01.001';
      expect(extractDois(text)).toContain('10.1016/j.cell.2020.01.001');
    });

    it('extracts bare DOI pattern without prefix', () => {
      const text = 'The paper 10.1093/bioinformatics/btv001 describes the algorithm.';
      expect(extractDois(text)).toContain('10.1093/bioinformatics/btv001');
    });

    it('extracts multiple DOIs from text', () => {
      const text = `
        First paper: 10.1234/paper-one
        Second paper: doi:10.5678/paper-two
        Third: https://doi.org/10.9999/paper-three
      `;
      const dois = extractDois(text);
      expect(dois).toContain('10.1234/paper-one');
      expect(dois).toContain('10.5678/paper-two');
      expect(dois).toContain('10.9999/paper-three');
    });

    it('deduplicates DOIs', () => {
      const text = '10.1234/test and doi:10.1234/test appear twice.';
      const dois = extractDois(text);
      expect(dois.filter((d) => d === '10.1234/test')).toHaveLength(1);
    });

    it('returns empty array when no DOI found', () => {
      expect(extractDois('No DOI in this text at all.')).toEqual([]);
    });

    it('returns empty array for empty string', () => {
      expect(extractDois('')).toEqual([]);
    });

    it('handles DOI with complex suffixes (hyphens, dots, underscores)', () => {
      const text = '10.1007/s00285-021-01678-x is a biology paper.';
      expect(extractDois(text)).toContain('10.1007/s00285-021-01678-x');
    });

    it('does not capture trailing punctuation (period, comma)', () => {
      const text = 'Cite: 10.1234/paper.';
      const dois = extractDois(text);
      // DOI should not include trailing period
      expect(dois.some((d) => d.endsWith('.'))).toBe(false);
    });
  });

  describe('normalizeDoi', () => {
    it('lowercases the DOI', () => {
      expect(normalizeDoi('10.1234/PAPER-ABC')).toBe('10.1234/paper-abc');
    });

    it('strips https://doi.org/ prefix', () => {
      expect(normalizeDoi('https://doi.org/10.1234/paper')).toBe('10.1234/paper');
    });

    it('strips http://doi.org/ prefix', () => {
      expect(normalizeDoi('http://doi.org/10.1234/paper')).toBe('10.1234/paper');
    });

    it('strips doi: prefix', () => {
      expect(normalizeDoi('doi:10.1234/paper')).toBe('10.1234/paper');
    });

    it('strips DOI: prefix (case-insensitive)', () => {
      expect(normalizeDoi('DOI:10.1234/Paper')).toBe('10.1234/paper');
    });

    it('handles already-normalized DOI', () => {
      expect(normalizeDoi('10.1234/paper')).toBe('10.1234/paper');
    });
  });
});
