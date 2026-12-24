import {
  parseAdhocQuery,
  applyAdhocFilter,
  buildAncestorMap,
  toFilterableTask,
  hasAdhocCriteria,
  type AdhocContext,
  type AdhocTask,
} from '../project-adhoc-filter';

const states = [
  { id: 's-todo', name: 'Todo', isTerminal: false },
  { id: 's-prog', name: 'In Progress', isTerminal: false },
  { id: 's-done', name: 'Done', isTerminal: true },
];
const types = [
  { id: 't-bug', name: 'Bug' },
  { id: 't-feat', name: 'Feature' },
];

const task = (id: string, over: Partial<AdhocTask> = {}): AdhocTask => ({
  id,
  stateId: 's-todo',
  typeId: null,
  typeIds: [],
  priority: 3,
  parentTaskId: null,
  childCount: 0,
  hasGrandchildren: false,
  hasGreatGrandchildren: false,
  hasUncompletedBlockers: false,
  blockerCount: 0,
  created: 1000,
  modified: 2000,
  slug: { full: `PRJ-${id}:xyz`, short: `PRJ-${id}`, uniquePrefix: id, rest: '' },
  ...over,
});

const tasks = [
  task('a'),
  task('b', { parentTaskId: 'a', childCount: 1 }),
  task('c', { parentTaskId: 'b' }),
  task('d', { stateId: 's-done', priority: 5, typeId: 't-bug', typeIds: ['t-bug'] }),
];

const ctx: AdhocContext = {
  states,
  types,
  tasks,
  tagsMap: { d: [{ id: 'tag1', name: 'urgent' }] },
};

describe('parseAdhocQuery', () => {
  it('returns plain text with no criteria', () => {
    const r = parseAdhocQuery('fix the login', ctx);
    expect(r.text).toBe('fix the login');
    expect(hasAdhocCriteria(r.filter)).toBe(false);
    expect(r.unresolved).toEqual([]);
  });

  it('extracts operators and leaves the rest as text', () => {
    const r = parseAdhocQuery('login state:todo bug', ctx);
    expect(r.text).toBe('login bug');
    expect(r.filter.stateIds).toEqual(['s-todo']);
  });

  it('resolves state and type names case-insensitively, with quoted multi-word values', () => {
    const r = parseAdhocQuery('state:"in progress" type:BUG', ctx);
    expect(r.filter.stateIds).toEqual(['s-prog']);
    expect(r.filter.typeIds).toEqual(['t-bug']);
    expect(r.text).toBe('');
  });

  it('repeated operators union their values', () => {
    const r = parseAdhocQuery('state:todo state:done', ctx);
    expect(r.filter.stateIds).toEqual(['s-todo', 's-done']);
  });

  it('supports state:none-style type sentinel via type:none', () => {
    const r = parseAdhocQuery('type:none', ctx);
    expect(r.filter.typeIds).toEqual(['__no_type__']);
  });

  it('tag: normalizes to lowercase names without # and ANDs repeated tags', () => {
    const r = parseAdhocQuery('tag:Urgent tag:#ios', ctx);
    expect(r.filter.tagIds).toEqual(['urgent', 'ios']);
  });

  it('priority: accepts numbers 1-5', () => {
    const r = parseAdhocQuery('priority:4 priority:5', ctx);
    expect(r.filter.priorities).toEqual([4, 5]);
  });

  it('blocked: maps open/completed/none to blocker filter values', () => {
    expect(parseAdhocQuery('blocked:open', ctx).filter.blockerFilter).toEqual(['has-uncompleted']);
    expect(parseAdhocQuery('blocked:completed', ctx).filter.blockerFilter).toEqual([
      'all-completed',
    ]);
    expect(parseAdhocQuery('blocked:none', ctx).filter.blockerFilter).toEqual(['none']);
  });

  it('depth: accepts the depth filter names', () => {
    expect(parseAdhocQuery('depth:root depth:leaf', ctx).filter.depths).toEqual(['root', 'leaf']);
  });

  it('under: resolves a task slug (full, short or prefix) to subtreeTaskId', () => {
    expect(parseAdhocQuery('under:PRJ-b', ctx).filter.subtreeTaskId).toBe('b');
    expect(parseAdhocQuery('under:prj-b', ctx).filter.subtreeTaskId).toBe('b');
  });

  it('created:/modified: parse absolute local dates', () => {
    const day = new Date(2026, 0, 15).getTime();
    const next = new Date(2026, 0, 16).getTime();
    expect(parseAdhocQuery('created:2026-01-15', ctx).filter).toMatchObject({
      createdAfter: day,
      createdBefore: next,
    });
    expect(parseAdhocQuery('created:>=2026-01-15', ctx).filter).toEqual({ createdAfter: day });
    expect(parseAdhocQuery('created:>2026-01-15', ctx).filter).toEqual({ createdAfter: next });
    expect(parseAdhocQuery('modified:<2026-01-15', ctx).filter).toEqual({ modifiedBefore: day });
    expect(parseAdhocQuery('modified:<=2026-01-15', ctx).filter).toEqual({ modifiedBefore: next });
  });

  it('created:/modified: parse relative <N>d day-count tokens', () => {
    expect(parseAdhocQuery('created:7d', ctx).filter).toEqual({ createdWithinDays: 7 });
    expect(parseAdhocQuery('modified:30d', ctx).filter).toEqual({ modifiedWithinDays: 30 });
    expect(parseAdhocQuery('created:0d', ctx).filter).toEqual({ createdWithinDays: 0 });
  });

  it('rejects malformed relative-day tokens, leaving them unresolved', () => {
    const r = parseAdhocQuery('created:-1d modified:1.5d', ctx);
    expect(r.filter).toEqual({});
    expect(r.unresolved).toEqual(['created:-1d', 'modified:1.5d']);
  });

  it('leaves unresolvable operators in the text and reports them', () => {
    const r = parseAdhocQuery('state:nope login created:garbage under:ZZZ-1', ctx);
    expect(r.filter.stateIds).toBeUndefined();
    expect(r.text).toBe('state:nope login created:garbage under:ZZZ-1');
    expect(r.unresolved).toEqual(['state:nope', 'created:garbage', 'under:ZZZ-1']);
  });

  it('leaves unknown operators (e.g. http://) alone', () => {
    const r = parseAdhocQuery('see http://x.y foo:bar', ctx);
    expect(r.text).toBe('see http://x.y foo:bar');
    expect(r.unresolved).toEqual([]);
  });
});

