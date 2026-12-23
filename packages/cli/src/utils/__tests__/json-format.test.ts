import {
  SEARCH_FORMAT,
  PROJECT_SHOW_FORMAT,
  PROJECT_CHANGE_FORMAT,
  BOARD_LIST_FORMAT,
  BOARD_SHOW_FORMAT,
  BOARD_CREATE_FORMAT,
  BOARD_CHANGE_FORMAT,
} from '../json-format';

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

describe('PROJECT_SHOW_FORMAT', () => {
  it('documents boards, columns and the column filter schema', () => {
    for (const word of [
      'boards',
      'Board',
      'boardType',
      'state-based',
      'custom',
      'Column',
      'stateId',
      'filter',
      'KanbanColumnFilter',
      'stateIds',
      'typeIds',
      'tagIds',
      'priorities',
      'blockerFilter',
      'isTerminal',
      'depths',
      'createdAfter',
      'createdBefore',
      'modifiedAfter',
      'modifiedBefore',
      'createdWithinDays',
      'modifiedWithinDays',
    ]) {
      expect(PROJECT_SHOW_FORMAT).toContain(word);
    }
  });

  it('explains that column filter is a JSON-encoded string', () => {
    expect(PROJECT_SHOW_FORMAT).toMatch(/filter.*JSON/s);
  });
});

describe('PROJECT_CHANGE_FORMAT', () => {
  it('documents board/column/warnings fields of the change response', () => {
    for (const word of ['success', 'board', 'column', 'warnings', 'fieldVisibility', 'project']) {
      expect(PROJECT_CHANGE_FORMAT).toContain(word);
    }
  });
});

describe('board --json-format constants', () => {
  it.each([
    ['BOARD_LIST_FORMAT', BOARD_LIST_FORMAT],
    ['BOARD_SHOW_FORMAT', BOARD_SHOW_FORMAT],
  ])('%s documents Board, Column and KanbanColumnFilter', (_n, text) => {
    for (const s of [
      'Board',
      'Column',
      'boardType',
      'stateId',
      'KanbanColumnFilter',
      'priorities',
    ]) {
      expect(text).toContain(s);
    }
  });

  it.each([
    ['BOARD_CREATE_FORMAT', BOARD_CREATE_FORMAT],
    ['BOARD_CHANGE_FORMAT', BOARD_CHANGE_FORMAT],
  ])('%s documents the --columns-file input array, filters and output', (_n, text) => {
    for (const s of [
      '--columns-file',
      'ColumnInput',
      'name',
      'stateId',
      'filter',
      'KanbanColumnFilter',
      'blockerFilter',
      'warnings',
      'board',
      'Example',
    ]) {
      expect(text).toContain(s);
    }
    expect(text).toMatch(/ids? .*(generated|ignored)/is);
  });

  it.each([
    ['BOARD_LIST_FORMAT', BOARD_LIST_FORMAT],
    ['BOARD_SHOW_FORMAT', BOARD_SHOW_FORMAT],
    ['BOARD_CREATE_FORMAT', BOARD_CREATE_FORMAT],
    ['BOARD_CHANGE_FORMAT', BOARD_CHANGE_FORMAT],
  ])('%s documents the column sort (GH #54)', (_n, text) => {
    for (const s of ['ColumnSort', 'criteria', 'tagPrefix', 'tagMode', 'numeric', 'natural']) {
      expect(text).toContain(s);
    }
  });

  it('BOARD_CHANGE_FORMAT documents the sort flags and what asc means', () => {
    for (const s of ['--sort', '--sort-tag-prefix', '--sort-tag-mode', '--clear-sort']) {
      expect(BOARD_CHANGE_FORMAT).toContain(s);
    }
    expect(BOARD_CHANGE_FORMAT).toMatch(/priority.*asc.*1.*first/is);
  });

  it('BOARD_CHANGE_FORMAT documents the relative-date filter flags', () => {
    for (const s of ['--filter-created-within-days', '--filter-modified-within-days']) {
      expect(BOARD_CHANGE_FORMAT).toContain(s);
    }
  });

  it('BOARD_CHANGE_FORMAT explains replace semantics and filter clearing', () => {
    expect(BOARD_CHANGE_FORMAT).toMatch(/replace/i);
    expect(BOARD_CHANGE_FORMAT).toContain('--clear-filter');
  });
});
