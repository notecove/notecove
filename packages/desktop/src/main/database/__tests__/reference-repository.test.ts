/**
 * Reference Repository Tests
 *
 * Tests for SQLite cache operations for bibliographic reference records.
 */

import { ReferenceRepository, type ReferenceCache } from '../reference-repository';
import { createMockDatabaseAdapter } from '../../__tests__/test-utils';
import type { DatabaseAdapter } from '@notecove/shared';

function makeRef(overrides: Partial<ReferenceCache> = {}): ReferenceCache {
  return {
    id: 'ref-001',
    sdId: 'sd-001',
    citekey: 'smith2023',
    title: 'A Study of Foo',
    authorsJson: '["Smith, Alice","Jones, Bob"]',
    year: 2023,
    abstract: 'We study foo.',
    journal: 'Journal of Foo Studies',
    doi: '10.1234/foo.2023',
    url: 'https://doi.org/10.1234/foo.2023',
    type: 'article',
    tagsJson: '["foo","bar"]',
    sourceFile: 'bibliography.bib',
    created: 1000,
    modified: 2000,
    deleted: false,
    ...overrides,
  };
}

describe('ReferenceRepository', () => {
  let repo: ReferenceRepository;
  let adapter: jest.Mocked<DatabaseAdapter>;

  beforeEach(() => {
    adapter = createMockDatabaseAdapter();
    repo = new ReferenceRepository(adapter);
  });

  describe('upsertReference', () => {
    it('should execute INSERT OR REPLACE with correct params', async () => {
      const ref = makeRef();
      await repo.upsertReference(ref);
      expect(adapter.exec).toHaveBeenCalledWith(
        expect.stringContaining('INSERT OR REPLACE INTO reference_cache'),
        [
          'ref-001',
          'sd-001',
          'smith2023',
          'A Study of Foo',
          '["Smith, Alice","Jones, Bob"]',
          2023,
          'We study foo.',
          'Journal of Foo Studies',
          '10.1234/foo.2023',
          'https://doi.org/10.1234/foo.2023',
          'article',
          '["foo","bar"]',
          'bibliography.bib',
          1000,
          2000,
          0,
        ]
      );
    });

    it('should set deleted=1 for deleted references', async () => {
      const ref = makeRef({ deleted: true });
      await repo.upsertReference(ref);
      expect(adapter.exec).toHaveBeenCalledWith(
        expect.stringContaining('INSERT OR REPLACE INTO reference_cache'),
        expect.arrayContaining([1])
      );
    });

    it('should store null year as null', async () => {
      const ref = makeRef({ year: null });
      await repo.upsertReference(ref);
      expect(adapter.exec).toHaveBeenCalledWith(
        expect.stringContaining('INSERT OR REPLACE INTO reference_cache'),
        expect.arrayContaining([null])
      );
    });
  });

  describe('getReference', () => {
    it('should return null when not found', async () => {
      adapter.get.mockResolvedValue(null);
      const result = await repo.getReference('missing-id');
      expect(result).toBeNull();
    });

    it('should map row correctly', async () => {
      adapter.get.mockResolvedValue({
        id: 'ref-001',
        sd_id: 'sd-001',
        citekey: 'smith2023',
        title: 'A Study of Foo',
        authors_json: '["Smith, Alice"]',
        year: 2023,
        abstract: 'We study foo.',
        journal: 'Journal of Foo Studies',
        doi: '10.1234/foo.2023',
        url: 'https://doi.org/10.1234/foo.2023',
        type: 'article',
        tags_json: '["foo"]',
        source_file: 'bibliography.bib',
        created: 1000,
        modified: 2000,
        deleted: 0,
      });
      const result = await repo.getReference('ref-001');
      expect(result).toMatchObject({
        id: 'ref-001',
        sdId: 'sd-001',
        citekey: 'smith2023',
        deleted: false,
      });
    });
  });

  describe('getReferenceByCitekey', () => {
    it('should query by sdId and citekey', async () => {
      adapter.get.mockResolvedValue(null);
      await repo.getReferenceByCitekey('sd-001', 'smith2023');
      expect(adapter.get).toHaveBeenCalledWith(
        expect.stringContaining('WHERE sd_id = ? AND citekey = ?'),
        ['sd-001', 'smith2023']
      );
    });
  });

  describe('getReferencesForSD', () => {
    it('should return all non-deleted references for an SD', async () => {
      adapter.all.mockResolvedValue([]);
      await repo.getReferencesForSD('sd-001');
      expect(adapter.all).toHaveBeenCalledWith(
        expect.stringContaining('WHERE sd_id = ?'),
        expect.arrayContaining(['sd-001'])
      );
    });

    it('should include deleted if includeDeleted=true', async () => {
      adapter.all.mockResolvedValue([]);
      await repo.getReferencesForSD('sd-001', { includeDeleted: true });
      expect(adapter.all).toHaveBeenCalledWith(
        expect.not.stringContaining('deleted = 0'),
        expect.anything()
      );
    });
  });

  describe('deleteReference', () => {
    it('should mark as deleted (soft delete)', async () => {
      await repo.deleteReference('ref-001', 1700000000000);
      expect(adapter.exec).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE reference_cache SET deleted = 1'),
        [1700000000000, 'ref-001']
      );
    });
  });
});
