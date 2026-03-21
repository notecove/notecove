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
};

// Crockford Base32 IDs that share the first 3 chars ('abc') to exercise collision handling
const COLLIDING_ID_1 = 'abcd0000000000000000000000'; // 4th char: 'd'
const COLLIDING_ID_2 = 'abce0000000000000000000000'; // 4th char: 'e'

const makeCollidingTask = (id: string, title: string): TaskCache => ({
  ...mockTask,
  id,
  title,
  projectSlugPrefix: 'TEST',
});

describe('formatTasksForCLI', () => {
  it('gives distinct slug.short to two tasks that share a 3-char prefix', () => {
    // BUG: formatTaskForCLI hardcodes prefixLength=3, so both tasks get slug.short = "TEST-abc"
    // FIX: formatTasksForCLI computes the minimum unique prefix across all project task IDs
    const tasks = [
      makeCollidingTask(COLLIDING_ID_1, 'Task One'),
      makeCollidingTask(COLLIDING_ID_2, 'Task Two'),
    ];
    const allProjectTaskIds = [COLLIDING_ID_1, COLLIDING_ID_2];

    const results = formatTasksForCLI(tasks, allProjectTaskIds);

    expect(results[0]!.slug.short).toBe('TEST-abcd');
    expect(results[1]!.slug.short).toBe('TEST-abce');
    expect(results[0]!.slug.short).not.toBe(results[1]!.slug.short);
  });

  it('still uses 3-char prefix when all tasks are already unique at 3 chars', () => {
    const uniqueId1 = 'abc00000000000000000000000';
    const uniqueId2 = 'def00000000000000000000000';
    const tasks = [
      makeCollidingTask(uniqueId1, 'Task One'),
      makeCollidingTask(uniqueId2, 'Task Two'),
    ];
    const allProjectTaskIds = [uniqueId1, uniqueId2];

    const results = formatTasksForCLI(tasks, allProjectTaskIds);

    expect(results[0]!.slug.short).toBe('TEST-abc');
    expect(results[1]!.slug.short).toBe('TEST-def');
  });

  it('returns empty array for empty input', () => {
    expect(formatTasksForCLI([], [])).toEqual([]);
  });

  it('computes prefix from allProjectTaskIds not just the tasks subset', () => {
    // Only task 1 is in the result set, but task 2 exists in the project.
    // The prefix must be computed against all project IDs to ensure uniqueness.
    const tasks = [makeCollidingTask(COLLIDING_ID_1, 'Task One')];
    const allProjectTaskIds = [COLLIDING_ID_1, COLLIDING_ID_2];

    const results = formatTasksForCLI(tasks, allProjectTaskIds);

    // Even though only task 1 is returned, its prefix must be 4 chars
    // to distinguish it from task 2 which exists in the project
    expect(results[0]!.slug.short).toBe('TEST-abcd');
    expect(results[0]!.slug.uniquePrefix).toBe('abcd');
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
