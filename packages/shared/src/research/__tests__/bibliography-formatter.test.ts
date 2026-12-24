import { formatReference, formatBibliography, type CitationStyle } from '../bibliography-formatter';
import type { ReferenceRecord } from '../../crdt/reference-doc';

function makeRef(overrides: Partial<ReferenceRecord> = {}): ReferenceRecord {
  return {
    id: 'ref-001',
    sdId: 'sd-1',
    citekey: 'smith2024',
    title: 'A New Study',
    authors: ['John Smith'],
    year: 2024,
    abstract: 'Some abstract.',
    journal: 'Nature',
    doi: '10.1038/test',
    url: 'https://example.com',
    type: 'article',
    tags: [],
    sourceFile: '',
    created: 1000000,
    modified: 1000000,
    deleted: false,
    ...overrides,
  };
}

describe('formatReference', () => {
  it('formats a complete article entry', () => {
    const ref = makeRef();
    const result = formatReference(ref);
    expect(result).toBe(
      '**@smith2024** — Smith, J. (2024). *A New Study*. *Nature*. <https://doi.org/10.1038/test>'
    );
  });

  it('uses url when doi is absent', () => {
    const ref = makeRef({ doi: '', url: 'https://example.com/paper' });
    const result = formatReference(ref);
    expect(result).toContain('<https://example.com/paper>');
    expect(result).not.toContain('doi.org');
  });

  it('omits link section when neither doi nor url', () => {
    const ref = makeRef({ doi: '', url: '' });
    const result = formatReference(ref);
    expect(result).not.toContain('<');
  });

  it('formats two authors with &', () => {
    const ref = makeRef({ authors: ['John Smith', 'Jane Doe'] });
    const result = formatReference(ref);
    expect(result).toContain('Smith, J., & Doe, J.');
  });

  it('formats three authors with commas and &', () => {
    const ref = makeRef({ authors: ['John Smith', 'Jane Doe', 'Alice Brown'] });
    const result = formatReference(ref);
    expect(result).toContain('Smith, J., Doe, J., & Brown, A.');
  });

  it('handles no authors', () => {
    const ref = makeRef({ authors: [] });
    const result = formatReference(ref);
    expect(result).toContain('**@smith2024**');
    expect(result).toContain('*A New Study*');
  });

  it('handles null year', () => {
    const ref = makeRef({ year: null });
    const result = formatReference(ref);
    expect(result).not.toMatch(/\(\d+\)/);
  });

  it('handles missing journal', () => {
    const ref = makeRef({ journal: '' });
    const result = formatReference(ref);
    // title is still present, no journal italic block
    expect(result).toContain('*A New Study*');
    // result should not have consecutive italics from a blank journal
    expect(result).not.toMatch(/\*\*\s*\*\*/);
  });

  it('includes citekey in output', () => {
    const ref = makeRef({ citekey: 'russo2026' });
    expect(formatReference(ref)).toContain('**@russo2026**');
  });

  it('accepts style parameter without error', () => {
    const ref = makeRef();
    expect(() => formatReference(ref, 'apa' as CitationStyle)).not.toThrow();
  });
});

describe('formatReference — MLA style', () => {
  it('formats a single author inverted', () => {
    const ref = makeRef();
    const result = formatReference(ref, 'mla');
    expect(result).toContain('Smith, John');
    expect(result).toContain('"A New Study"');
    expect(result).toContain('*Nature*');
    expect(result).toContain('(2024)');
    expect(result).toContain('doi:10.1038/test');
  });

  it('formats two authors with "and"', () => {
    const ref = makeRef({ authors: ['John Smith', 'Jane Doe'] });
    const result = formatReference(ref, 'mla');
    expect(result).toContain('Smith, John, and Jane Doe');
  });

  it('formats three authors', () => {
    const ref = makeRef({ authors: ['John Smith', 'Jane Doe', 'Alice Brown'] });
    const result = formatReference(ref, 'mla');
    expect(result).toContain('Smith, John, Jane Doe, and Alice Brown');
  });

  it('uses title in quotes (not italic)', () => {
    const ref = makeRef();
    const result = formatReference(ref, 'mla');
    expect(result).toContain('"A New Study"');
    // Should not italicize title
    expect(result).not.toContain('*A New Study*');
  });

  it('uses url when doi absent', () => {
    const ref = makeRef({ doi: '', url: 'https://example.com/paper' });
    const result = formatReference(ref, 'mla');
    expect(result).toContain('https://example.com/paper');
  });
});

