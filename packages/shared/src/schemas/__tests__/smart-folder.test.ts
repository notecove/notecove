import {
  SmartFolderSchema,
  SmartFolderListResponseSchema,
  FilterConfigSchema,
  SortConfigSchema,
  SmartFolderQueryResultSchema,
  SmartFolderQueryResponseSchema,
} from '../smart-folder.js';
import { toJsonSchema } from '../json-schema-utils.js';

function validFilter(): unknown {
  return {
    version: 1,
    itemTypes: ['note', 'task'],
    folderIds: null,
    includeSubfolders: true,
    tagFilter: null,
    textSearch: null,
    createdAfter: null,
    createdBefore: null,
    modifiedAfter: null,
    modifiedBefore: null,
    combineMode: 'and',
  };
}

function validSort(): unknown {
  return { field: 'modified', direction: 'desc' };
}

function validSmartFolder(): unknown {
  return {
    id: 'sf-1',
    name: 'My Folder',
    icon: 'star',
    filter: validFilter(),
    sort: validSort(),
    sdId: 'sd-1',
    created: 1000,
    modified: 2000,
    deleted: false,
    order: 0,
  };
}

describe('FilterConfigSchema', () => {
  it('parses a minimal default-shaped filter', () => {
    expect(() => FilterConfigSchema.parse(validFilter())).not.toThrow();
  });

  it('parses a filter with tagFilter, task filter, and semantic/allow-list fields', () => {
    const data = {
      ...(validFilter() as Record<string, unknown>),
      tagFilter: {
        includeTagIds: null,
        excludeTagIds: null,
        includeTagNames: ['foo', 'bar'],
        excludeTagNames: null,
      },
      task: {
        projectIds: null,
        stateIds: null,
        isTerminal: null,
        typeIds: null,
        minPriority: null,
        maxPriority: null,
        hasParent: null,
        hasChildren: null,
        hasBlockers: null,
        hasUncompletedBlockers: null,
      },
      semanticQuery: 'hello world',
      noteIdAllowList: ['note-1'],
    };
    expect(() => FilterConfigSchema.parse(data)).not.toThrow();
  });

  it('parses a task filter using statesByProject/typesByProject instead of stateIds/typeIds', () => {
    const data = {
      ...(validFilter() as Record<string, unknown>),
      task: {
        projectIds: null,
        stateIds: null,
        statesByProject: { 'proj-1': ['state-1', 'state-2'] },
        isTerminal: null,
        typeIds: null,
        typesByProject: { 'proj-1': ['type-1'] },
        minPriority: null,
        maxPriority: null,
        hasParent: null,
        hasChildren: null,
        hasBlockers: null,
        hasUncompletedBlockers: null,
      },
    };
    expect(() => FilterConfigSchema.parse(data)).not.toThrow();
  });

  it('rejects an unsupported filter version', () => {
    const data = { ...(validFilter() as Record<string, unknown>), version: 2 };
    expect(() => FilterConfigSchema.parse(data)).toThrow();
  });

  it('rejects an extra undeclared key (strict-mode leak detection)', () => {
    const data = { ...(validFilter() as Record<string, unknown>), extraLeak: 'nope' };
    expect(() => FilterConfigSchema.parse(data)).toThrow();
  });
});

describe('SortConfigSchema', () => {
  it('parses a minimal sort config', () => {
    expect(() => SortConfigSchema.parse(validSort())).not.toThrow();
  });

  it('parses a sort config with a secondary field/direction', () => {
    const data = {
      ...(validSort() as Record<string, unknown>),
      secondaryField: 'title',
      secondaryDirection: 'asc',
    };
    expect(() => SortConfigSchema.parse(data)).not.toThrow();
  });

  it('rejects an invalid sort field', () => {
    const data = { ...(validSort() as Record<string, unknown>), field: 'bogus' };
    expect(() => SortConfigSchema.parse(data)).toThrow();
  });
});

