/**
 * Tests for BibTeX importer
 *
 * Tests that parseBibTeX output is correctly mapped to ReferenceDoc operations
 * (create, update, skip-unchanged) via the importBibEntries function.
 */

import { importBibEntries, type ImportResult } from '../bibtex-importer';
import type { ReferenceDoc, ReferenceType } from '@notecove/shared';

// Minimal mock for ReferenceDoc
function makeRefDoc(
  overrides: {
    isInitialized?: boolean;
    id?: string;
    citekey?: string;
    title?: string;
    authors?: string[];
    year?: number | null;
    abstract?: string;
    journal?: string;
    doi?: string;
    url?: string;
    type?: ReferenceType;
  } = {}
): jest.Mocked<ReferenceDoc> {
  const record =
    overrides.isInitialized !== false
      ? {
          id: overrides.id ?? 'ref-001',
          sdId: 'sd-1',
          citekey: overrides.citekey ?? '',
          title: overrides.title ?? '',
          authors: overrides.authors ?? [],
          year: overrides.year ?? null,
          abstract: overrides.abstract ?? '',
          journal: overrides.journal ?? '',
          doi: overrides.doi ?? '',
          url: overrides.url ?? '',
          type: overrides.type ?? ('misc' as ReferenceType),
          tags: [],
          sourceFile: '',
          created: 1000000,
          modified: 1000000,
          deleted: false,
        }
      : null;

  return {
    isInitialized: jest.fn().mockReturnValue(overrides.isInitialized ?? true),
    getRecord: jest.fn().mockReturnValue(record),
    update: jest.fn(),
    initialize: jest.fn(),
    markDeleted: jest.fn(),
    encodeStateAsUpdate: jest.fn().mockReturnValue(new Uint8Array([1, 2, 3])),
    applyUpdate: jest.fn(),
    destroy: jest.fn(),
    doc: {},
  } as unknown as jest.Mocked<ReferenceDoc>;
}

// MockCRDTManager
function makeCRDTManager(existingByKey: Record<string, jest.Mocked<ReferenceDoc>>) {
  const loaded: Record<string, jest.Mocked<ReferenceDoc>> = {};
  return {
    loadReferenceDoc: jest.fn().mockImplementation(async (_sdId: string, refId: string) => {
      if (existingByKey[refId]) {
        loaded[refId] = existingByKey[refId];
        return existingByKey[refId];
      }
      const newDoc = makeRefDoc({ isInitialized: false });
      loaded[refId] = newDoc;
      return newDoc;
    }),
    loaded,
  };
}

function makeReferenceRepo(existingByCitekey: Record<string, { id: string }> = {}) {
  return {
    getReferenceByCitekey: jest.fn().mockImplementation(async (_sdId: string, citekey: string) => {
      return existingByCitekey[citekey] ?? null;
    }),
  };
}

const SAMPLE_BIB = `
@article{smith2024,
  title = {A New Study},
  author = {Smith, John},
  year = {2024},
  journal = {Nature},
  doi = {10.1038/test}
}

@book{jones2023,
  title = {Introduction to CS},
  author = {Jones, Alice},
  year = {2023}
}
`;

