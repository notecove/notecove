/**
 * Tests for CrossRef API service
 *
 * Tests that DOIs are resolved to reference records via the CrossRef API.
 * The fetch call is mocked so these tests don't hit the network.
 */

import { lookupDOI } from '../crossref-service';

// Sample CrossRef works API response for a journal article
const SAMPLE_CROSSREF_ARTICLE = {
  status: 'ok',
  message: {
    DOI: '10.1038/nature12373',
    type: 'journal-article',
    title: ['The genomic and transcriptomic landscape of a HeLa cell line'],
    author: [
      { given: 'Jonathan N.', family: 'Adey' },
      { given: 'Hilary S.', family: 'Burton' },
    ],
    published: { 'date-parts': [[2013, 8, 8]] },
    'container-title': ['Nature'],
    abstract: 'HeLa cells are the most widely used model in cell biology.',
    URL: 'https://doi.org/10.1038/nature12373',
  },
};

// Sample for a conference paper (proceedings)
const SAMPLE_CROSSREF_PROCEEDINGS = {
  status: 'ok',
  message: {
    DOI: '10.1145/1234567.1234568',
    type: 'proceedings-article',
    title: ['Attention Is All You Need'],
    author: [
      { given: 'Ashish', family: 'Vaswani' },
      { given: 'Noam', family: 'Shazeer' },
    ],
    published: { 'date-parts': [[2017]] },
    'container-title': ['Advances in Neural Information Processing Systems'],
    URL: 'https://doi.org/10.1145/1234567.1234568',
  },
};

// Sample for a book
const SAMPLE_CROSSREF_BOOK = {
  status: 'ok',
  message: {
    DOI: '10.7551/mitpress/9780262035613.001.0001',
    type: 'book',
    title: ['Deep Learning'],
    author: [
      { given: 'Ian', family: 'Goodfellow' },
      { given: 'Yoshua', family: 'Bengio' },
    ],
    published: { 'date-parts': [[2016]] },
    URL: 'https://doi.org/10.7551/mitpress/9780262035613.001.0001',
  },
};

function mockFetch(responseBody: unknown, status = 200): void {
  global.fetch = jest.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: jest.fn().mockResolvedValue(responseBody),
  } as unknown as Response);
}

