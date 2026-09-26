import { SEARCH_FORMAT } from '../json-format';

describe('SEARCH_FORMAT', () => {
  it('documents the slug field present on task search results', () => {
    expect(SEARCH_FORMAT).toContain('slug');
    expect(SEARCH_FORMAT).toContain('full');
    expect(SEARCH_FORMAT).toContain('short');
    expect(SEARCH_FORMAT).toContain('uniquePrefix');
    expect(SEARCH_FORMAT).toContain('rest');
  });

  it('notes that slug.full can be used directly without --project', () => {
    expect(SEARCH_FORMAT).toMatch(/slug\.full.*--project/s);
  });
});
