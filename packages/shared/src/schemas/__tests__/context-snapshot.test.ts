import { ContextSnapshotSchema } from '../context-snapshot.js';

function valid(): unknown {
  return {
    generatedAt: '2026-01-01T00:00:00.000Z',
    window: { hotDays: 7, coldDays: 30 },
    hot: [
      {
        id: 'note-1',
        title: 'A note',
        type: 'note',
        modified: '2026-01-01T00:00:00.000Z',
        momentumScore: 5.2,
        editCount: 3,
        openCount: 1,
        preview: 'preview text',
      },
      {
        id: 'task-1',
        title: 'A task',
        type: 'task',
        modified: '2026-01-01T00:00:00.000Z',
        momentumScore: 3.1,
        editCount: 1,
        openCount: 0,
        preview: 'task preview',
        slug: 'WORK-abc',
        stateName: 'Doing',
        stateColor: '#22C55E',
      },
    ],
    cold: [
      {
        id: 'note-2',
        title: 'Old note',
        type: 'note',
        modified: '2025-11-01T00:00:00.000Z',
        daysSinceActivity: 44,
        preview: 'old preview',
      },
    ],
    wings: [
      {
        label: 'A note',
        items: [
          { id: 'note-1', title: 'A note', type: 'note' },
          { id: 'task-1', title: 'A task', type: 'task' },
        ],
      },
    ],
  };
}

describe('ContextSnapshotSchema', () => {
  it('parses a valid snapshot', () => {
    expect(() => ContextSnapshotSchema.parse(valid())).not.toThrow();
  });

  it('parses with no hot/cold items and no wings', () => {
    expect(() =>
      ContextSnapshotSchema.parse({ ...valid(), hot: [], cold: [], wings: [] })
    ).not.toThrow();
  });

  it('rejects a hot item with a numeric modified field (the bug this schema guards against)', () => {
    const v = valid() as { hot: Array<Record<string, unknown>> };
    v.hot[0]!['modified'] = Date.now();
    expect(() => ContextSnapshotSchema.parse(v)).toThrow();
  });

  it('rejects a wing using the old guessed itemIds/itemType shape', () => {
    const v = valid() as Record<string, unknown>;
    v['wings'] = [
      { itemIds: ['note-1', 'task-1'], items: [{ itemId: 'note-1', itemType: 'note' }] },
    ];
    expect(() => ContextSnapshotSchema.parse(v)).toThrow();
  });

  it('rejects an unrecognized top-level key', () => {
    expect(() => ContextSnapshotSchema.parse({ ...valid(), extra: 1 })).toThrow();
  });
});