describe('buildAncestorMap', () => {
  it('lists ancestors nearest-first, excluding self', () => {
    const m = buildAncestorMap(tasks);
    expect(m.get('c')).toEqual(['b', 'a']);
    expect(m.get('a')).toEqual([]);
  });

  it('terminates on parent cycles', () => {
    const m = buildAncestorMap([
      task('x', { parentTaskId: 'y' }),
      task('y', { parentTaskId: 'x' }),
    ]);
    expect(m.get('x')?.length).toBeLessThanOrEqual(2);
  });
});

describe('toFilterableTask', () => {
  it('maps task fields incl. subtree/date/tag/terminal info', () => {
    const f = toFilterableTask(tasks[3]!, {
      states,
      ancestors: buildAncestorMap(tasks),
      tagsMap: ctx.tagsMap,
    });
    expect(f).toMatchObject({
      taskId: 'd',
      ancestorIds: [],
      createdAt: 1000,
      modifiedAt: 2000,
      isTerminal: true,
      hashtags: ['urgent'],
      typeIds: ['t-bug'],
    });
  });
});

describe('applyAdhocFilter', () => {
  it('returns the same array when no criteria are set', () => {
    expect(applyAdhocFilter(tasks, {}, ctx)).toBe(tasks);
  });

  it('filters by state', () => {
    const r = applyAdhocFilter(tasks, { stateIds: ['s-done'] }, ctx);
    expect(r.map((t) => t.id)).toEqual(['d']);
  });

  it('filters by subtree including the root', () => {
    const r = applyAdhocFilter(tasks, { subtreeTaskId: 'b' }, ctx);
    expect(r.map((t) => t.id)).toEqual(['b', 'c']);
  });

  it('filters by tag using tagsMap', () => {
    const r = applyAdhocFilter(tasks, { tagIds: ['urgent'] }, ctx);
    expect(r.map((t) => t.id)).toEqual(['d']);
  });

  it('excludes tasks carrying an excluded tag', () => {
    const r = applyAdhocFilter(tasks, { excludeTagIds: ['urgent'] }, ctx);
    expect(r.map((t) => t.id)).toEqual(['a', 'b', 'c']);
  });

  it('ANDs criteria', () => {
    const r = applyAdhocFilter(tasks, { subtreeTaskId: 'a', priorities: [3] }, ctx);
    expect(r.map((t) => t.id)).toEqual(['a', 'b', 'c']);
    expect(applyAdhocFilter(tasks, { subtreeTaskId: 'a', priorities: [5] }, ctx)).toEqual([]);
  });

  it('filters by date', () => {
    expect(applyAdhocFilter(tasks, { createdAfter: 5000 }, ctx)).toEqual([]);
    expect(applyAdhocFilter(tasks, { modifiedBefore: 2001 }, ctx)).toHaveLength(4);
  });
});