describe('lookupDOI', () => {
  afterEach(() => {
    jest.resetAllMocks();
  });

  describe('successful lookups', () => {
    it('returns a CrossRefResult for a journal article', async () => {
      mockFetch(SAMPLE_CROSSREF_ARTICLE);
      const result = await lookupDOI('10.1038/nature12373');
      expect(result).not.toBeNull();
      expect(result!.type).toBe('article');
    });

    it('extracts the title', async () => {
      mockFetch(SAMPLE_CROSSREF_ARTICLE);
      const result = await lookupDOI('10.1038/nature12373');
      expect(result!.title).toBe('The genomic and transcriptomic landscape of a HeLa cell line');
    });

    it('extracts and formats authors as "First Last"', async () => {
      mockFetch(SAMPLE_CROSSREF_ARTICLE);
      const result = await lookupDOI('10.1038/nature12373');
      expect(result!.authors).toEqual(['Jonathan N. Adey', 'Hilary S. Burton']);
    });

    it('extracts the year from published date-parts', async () => {
      mockFetch(SAMPLE_CROSSREF_ARTICLE);
      const result = await lookupDOI('10.1038/nature12373');
      expect(result!.year).toBe(2013);
    });

    it('extracts the journal/container-title', async () => {
      mockFetch(SAMPLE_CROSSREF_ARTICLE);
      const result = await lookupDOI('10.1038/nature12373');
      expect(result!.journal).toBe('Nature');
    });

    it('extracts the abstract', async () => {
      mockFetch(SAMPLE_CROSSREF_ARTICLE);
      const result = await lookupDOI('10.1038/nature12373');
      expect(result!.abstract).toContain('HeLa cells');
    });

    it('extracts the DOI', async () => {
      mockFetch(SAMPLE_CROSSREF_ARTICLE);
      const result = await lookupDOI('10.1038/nature12373');
      expect(result!.doi).toBe('10.1038/nature12373');
    });

    it('extracts the URL', async () => {
      mockFetch(SAMPLE_CROSSREF_ARTICLE);
      const result = await lookupDOI('10.1038/nature12373');
      expect(result!.url).toBe('https://doi.org/10.1038/nature12373');
    });

    it('maps proceedings-article type to inproceedings', async () => {
      mockFetch(SAMPLE_CROSSREF_PROCEEDINGS);
      const result = await lookupDOI('10.1145/1234567.1234568');
      expect(result!.type).toBe('inproceedings');
    });

    it('maps book type to book', async () => {
      mockFetch(SAMPLE_CROSSREF_BOOK);
      const result = await lookupDOI('10.7551/mitpress/9780262035613.001.0001');
      expect(result!.type).toBe('book');
    });

    it('generates a citekey from first author and year', async () => {
      mockFetch(SAMPLE_CROSSREF_ARTICLE);
      const result = await lookupDOI('10.1038/nature12373');
      expect(result!.suggestedCitekey).toBe('adey2013');
    });

    it('generates a citekey with first word of title when no author', async () => {
      const noAuthor = {
        ...SAMPLE_CROSSREF_ARTICLE,
        message: { ...SAMPLE_CROSSREF_ARTICLE.message, author: [] },
      };
      mockFetch(noAuthor);
      const result = await lookupDOI('10.1038/nature12373');
      expect(result!.suggestedCitekey).toMatch(/^genomic2013/);
    });
  });

  describe('error handling', () => {
    it('returns null when the API returns 404', async () => {
      mockFetch({ status: 'failed' }, 404);
      const result = await lookupDOI('10.9999/doesnotexist');
      expect(result).toBeNull();
    });

    it('returns null when fetch throws (network error)', async () => {
      global.fetch = jest.fn().mockRejectedValue(new Error('Network error'));
      const result = await lookupDOI('10.1038/nature12373');
      expect(result).toBeNull();
    });

    it('strips DOI URL prefix before fetching', async () => {
      mockFetch(SAMPLE_CROSSREF_ARTICLE);
      await lookupDOI('https://doi.org/10.1038/nature12373');
      const fetchCall = (global.fetch as jest.Mock).mock.calls[0][0] as string;
      expect(fetchCall).toContain('10.1038/nature12373');
      expect(fetchCall).not.toContain('https://doi.org');
    });

    it('handles missing abstract gracefully', async () => {
      const noAbstract = {
        ...SAMPLE_CROSSREF_ARTICLE,
        message: {
          ...SAMPLE_CROSSREF_ARTICLE.message,
          abstract: undefined,
        },
      };
      mockFetch(noAbstract);
      const result = await lookupDOI('10.1038/nature12373');
      expect(result!.abstract).toBe('');
    });

    it('handles missing year gracefully', async () => {
      const noYear = {
        ...SAMPLE_CROSSREF_ARTICLE,
        message: {
          ...SAMPLE_CROSSREF_ARTICLE.message,
          published: undefined,
        },
      };
      mockFetch(noYear);
      const result = await lookupDOI('10.1038/nature12373');
      expect(result!.year).toBeNull();
    });
  });

  describe('fetch mechanics', () => {
    it('fetches from the CrossRef works API endpoint', async () => {
      mockFetch(SAMPLE_CROSSREF_ARTICLE);
      await lookupDOI('10.1038/nature12373');
      const fetchCall = (global.fetch as jest.Mock).mock.calls[0][0] as string;
      expect(fetchCall).toMatch(/^https:\/\/api\.crossref\.org\/works\//);
    });

    it('includes a User-Agent header', async () => {
      mockFetch(SAMPLE_CROSSREF_ARTICLE);
      await lookupDOI('10.1038/nature12373');
      const fetchOptions = (global.fetch as jest.Mock).mock.calls[0][1] as RequestInit;
      const headers = fetchOptions?.headers as Record<string, string>;
      expect(headers?.['User-Agent']).toBeDefined();
    });
  });
});