describe('importBibEntries', () => {
  describe('new references', () => {
    it('creates a new reference when citekey does not exist', async () => {
      const crdtManager = makeCRDTManager({});
      const repo = makeReferenceRepo({});

      const result = await importBibEntries(
        'sd-1',
        SAMPLE_BIB,
        crdtManager as never,
        repo as never
      );

      expect(result.created).toBe(2);
      expect(result.updated).toBe(0);
      expect(result.unchanged).toBe(0);
    });

    it('calls initialize on new docs', async () => {
      const crdtManager = makeCRDTManager({});
      const repo = makeReferenceRepo({});

      await importBibEntries('sd-1', SAMPLE_BIB, crdtManager as never, repo as never);

      const loadedDocs = Object.values(crdtManager.loaded);
      expect(loadedDocs.length).toBe(2);

      for (const doc of loadedDocs) {
        expect(doc.initialize).toHaveBeenCalled();
      }
    });

    it('initializes with correct fields for an article', async () => {
      const crdtManager = makeCRDTManager({});
      const repo = makeReferenceRepo({});

      await importBibEntries(
        'sd-1',
        `@article{smith2024, title = {A New Study}, author = {Smith, John}, year = {2024}, journal = {Nature}}`,
        crdtManager as never,
        repo as never
      );

      const doc = Object.values(crdtManager.loaded)[0]!;
      expect(doc.initialize).toHaveBeenCalledWith(
        expect.objectContaining({
          citekey: 'smith2024',
          title: 'A New Study',
          type: 'article',
          year: 2024,
          journal: 'Nature',
          sdId: 'sd-1',
        })
      );
    });
  });

  describe('existing references', () => {
    it('updates an existing reference when content changed', async () => {
      const existingDoc = makeRefDoc({
        isInitialized: true,
        citekey: 'smith2024',
        title: 'Old Title',
        journal: 'Nature',
        doi: '10.1038/test',
        year: 2024,
      });

      const crdtManager = makeCRDTManager({ 'existing-id': existingDoc });
      const repo = makeReferenceRepo({ smith2024: { id: 'existing-id' } });

      const result = await importBibEntries(
        'sd-1',
        `@article{smith2024, title = {New Title}, author = {Smith, John}, year = {2024}}`,
        crdtManager as never,
        repo as never
      );

      expect(result.updated).toBe(1);
      expect(result.created).toBe(0);
      expect(existingDoc.update).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'New Title' })
      );
    });

    it('skips an existing reference when content is unchanged', async () => {
      const existingDoc = makeRefDoc({
        isInitialized: true,
        citekey: 'smith2024',
        title: 'Same Title',
        journal: '',
        doi: '',
        year: 2024,
        authors: ['John Smith'],
        abstract: '',
        url: '',
        type: 'article',
      });

      const crdtManager = makeCRDTManager({ 'existing-id': existingDoc });
      const repo = makeReferenceRepo({ smith2024: { id: 'existing-id' } });

      const result = await importBibEntries(
        'sd-1',
        `@article{smith2024, title = {Same Title}, author = {Smith, John}, year = {2024}}`,
        crdtManager as never,
        repo as never
      );

      expect(result.unchanged).toBe(1);
      expect(result.updated).toBe(0);
      expect(existingDoc.update).not.toHaveBeenCalled();
    });
  });

  describe('deduplication', () => {
    it('deduplicates entries with the same citekey — last one wins', async () => {
      const crdtManager = makeCRDTManager({});
      const repo = makeReferenceRepo({});

      const dupBib = `
@article{smith2024, title = {First Version}, author = {Smith, John}, year = {2024}}
@article{smith2024, title = {Second Version}, author = {Smith, John}, year = {2024}}
`;
      const result = await importBibEntries('sd-1', dupBib, crdtManager as never, repo as never);

      // Only one entry should have been created, not two
      expect(result.created).toBe(1);
      expect(result.updated).toBe(0);

      const doc = Object.values(crdtManager.loaded)[0]!;
      expect(doc.initialize).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Second Version' })
      );
    });

    it('counts a deduplicated duplicate as a single update when already exists', async () => {
      const existingDoc = makeRefDoc({
        isInitialized: true,
        citekey: 'smith2024',
        title: 'Old Title',
        year: 2024,
        authors: ['John Smith'],
        abstract: '',
        journal: '',
        doi: '',
        url: '',
        type: 'article',
      });
      const crdtManager = makeCRDTManager({ 'existing-id': existingDoc });
      const repo = makeReferenceRepo({ smith2024: { id: 'existing-id' } });

      const dupBib = `
@article{smith2024, title = {First Version}, author = {Smith, John}, year = {2024}}
@article{smith2024, title = {Second Version}, author = {Smith, John}, year = {2024}}
`;
      const result = await importBibEntries('sd-1', dupBib, crdtManager as never, repo as never);

      expect(result.updated).toBe(1);
      expect(result.created).toBe(0);
      expect(existingDoc.update).toHaveBeenCalledTimes(1);
      expect(existingDoc.update).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Second Version' })
      );
    });
  });

  describe('edge cases', () => {
    it('returns all zeros for empty bib input', async () => {
      const crdtManager = makeCRDTManager({});
      const repo = makeReferenceRepo({});
      const result = await importBibEntries('sd-1', '', crdtManager as never, repo as never);
      expect(result).toEqual<ImportResult>({ created: 0, updated: 0, unchanged: 0 });
    });

    it('handles bib with parse errors gracefully', async () => {
      const crdtManager = makeCRDTManager({});
      const repo = makeReferenceRepo({});
      const result = await importBibEntries(
        'sd-1',
        '@article{good, title = {Good}, year = {2024}}\n@article{bad title = {Bad}}',
        crdtManager as never,
        repo as never
      );
      expect(result.created).toBeGreaterThanOrEqual(1);
    });
  });
});
