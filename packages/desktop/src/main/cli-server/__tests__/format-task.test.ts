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

import { formatTaskForCLI } from '../cli-server';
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
  projectSlugPrefix: 'TEST',
};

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
