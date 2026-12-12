import { TaskSummarySchema } from '../task-summary.js';
import { toJsonSchema } from '../json-schema-utils.js';

function validTaskSummary(): unknown {
  return {
    id: 'task-1',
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
}

describe('TaskSummarySchema', () => {
  it('parses a realistic full TaskCache-shaped fixture', () => {
    expect(() => TaskSummarySchema.parse(validTaskSummary())).not.toThrow();
  });

  it('includes the full 4-field slug shape (full/short/uniquePrefix/rest), not just full/short', () => {
    const parsed = TaskSummarySchema.parse(validTaskSummary());
    expect(parsed.slug).toEqual({
      full: 'TEST-abc:defghijklmnopqrs',
      short: 'TEST-abc',
      uniquePrefix: 'abc',
      rest: 'defghijklmnopqrs',
    });
  });

  it('rejects an object missing a required field', () => {
    const data = validTaskSummary() as Record<string, unknown>;
    delete data.stateId;
    expect(() => TaskSummarySchema.parse(data)).toThrow();
  });

  it('rejects an object with an extra undeclared key (strict-mode leak detection)', () => {
    const data = validTaskSummary() as Record<string, unknown>;
    data.headingsJson = '{"internal":"cache column that should never leak"}';
    expect(() => TaskSummarySchema.parse(data)).toThrow();
  });

  it('generates a draft-2020-12 JSON Schema with additionalProperties: false', () => {
    const jsonSchema = toJsonSchema(TaskSummarySchema) as Record<string, unknown>;
    expect(jsonSchema.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(jsonSchema.additionalProperties).toBe(false);
    expect(jsonSchema.properties).toHaveProperty('slug');
    expect(jsonSchema.properties).toHaveProperty('stateName');
    expect(jsonSchema.properties).toHaveProperty('typeNames');
  });
});
