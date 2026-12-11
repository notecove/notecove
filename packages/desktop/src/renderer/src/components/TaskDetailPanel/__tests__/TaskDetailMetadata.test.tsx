/**
 * TaskDetailMetadata Tests
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { TaskDetailMetadata } from '../TaskDetailMetadata';
import type { TaskCache, TaskFieldVisibilityConfig } from '../../../types/electron';

const mockTask: TaskCache = {
  id: '12345678-1234-1234-1234-123456789012',
  title: 'Test Task',
  sdId: 'sd-1',
  folderId: 'folder-1',
  created: 1704067200000,
  modified: 1704153600000,
  deleted: false,
  pinned: false,
  projectId: 'project-1',
  stateId: 'state-1',
  priority: 3,
  typeId: 'type-1',
  typeIds: ['type-1'],
  parentTaskId: null,
  position: null,
  listPosition: null,
  folderListPosition: null,
  contentPreview: 'Test content preview',
  stateName: 'In Progress',
  stateColor: '#0000ff',
  isTerminal: false,
  typeNames: ['Bug'],
  childCount: 0,
  hasGrandchildren: false,
  hasGreatGrandchildren: false,
  hasUncompletedBlockers: false,
  blockerCount: 0,
  discoveredFromCount: 0,
  commentCount: 0,
  projectSlugPrefix: 'TEST',
  assigneeId: null,
  slug: {
    full: 'TEST-123:45678-1234-1234-1234-123456789012',
    short: 'TEST-123',
    uniquePrefix: '123',
    rest: '45678-1234-1234-1234-123456789012',
  },
};

describe('TaskDetailMetadata', () => {
  describe('scope (gh#125): only Assignee remains', () => {
    it('does not render State/Type/Priority controls', () => {
      render(<TaskDetailMetadata task={mockTask} onUpdate={jest.fn()} />);

      expect(screen.queryByLabelText('State')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Type')).not.toBeInTheDocument();
      expect(screen.queryByText('Medium')).not.toBeInTheDocument();
      expect(screen.queryAllByRole('button', { name: /Set priority to/i })).toHaveLength(0);
    });

    it('does not render the duplicative current-state badge', () => {
      render(<TaskDetailMetadata task={mockTask} onUpdate={jest.fn()} />);

      expect(screen.queryByText('In Progress')).not.toBeInTheDocument();
    });
  });

  describe('fieldVisibility', () => {
    const allOn: Required<TaskFieldVisibilityConfig> = {
      slug: true,
      typeBadge: true,
      tags: true,
      folderPath: true,
      priority: true,
      modifiedTime: true,
      relationships: true,
      assignee: true,
      discussion: true,
    };

    it('shows assignee field when assignee=true and task has assigneeId', () => {
      render(
        <TaskDetailMetadata
          task={{ ...mockTask, assigneeId: '@drew' }}
          onUpdate={jest.fn()}
          fieldVisibility={{ ...allOn, assignee: true }}
        />
      );
      expect(screen.getByDisplayValue('@drew')).toBeInTheDocument();
    });

    it('hides assignee field when assignee=false', () => {
      render(
        <TaskDetailMetadata
          task={{ ...mockTask, assigneeId: '@drew' }}
          onUpdate={jest.fn()}
          fieldVisibility={{ ...allOn, assignee: false }}
        />
      );
      expect(screen.queryByDisplayValue('@drew')).not.toBeInTheDocument();
    });

    it('calls onUpdate with assigneeId when assignee input changes', async () => {
      const onUpdate = jest.fn().mockResolvedValue(undefined);
      render(
        <TaskDetailMetadata
          task={{ ...mockTask, assigneeId: '' }}
          onUpdate={onUpdate}
          fieldVisibility={{ ...allOn, assignee: true }}
        />
      );
      const input = screen.getByLabelText(/assignee/i);
      fireEvent.change(input, { target: { value: 'claude' } });
      fireEvent.blur(input);
      expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ assigneeId: 'claude' }));
    });
  });
});