describe('SmartFolderSchema', () => {
  it('parses a realistic full smart folder (the create-endpoint shape)', () => {
    expect(() => SmartFolderSchema.parse(validSmartFolder())).not.toThrow();
  });

  it('parses the same shape after list/show parse filterJson/sortJson into objects', () => {
    // Regression guard: list/show used to return filterJson/sortJson strings
    // instead of parsed filter/sort objects (gh#123 Phase 9 finding). This
    // fixture is exactly what the unified projection now produces.
    const data = validSmartFolder();
    expect(() => SmartFolderSchema.parse(data)).not.toThrow();
    const parsed = SmartFolderSchema.parse(data) as { filter: unknown; sort: unknown };
    expect(parsed).not.toHaveProperty('filterJson');
    expect(parsed).not.toHaveProperty('sortJson');
    expect(parsed.filter).toEqual(validFilter());
    expect(parsed.sort).toEqual(validSort());
  });

  it('rejects the old filterJson/sortJson string shape (strict-mode leak detection)', () => {
    const data = {
      id: 'sf-1',
      name: 'My Folder',
      icon: 'star',
      filterJson: '{}',
      sortJson: '{}',
      sdId: 'sd-1',
      created: 1000,
      modified: 2000,
      deleted: false,
      order: 0,
    };
    expect(() => SmartFolderSchema.parse(data)).toThrow();
  });

  it('rejects an invalid icon', () => {
    const data = { ...(validSmartFolder() as Record<string, unknown>), icon: 'bogus-icon' };
    expect(() => SmartFolderSchema.parse(data)).toThrow();
  });

  it('generates a draft-2020-12 JSON Schema with additionalProperties: false', () => {
    const jsonSchema = toJsonSchema(SmartFolderSchema) as Record<string, unknown>;
    expect(jsonSchema.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(jsonSchema.additionalProperties).toBe(false);
    expect(jsonSchema.properties).toHaveProperty('filter');
    expect(jsonSchema.properties).toHaveProperty('sort');
  });
});

describe('SmartFolderListResponseSchema', () => {
  it('parses an array of smart folders', () => {
    const data = [validSmartFolder(), validSmartFolder()];
    expect(() => SmartFolderListResponseSchema.parse(data)).not.toThrow();
  });
});

describe('SmartFolderQueryResultSchema / SmartFolderQueryResponseSchema', () => {
  it('parses a clean note result shape (not a raw SQL row)', () => {
    const noteResult = {
      id: 'note-1',
      type: 'note',
      title: 'Hello',
      snippet: 'preview text',
      folderId: 'folder-1',
      modified: 1700000000000,
      sdId: 'sd-1',
    };
    expect(() => SmartFolderQueryResultSchema.parse(noteResult)).not.toThrow();
  });

  it('rejects a raw, unprojected snake_case SQL row (gh#123 Phase 9 finding)', () => {
    const rawRow = {
      id: 'note-1',
      item_type: 'note',
      title: 'Hello',
      content_preview: 'preview text',
      folder_id: 'folder-1',
      modified: 1700000000000,
      sd_id: 'sd-1',
      is_terminal: 0,
      type_names_json: '[]',
    };
    expect(() => SmartFolderQueryResultSchema.parse(rawRow)).toThrow();
  });

  it('parses an array response mixing note and task results', () => {
    const noteResult = {
      id: 'note-1',
      type: 'note',
      title: 'Hello',
      snippet: 'preview text',
      folderId: 'folder-1',
      modified: 1700000000000,
      sdId: 'sd-1',
    };
    const taskResult = {
      id: 'task-1',
      type: 'task',
      title: 'Test Task',
      sdId: 'sd-1',
      folderId: 'folder-1',
      created: 1700000000000,
      modified: 1700000000000,
      deleted: false,
      pinned: false,
      projectId: 'proj-1',
      projectSlugPrefix: 'TEST',
      stateId: 'state-1',
      priority: 3,
      typeId: null,
      typeIds: [],
      parentTaskId: null,
      position: null,
      listPosition: 'a0',
      folderListPosition: null,
      assigneeId: null,
      contentPreview: 'Some preview text',
      slug: {
        full: 'TEST-abc:defghijklmnopqrs',
        short: 'TEST-abc',
        uniquePrefix: 'abc',
        rest: 'defghijklmnopqrs',
      },
      stateName: 'To Do',
      stateColor: '#22C55E',
      isTerminal: false,
      typeNames: [],
      childCount: 0,
      hasGrandchildren: false,
      hasGreatGrandchildren: false,
      hasUncompletedBlockers: false,
      blockerCount: 0,
      discoveredFromCount: 0,
      commentCount: 0,
      state: {
        id: 'state-1',
        name: 'To Do',
        color: '#22C55E',
        isTerminal: false,
      },
    };
    expect(() => SmartFolderQueryResponseSchema.parse([noteResult, taskResult])).not.toThrow();
  });
});
