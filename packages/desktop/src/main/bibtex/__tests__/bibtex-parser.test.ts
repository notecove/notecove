/**
 * Tests for BibTeX parser
 *
 * Tests conversion of BibTeX entries to NoteCove reference records.
 * Uses @retorquere/bibtex-parser under the hood.
 */

import { parseBibTeX, type ParsedReference } from '../bibtex-parser';

const SAMPLE_ARTICLE = `
@article{smith2024,
  title = {A Study of Machine Learning},
  author = {Smith, John and Doe, Jane},
  journal = {Nature},
  year = {2024},
  volume = {601},
  pages = {123--145},
  doi = {10.1038/s41586-024-test},
  abstract = {This paper presents findings on machine learning.},
  url = {https://example.com/paper}
}
`;

const SAMPLE_BOOK = `
@book{jones2023,
  title = {Introduction to Computer Science},
  author = {Jones, Alice},
  publisher = {MIT Press},
  year = {2023},
  isbn = {978-0-262-04582-6}
}
`;

const SAMPLE_INPROCEEDINGS = `
@inproceedings{brown2022,
  title = {Transformer Models for NLP},
  author = {Brown, Robert and Williams, Carol},
  booktitle = {Proceedings of ACL 2022},
  year = {2022},
  pages = {1--10}
}
`;

const MULTI_ENTRY = `
@article{ref1,
  title = {First Paper},
  author = {Author, One},
  year = {2020}
}

@book{ref2,
  title = {Second Book},
  author = {Author, Two},
  year = {2021}
}
`;

const SPECIAL_CHARS_BIB = `
@article{special2024,
  title = {Über die Quantenmechanik},
  author = {M{"u}ller, Hans},
  year = {2024}
}
`;

