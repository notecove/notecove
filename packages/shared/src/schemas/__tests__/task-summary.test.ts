import {
  TaskSummarySchema,
  TaskShowResponseSchema,
  TaskTreeNodeSchema,
  TaskChangeBatchResponseSchema,
} from '../task-summary.js';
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

function validComment(): unknown {
  return {
    id: 'thread-1',
    noteId: 'task-1',
    originalText: 'some text',
    authorId: 'user-1',
    authorName: 'Drew',
    authorHandle: 'drew',
    content: 'A comment',
    created: 1700000000000,
    modified: 1700000000000,
    resolved: false,
    resolvedBy: null,
    resolvedAt: null,
    replies: [],
  };
}

describe('TaskShowResponseSchema', () => {
  it('parses a bare TaskSummary plus always-present empty comments array', () => {
    const data = { ...(validTaskSummary() as Record<string, unknown>), comments: [] };
    expect(() => TaskShowResponseSchema.parse(data)).not.toThrow();
  });

  it('parses with description, parent, children, blockers, discoveredFrom, and comments populated', () => {
    const data = {
      ...(validTaskSummary() as Record<string, unknown>),
      description: 'Some description text',
      parent: validTaskSummary(),
      children: [validTaskSummary()],
      blockers: [validTaskSummary()],
      discoveredFrom: [validTaskSummary()],
      comments: [validComment()],
    };
    expect(() => TaskShowResponseSchema.parse(data)).not.toThrow();
  });

  it('parses with contentJson (an arbitrary ProseMirror/Y.doc JSON object) and historicalAt', () => {
    const data = {
      ...(validTaskSummary() as Record<string, unknown>),
      contentJson: { type: 'doc', content: [] },
      historicalAt: 1700000000000,
      comments: [],
    };
    expect(() => TaskShowResponseSchema.parse(data)).not.toThrow();
  });

  it('rejects an object missing the always-present comments field', () => {
    const data = validTaskSummary() as Record<string, unknown>;
    expect(() => TaskShowResponseSchema.parse(data)).toThrow();
  });

  it('rejects an extra undeclared key (strict-mode leak detection)', () => {
    const data = {
      ...(validTaskSummary() as Record<string, unknown>),
      comments: [],
      headingsJson: 'leaked internal field',
    };
    expect(() => TaskShowResponseSchema.parse(data)).toThrow();
  });
});

describe('TaskTreeNodeSchema', () => {
  it('parses a leaf node with no children field', () => {
    expect(() => TaskTreeNodeSchema.parse(validTaskSummary())).not.toThrow();
  });

  it('parses a node with a nested recursive children array', () => {
    const leaf = validTaskSummary();
    const data = { ...(validTaskSummary() as Record<string, unknown>), children: [leaf] };
    expect(() => TaskTreeNodeSchema.parse(data)).not.toThrow();
  });

  it('parses multiple levels of recursive nesting', () => {
    const grandchild = validTaskSummary();
    const child = { ...(validTaskSummary() as Record<string, unknown>), children: [grandchild] };
    const root = { ...(validTaskSummary() as Record<string, unknown>), children: [child] };
    expect(() => TaskTreeNodeSchema.parse(root)).not.toThrow();
  });

  it('rejects an extra undeclared key at a nested level (strict-mode leak detection)', () => {
    const badChild = {
      ...(validTaskSummary() as Record<string, unknown>),
      headingsJson: 'leaked internal field',
    };
    const root = { ...(validTaskSummary() as Record<string, unknown>), children: [badChild] };
    expect(() => TaskTreeNodeSchema.parse(root)).toThrow();
  });
});

describe('TaskChangeBatchResponseSchema', () => {
  it('parses a mix of succeeded and failed batch results', () => {
    const data = {
      results: [
        { slug: 'TEST-1', success: true, task: validTaskSummary() },
        { slug: 'TEST-2', success: false, error: 'Task not found: TEST-2' },
        {
          slug: 'TEST-3',
          success: true,
          task: validTaskSummary(),
          warnings: ['blocker already added'],
        },
      ],
      summary: { total: 3, succeeded: 2, failed: 1 },
    };
    expect(() => TaskChangeBatchResponseSchema.parse(data)).not.toThrow();
  });

  it('rejects an extra undeclared key on a batch result (strict-mode leak detection)', () => {
    const data = {
      results: [{ slug: 'TEST-1', success: true, task: validTaskSummary(), extra: 'nope' }],
      summary: { total: 1, succeeded: 1, failed: 0 },
    };
    expect(() => TaskChangeBatchResponseSchema.parse(data)).toThrow();
  });
});
