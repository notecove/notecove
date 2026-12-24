import { getVirtualEntryKey, type VEntry } from '../NotesListPanel';
import type { TaskCache } from '../../../types/electron';

function makeTask(id: string): TaskCache {
  return { id } as unknown as TaskCache;
}

describe('getVirtualEntryKey', () => {
  it('keys mixed-task entries by task id, not array index', () => {
    const taskA = makeTask('task-a');
    const taskB = makeTask('task-b');
    const entryA: VEntry = { k: 'mixed-task', task: taskA, midx: 0 };
    const entryB: VEntry = { k: 'mixed-task', task: taskB, midx: 1 };

    const keyA = getVirtualEntryKey(entryA, 0);
    const keyB = getVirtualEntryKey(entryB, 1);

    expect(keyA).not.toBe(keyB);
    expect(keyA).toContain('task-a');
    expect(keyB).toContain('task-b');
  });

  it('keeps the same key for an item after it swaps index position', () => {
    // Regression: two rows swapping order (e.g. their `modified` timestamps
    // settle a few ms apart right after creation) must not change identity —
    // index-based keys would force React to unmount/remount both rows.
    const taskA = makeTask('task-a');
    const taskB = makeTask('task-b');

    const before: VEntry[] = [
      { k: 'mixed-task', task: taskA, midx: 0 },
      { k: 'mixed-task', task: taskB, midx: 1 },
    ];
    const after: VEntry[] = [
      { k: 'mixed-task', task: taskB, midx: 0 },
      { k: 'mixed-task', task: taskA, midx: 1 },
    ];

    const keyABefore = getVirtualEntryKey(before[0], 0);
    const keyBBefore = getVirtualEntryKey(before[1], 1);
    const keyBAfter = getVirtualEntryKey(after[0], 0);
    const keyAAfter = getVirtualEntryKey(after[1], 1);

    expect(keyAAfter).toBe(keyABefore);
    expect(keyBAfter).toBe(keyBBefore);
  });

  it('falls back to the index when the entry is undefined', () => {
    expect(getVirtualEntryKey(undefined, 5)).toBe(5);
  });
});