describe('parseBibTeX', () => {
  describe('basic parsing', () => {
    it('parses a simple article entry', () => {
      const results = parseBibTeX(SAMPLE_ARTICLE);
      expect(results).toHaveLength(1);
      const ref = results[0]!;
      expect(ref.citekey).toBe('smith2024');
      expect(ref.type).toBe('article');
    });

    it('parses multiple entries', () => {
      const results = parseBibTeX(MULTI_ENTRY);
      expect(results).toHaveLength(2);
      expect(results[0]?.citekey).toBe('ref1');
      expect(results[1]?.citekey).toBe('ref2');
    });

    it('returns empty array for empty input', () => {
      expect(parseBibTeX('')).toHaveLength(0);
      expect(parseBibTeX('  \n  ')).toHaveLength(0);
    });

    it('skips entries with parse errors gracefully', () => {
      const broken = `@article{good, title = {Good}, year = {2024}}\n@article{bad title = {Bad}}`;
      const results = parseBibTeX(broken);
      expect(results.length).toBeGreaterThanOrEqual(1);
      expect(results.find((r) => r.citekey === 'good')).toBeTruthy();
    });
  });

  describe('field mapping — article', () => {
    let ref: ParsedReference;

    beforeAll(() => {
      ref = parseBibTeX(SAMPLE_ARTICLE)[0]!;
    });

    it('maps title correctly', () => {
      expect(ref.title).toBe('A Study of Machine Learning');
    });

    it('maps authors to array', () => {
      expect(ref.authors).toEqual(['John Smith', 'Jane Doe']);
    });

    it('maps journal', () => {
      expect(ref.journal).toBe('Nature');
    });

    it('maps year as number', () => {
      expect(ref.year).toBe(2024);
    });

    it('maps doi', () => {
      expect(ref.doi).toBe('10.1038/s41586-024-test');
    });

    it('maps abstract', () => {
      expect(ref.abstract).toBe('This paper presents findings on machine learning.');
    });

    it('maps url', () => {
      expect(ref.url).toBe('https://example.com/paper');
    });
  });

  describe('field mapping — book', () => {
    let ref: ParsedReference;

    beforeAll(() => {
      ref = parseBibTeX(SAMPLE_BOOK)[0]!;
    });

    it('maps type as book', () => {
      expect(ref.type).toBe('book');
    });

    it('maps title', () => {
      expect(ref.title).toBe('Introduction to Computer Science');
    });

    it('maps single author', () => {
      expect(ref.authors).toEqual(['Alice Jones']);
    });

    it('has no journal (empty string)', () => {
      expect(ref.journal).toBe('');
    });
  });

  describe('field mapping — inproceedings', () => {
    let ref: ParsedReference;

    beforeAll(() => {
      ref = parseBibTeX(SAMPLE_INPROCEEDINGS)[0]!;
    });

    it('maps type as inproceedings', () => {
      expect(ref.type).toBe('inproceedings');
    });

    it('maps booktitle as journal for inproceedings', () => {
      expect(ref.journal).toBe('Proceedings of ACL 2022');
    });

    it('maps multiple authors', () => {
      expect(ref.authors).toEqual(['Robert Brown', 'Carol Williams']);
    });
  });

  describe('defaults for missing fields', () => {
    it('defaults missing title to empty string', () => {
      const bib = `@article{notitle, author = {Smith, J}, year = {2024}}`;
      const results = parseBibTeX(bib);
      expect(results[0]?.title).toBe('');
    });

    it('defaults missing year to undefined', () => {
      const bib = `@article{noyear, title = {A Paper}}`;
      const results = parseBibTeX(bib);
      expect(results[0]?.year).toBeUndefined();
    });

    it('defaults missing authors to empty array', () => {
      const bib = `@article{noauthor, title = {A Paper}, year = {2024}}`;
      const results = parseBibTeX(bib);
      expect(results[0]?.authors).toEqual([]);
    });

    it('defaults missing abstract to empty string', () => {
      const bib = `@article{noabstract, title = {A}, year = {2024}}`;
      const results = parseBibTeX(bib);
      expect(results[0]?.abstract).toBe('');
    });

    it('strips JATS/XML tags from abstract', () => {
      const bib = `@article{jats2024, title = {A}, abstract = {<jats:p>Some text here.</jats:p>}}`;
      const results = parseBibTeX(bib);
      expect(results[0]?.abstract).toBe('Some text here.');
    });

    it('defaults missing doi to empty string', () => {
      const bib = `@article{noDOI, title = {A}, year = {2024}}`;
      const results = parseBibTeX(bib);
      expect(results[0]?.doi).toBe('');
    });
  });

  describe('type normalization', () => {
    const typeMap: [string, string][] = [
      ['article', 'article'],
      ['book', 'book'],
      ['inproceedings', 'inproceedings'],
      ['conference', 'inproceedings'],
      ['incollection', 'book'],
      ['phdthesis', 'phdthesis'],
      ['mastersthesis', 'phdthesis'],
      ['techreport', 'techreport'],
      ['misc', 'misc'],
      ['unpublished', 'misc'],
      ['online', 'misc'],
    ];

    it.each(typeMap)('@%s normalizes to type "%s"', (bibType, expectedType) => {
      const bib = `@${bibType}{key123, title = {Test}}`;
      const results = parseBibTeX(bib);
      if (results.length > 0) {
        expect(results[0]!.type).toBe(expectedType);
      }
    });
  });

  describe('author name formatting', () => {
    it('formats "Last, First" as "First Last"', () => {
      const bib = `@article{a, author = {Smith, John}}`;
      const ref = parseBibTeX(bib)[0]!;
      expect(ref.authors).toEqual(['John Smith']);
    });

    it('formats "First Last" directly', () => {
      const bib = `@article{a, author = {John Smith}}`;
      const ref = parseBibTeX(bib)[0]!;
      expect(ref.authors).toEqual(['John Smith']);
    });

    it('handles author with prefix like "von Neumann, John"', () => {
      const bib = `@article{a, author = {von Neumann, John}}`;
      const ref = parseBibTeX(bib)[0]!;
      expect(ref.authors[0]).toContain('Neumann');
    });

    it('handles organizations ({...} name)', () => {
      const bib = `@article{a, author = {{World Health Organization}}}`;
      const ref = parseBibTeX(bib)[0]!;
      expect(ref.authors[0]).toBe('World Health Organization');
    });
  });

  describe('special characters', () => {
    it('parses entry with special characters in title', () => {
      const results = parseBibTeX(SPECIAL_CHARS_BIB);
      expect(results.length).toBeGreaterThanOrEqual(1);
      expect(results[0]?.citekey).toBe('special2024');
    });
  });
});
