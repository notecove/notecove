import {
  NoteRecentSingleResponseSchema,
  NoteRecentDualResponseSchema,
  TaskRecentSingleResponseSchema,
  TaskRecentDualResponseSchema,
  RecentSingleResponseSchema,
  RecentDualResponseSchema,
} from '../recent-items.js';

function validNote(): unknown {
  return {
    id: 'note-1',
    title: 'My Note',
    sdId: 'sd-1',
    folderId: null,
    created: 1000,
    modified: 2000,
    deleted: false,
    pinned: false,
    contentPreview: 'preview',
    listPosition: null,
    folderListPosition: null,
  };
}

function validTask(): unknown {
  return {
    id: 'task-1',
    title: 'My Task',
    sdId: 'sd-1',
    folderId: null,
    created: 1000,
    modified: 2000,
    deleted: false,
    pinned: false,
    projectId: 'proj-1',
    stateId: 'state-1',
    priority: 3,
    typeId: null,
    typeIds: [],
    parentTaskId: null,
    position: null,
    listPosition: null,
    folderListPosition: null,
    assigneeId: null,
    contentPreview: '',
    stateName: 'Todo',
    stateColor: '#aaa',
    isTerminal: false,
    typeNames: [],
    childCount: 0,
    hasGrandchildren: false,
    hasGreatGrandchildren: false,
    hasUncompletedBlockers: false,
    blockerCount: 0,
    discoveredFromCount: 0,
    projectSlugPrefix: 'PROJ',
    commentCount: 0,
    slug: { full: 'PROJ-abc:def', short: 'PROJ-abc', uniquePrefix: 'abc', rest: 'def' },
    state: { id: 'state-1', name: 'Todo', color: '#aaa', isTerminal: false },
  };
}

describe('NoteRecentSingleResponseSchema', () => {
  it('parses a bare array of default-field notes', () => {
    expect(() => NoteRecentSingleResponseSchema.parse([validNote()])).not.toThrow();
  });

  it('rejects a note carrying contentText (an opt-in-only field, not part of the default set)', () => {
    const note = { ...(validNote() as Record<string, unknown>), contentText: 'full body' };
    expect(() => NoteRecentSingleResponseSchema.parse([note])).toThrow();
  });
});

describe('NoteRecentDualResponseSchema', () => {
  it('parses a { hot, cold } wrapper', () => {
    expect(() =>
      NoteRecentDualResponseSchema.parse({ hot: [validNote()], cold: [] })
    ).not.toThrow();
  });

  it('rejects an unrecognized top-level key', () => {
    expect(() => NoteRecentDualResponseSchema.parse({ hot: [], cold: [], extra: [] })).toThrow();
  });
});

describe('TaskRecentSingleResponseSchema', () => {
  it('parses a bare array of full TaskSummary tasks', () => {
    expect(() => TaskRecentSingleResponseSchema.parse([validTask()])).not.toThrow();
  });

  it('rejects a raw TaskCache-shaped task missing the computed state object', () => {
    const { state: _state, ...rawTaskCacheShaped } = validTask() as Record<string, unknown>;
    expect(() => TaskRecentSingleResponseSchema.parse([rawTaskCacheShaped])).toThrow();
  });
});

describe('TaskRecentDualResponseSchema', () => {
  it('parses a { hot, cold } wrapper', () => {
    expect(() =>
      TaskRecentDualResponseSchema.parse({ hot: [validTask()], cold: [] })
    ).not.toThrow();
  });
});

describe('RecentSingleResponseSchema (unified command)', () => {
  it('parses a { notes, tasks } single-mode response', () => {
    expect(() =>
      RecentSingleResponseSchema.parse({ notes: [validNote()], tasks: [validTask()] })
    ).not.toThrow();
  });

  it('rejects an unrecognized top-level key', () => {
    expect(() => RecentSingleResponseSchema.parse({ notes: [], tasks: [], extra: [] })).toThrow();
  });
});

describe('RecentDualResponseSchema (unified command, dual mode)', () => {
  it('parses a { hot: {notes,tasks}, cold: {notes,tasks} } response', () => {
    expect(() =>
      RecentDualResponseSchema.parse({
        hot: { notes: [validNote()], tasks: [validTask()] },
        cold: { notes: [], tasks: [] },
      })
    ).not.toThrow();
  });
});