describe('formatReference — Chicago style', () => {
  it('formats a single author inverted with journal and year', () => {
    const ref = makeRef();
    const result = formatReference(ref, 'chicago');
    expect(result).toContain('Smith, John');
    expect(result).toContain('"A New Study"');
    expect(result).toContain('*Nature*, 2024');
    expect(result).toContain('https://doi.org/10.1038/test');
  });

  it('formats two authors with "and"', () => {
    const ref = makeRef({ authors: ['John Smith', 'Jane Doe'] });
    const result = formatReference(ref, 'chicago');
    expect(result).toContain('Smith, John, and Jane Doe');
  });

  it('handles missing journal with year standalone', () => {
    const ref = makeRef({ journal: '' });
    const result = formatReference(ref, 'chicago');
    expect(result).toContain('2024');
    expect(result).not.toContain('*Nature*');
  });
});

describe('formatReference — numeric style', () => {
  it('formats with numeric index prefix', () => {
    const ref = makeRef();
    const result = formatReference(ref, 'numeric', 1);
    expect(result).toMatch(/^1\./);
    expect(result).toContain('Smith, J.');
    expect(result).toContain('(2024)');
    expect(result).toContain('*A New Study*');
    expect(result).toContain('*Nature*');
    expect(result).toContain('doi:10.1038/test');
  });

  it('does not include citekey prefix in numeric style', () => {
    const ref = makeRef();
    const result = formatReference(ref, 'numeric', 1);
    expect(result).not.toContain('**@smith2024**');
  });

  it('uses index provided', () => {
    const ref = makeRef();
    const result = formatReference(ref, 'numeric', 5);
    expect(result).toMatch(/^5\./);
  });
});

describe('formatBibliography', () => {
  it('returns empty string for empty array', () => {
    expect(formatBibliography([])).toBe('');
  });

  it('includes ## References heading', () => {
    const result = formatBibliography([makeRef()]);
    expect(result).toContain('## References');
  });

  it('includes one entry per reference', () => {
    const refs = [
      makeRef({ citekey: 'smith2024' }),
      makeRef({ citekey: 'jones2023', id: 'ref-002' }),
    ];
    const result = formatBibliography(refs);
    expect(result).toContain('**@smith2024**');
    expect(result).toContain('**@jones2023**');
  });

  it('preserves order of input references', () => {
    const refs = [
      makeRef({ citekey: 'b2024', id: 'ref-b' }),
      makeRef({ citekey: 'a2024', id: 'ref-a' }),
    ];
    const result = formatBibliography(refs);
    expect(result.indexOf('**@b2024**')).toBeLessThan(result.indexOf('**@a2024**'));
  });

  it('formats MLA bibliography', () => {
    const result = formatBibliography([makeRef()], 'mla');
    expect(result).toContain('## References');
    expect(result).toContain('"A New Study"');
  });

  it('formats Chicago bibliography', () => {
    const result = formatBibliography([makeRef()], 'chicago');
    expect(result).toContain('## References');
    expect(result).toContain('*Nature*, 2024');
  });

  it('formats numeric bibliography with numbered entries', () => {
    const refs = [
      makeRef({ citekey: 'alpha', id: 'ref-a' }),
      makeRef({ citekey: 'beta', id: 'ref-b' }),
    ];
    const result = formatBibliography(refs, 'numeric');
    expect(result).toContain('## References');
    expect(result).toContain('1.');
    expect(result).toContain('2.');
    // Numeric style should not include bold citekey
    expect(result).not.toContain('**@alpha**');
  });
});
