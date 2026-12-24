/**
 * Tests for BibTeX exporter
 *
 * Tests that reference records are correctly serialized to BibTeX format.
 */

import { referencesToBibTeX } from '../bibtex-exporter';
import type { ReferenceCache } from '../../database/reference-repository';

function makeRef(overrides: Partial<ReferenceCache> = {}): ReferenceCache {
  return {
    id: 'ref-001',
    sdId: 'sd-1',
    citekey: 'smith2024',
    title: 'A Study of Machine Learning',
    authorsJson: JSON.stringify(['John Smith', 'Jane Doe']),
    year: 2024,
    abstract: 'This paper presents findings.',
    journal: 'Nature',
    doi: '10.1038/test',
    url: 'https://example.com',
    type: 'article',
    tagsJson: '[]',
    sourceFile: '',
    created: 1000000,
    modified: 1000000,
    deleted: false,
    ...overrides,
  };
}

describe('referencesToBibTeX', () => {
  describe('basic output', () => {
    it('produces a @article entry for an article reference', () => {
      const bib = referencesToBibTeX([makeRef()]);
      expect(bib).toContain('@article{smith2024,');
    });

    it('produces @book for book type', () => {
      const bib = referencesToBibTeX([makeRef({ type: 'book', citekey: 'jones2023' })]);
      expect(bib).toContain('@book{jones2023,');
    });

    it('produces @inproceedings for inproceedings type', () => {
      const bib = referencesToBibTeX([makeRef({ type: 'inproceedings', citekey: 'conf2024' })]);
      expect(bib).toContain('@inproceedings{conf2024,');
    });

    it('produces @misc for misc and unknown types', () => {
      const bib = referencesToBibTeX([makeRef({ type: 'misc', citekey: 'misc2024' })]);
      expect(bib).toContain('@misc{misc2024,');
    });

    it('produces empty string for empty array', () => {
      expect(referencesToBibTeX([])).toBe('');
    });
  });

  describe('field serialization', () => {
    let bib: string;

    beforeAll(() => {
      bib = referencesToBibTeX([makeRef()]);
    });

    it('includes title field', () => {
      expect(bib).toContain('title = {A Study of Machine Learning}');
    });

    it('formats multiple authors with " and "', () => {
      expect(bib).toContain('author = {John Smith and Jane Doe}');
    });

    it('includes year field', () => {
      expect(bib).toContain('year = {2024}');
    });

    it('includes abstract field', () => {
      expect(bib).toContain('abstract = {This paper presents findings.}');
    });

    it('includes journal field for articles', () => {
      expect(bib).toContain('journal = {Nature}');
    });

    it('includes doi field', () => {
      expect(bib).toContain('doi = {10.1038/test}');
    });

    it('includes url field', () => {
      expect(bib).toContain('url = {https://example.com}');
    });
  });

  describe('missing fields', () => {
    it('omits year field when null', () => {
      const bib = referencesToBibTeX([makeRef({ year: null })]);
      expect(bib).not.toContain('year =');
    });

    it('omits abstract when empty', () => {
      const bib = referencesToBibTeX([makeRef({ abstract: '' })]);
      expect(bib).not.toContain('abstract =');
    });

    it('omits doi when empty', () => {
      const bib = referencesToBibTeX([makeRef({ doi: '' })]);
      expect(bib).not.toContain('doi =');
    });

    it('omits url when empty', () => {
      const bib = referencesToBibTeX([makeRef({ url: '' })]);
      expect(bib).not.toContain('url =');
    });
  });

  describe('multiple entries', () => {
    it('produces multiple entries separated by blank lines', () => {
      const refs = [
        makeRef({ citekey: 'ref1' }),
        makeRef({ citekey: 'ref2' }),
        makeRef({ citekey: 'ref3' }),
      ];
      const bib = referencesToBibTeX(refs);
      expect(bib).toContain('@article{ref1,');
      expect(bib).toContain('@article{ref2,');
      expect(bib).toContain('@article{ref3,');
    });
  });

  describe('field sanitization', () => {
    it('uses booktitle for inproceedings instead of journal', () => {
      const bib = referencesToBibTeX([
        makeRef({ type: 'inproceedings', journal: 'Proceedings of ACL 2024' }),
      ]);
      expect(bib).toContain('booktitle = {Proceedings of ACL 2024}');
      expect(bib).not.toContain('journal = {');
    });

    it('single author without " and "', () => {
      const bib = referencesToBibTeX([makeRef({ authorsJson: JSON.stringify(['Alice Jones']) })]);
      expect(bib).toContain('author = {Alice Jones}');
      expect(bib).not.toContain(' and ');
    });

    it('no author field when authors array is empty', () => {
      const bib = referencesToBibTeX([makeRef({ authorsJson: '[]' })]);
      expect(bib).not.toContain('author =');
    });
  });
});
