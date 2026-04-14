/**
 * @jest-environment node
 *
 * Tests for formatTaskForCLI output shape.
 */

// Mock electron before any imports
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

import { formatTaskForCLI, formatTasksForCLI } from '../cli-server';
import type { TaskCache } from '../../database/task-repository';

const mockTask: TaskCache = {
  id: '00000000-0000-4000-a000-000000000001',
  title: 'Test Task',
  sdId: '00000000-0000-4000-a000-000000000002',
  folderId: '00000000-0000-4000-a000-000000000003',
  created: 1000000,
  modified: 1000001,
  deleted: false,
  pinned: false,
  projectId: '00000000-0000-4000-a000-000000000004',
  stateId: 'doing',
  priority: 3,
  typeId: null,
  typeIds: [],
  parentTaskId: null,
  position: null,
  listPosition: 'a0',
  folderListPosition: null,

  assigneeId: null,
  contentPreview: 'Test task content preview',
  stateName: 'Doing',
  stateColor: '#3B82F6',
  isTerminal: false,
  typeName: null,
  childCount: 0,
  hasGrandchildren: false,
  hasGreatGrandchildren: false,
  hasUncompletedBlockers: false,
  blockerCount: 0,
  discoveredFromCount: 0,
  commentCount: 0,
  projectSlugPrefix: 'TEST',
  slug: {
    full: 'TEST-000:00000000040000000000000001',
    short: 'TEST-000',
    uniquePrefix: '000',
    rest: '00000000040000000000000001',
  },
};

import { formatTaskSlug } from '@notecove/shared';

// Crockford Base32 IDs that share the first 3 chars ('abc') to exercise collision handling
const COLLIDING_ID_1 = 'abcd0000000000000000000000'; // 4th char: 'd'
const COLLIDING_ID_2 = 'abce0000000000000000000000'; // 4th char: 'e'

const makeCollidingTask = (id: string, title: string, prefixLen = 3): TaskCache => ({
  ...mockTask,
  id,
  title,
  projectSlugPrefix: 'TEST',
  slug: formatTaskSlug('TEST', id, prefixLen),
});

describe('formatTasksForCLI', () => {
  it('passes through pre-computed per-task slugs', () => {
    // Slugs are now pre-computed in TaskCache by TaskRepository
    const tasks = [
      makeCollidingTask(COLLIDING_ID_1, 'Task One', 4),
      makeCollidingTask(COLLIDING_ID_2, 'Task Two', 4),
    ];

    const results = formatTasksForCLI(tasks);

    expect(results[0]!.slug.short).toBe('TEST-abcd');
    expect(results[1]!.slug.short).toBe('TEST-abce');
    expect(results[0]!.slug.short).not.toBe(results[1]!.slug.short);
  });

  it('preserves 3-char prefix for non-colliding tasks', () => {
    const uniqueId1 = 'abc00000000000000000000000';
    const uniqueId2 = 'def00000000000000000000000';
    const tasks = [
      makeCollidingTask(uniqueId1, 'Task One', 3),
      makeCollidingTask(uniqueId2, 'Task Two', 3),
    ];

    const results = formatTasksForCLI(tasks);

    expect(results[0]!.slug.short).toBe('TEST-abc');
    expect(results[1]!.slug.short).toBe('TEST-def');
  });

  it('returns empty array for empty input', () => {
    expect(formatTasksForCLI([])).toEqual([]);
  });
});

describe('formatTaskForCLI', () => {
  it('includes a nested state object with id, name, color, and isTerminal', () => {
    const result = formatTaskForCLI(mockTask);

    expect(result.state).toBeDefined();
    expect(result.state).toEqual({
      id: 'doing',
      name: 'Doing',
      color: '#3B82F6',
      isTerminal: false,
    });
  });

  it('state.name matches the task stateName', () => {
    const result = formatTaskForCLI(mockTask);
    expect(result.state?.name).toBe(mockTask.stateName);
  });

  it('state.id matches the task stateId', () => {
    const result = formatTaskForCLI(mockTask);
    expect(result.state?.id).toBe(mockTask.stateId);
  });

  it('state.isTerminal reflects the task isTerminal flag', () => {
    const terminalTask: TaskCache = { ...mockTask, isTerminal: true };
    const result = formatTaskForCLI(terminalTask);
    expect(result.state?.isTerminal).toBe(true);
  });

  it('still includes flat stateId and stateName for backward compatibility', () => {
    const result = formatTaskForCLI(mockTask);
    expect(result.stateId).toBe('doing');
    expect(result.stateName).toBe('Doing');
  });
});
