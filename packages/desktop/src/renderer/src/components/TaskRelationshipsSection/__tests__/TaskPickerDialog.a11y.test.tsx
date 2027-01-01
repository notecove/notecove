/**
 * Accessibility test for TaskPickerDialog's TaskPickerItem (axe "list" rule,
 * WCAG 1.3.1): List directly contained a bare ListItemButton (renders as a
 * <div>) instead of only <li> children.
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { TaskPickerDialog } from '../TaskPickerDialog';
import { expectNoA11yViolations } from '../../../__tests__/a11y-test-utils';
import type { TaskCache } from '../../../types/electron';

jest.mock('../../../hooks/useTasks', () => ({
  useSearchTasks: jest.fn(() => ({ tasks: [], loading: false })),
  useProjectTasks: jest.fn(() => ({ tasks: mockProjectTasks, loading: false })),
}));

function makeTask(overrides: Partial<TaskCache>): TaskCache {
  return {
    id: 'task-1',
    title: 'Fix the bug',
    sdId: 'sd-1',
    folderId: null,
    created: Date.now(),
    modified: Date.now(),
    deleted: false,
    pinned: false,
    projectId: 'project-1',
    stateId: 'state-1',
    priority: 3,
    typeId: null,
    typeIds: [],
    parentTaskId: null,
    position: null,
    listPosition: null,
    folderListPosition: null,
    contentPreview: '',
    stateName: 'Doing',
    stateColor: '#0088ff',
    isTerminal: false,
    typeNames: [],
    childCount: 0,
    hasGrandchildren: false,
    hasGreatGrandchildren: false,
    hasUncompletedBlockers: false,
    blockerCount: 0,
    discoveredFromCount: 0,
    commentCount: 0,
    projectSlugPrefix: 'NOTE',
    assigneeId: null,
    slug: { full: 'NOTE-1', short: 'NOTE-1', uniquePrefix: 'NOTE-1', rest: '' },
    ...overrides,
  };
}

let mockProjectTasks: TaskCache[] = [];

describe('TaskPickerDialog accessibility', () => {
  beforeEach(() => {
    mockProjectTasks = [
      makeTask({
        id: 'task-1',
        title: 'Fix the bug',
        slug: { ...makeTask({}).slug, short: 'NOTE-1' },
      }),
      makeTask({
        id: 'task-2',
        title: 'Write the docs',
        slug: { ...makeTask({}).slug, short: 'NOTE-2' },
      }),
    ];
  });

  it('has no axe violations when the task list is shown', async () => {
    // MUI's Dialog renders via a React Portal to document.body, not into RTL's
    // default container, so the scan target must be baseElement.
    const { baseElement } = render(
      <TaskPickerDialog open projectId="project-1" onSelect={jest.fn()} onClose={jest.fn()} />
    );

    expect(await screen.findByText('Fix the bug')).toBeInTheDocument();
    expect(screen.getByText('Write the docs')).toBeInTheDocument();

    await expectNoA11yViolations(baseElement);
  });
});
