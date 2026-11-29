/**
 * TaskDetailMetadata Tests
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { TaskDetailMetadata } from '../TaskDetailMetadata';
import type {
  TaskCache,
  StateConfig,
  TypeConfig,
  TaskFieldVisibilityConfig,
} from '../../../types/electron';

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

const mockStates: StateConfig[] = [
  { id: 'state-1', name: 'In Progress', color: '#0000ff', order: 0, isTerminal: false },
  { id: 'state-2', name: 'Done', color: '#00ff00', order: 1, isTerminal: true },
  { id: 'state-3', name: 'Backlog', color: '#888888', order: 2, isTerminal: false },
];

const mockTypes: TypeConfig[] = [
  { id: 'type-1', name: 'Bug', icon: '🐛', order: 0 },
  { id: 'type-2', name: 'Feature', icon: '✨', order: 1 },
  { id: 'type-3', name: 'Chore', order: 2 },
];

describe('TaskDetailMetadata', () => {
  it('renders state selector with current state selected', () => {
    render(
      <TaskDetailMetadata
        task={mockTask}
        states={mockStates}
        types={mockTypes}
        onUpdate={jest.fn()}
      />
    );

    // The state name should appear (might be multiple due to badge + select)
    const stateTexts = screen.getAllByText('In Progress');
    expect(stateTexts.length).toBeGreaterThan(0);
  });

  it('renders type selector with current type selected', () => {
    render(
      <TaskDetailMetadata
        task={mockTask}
        states={mockStates}
        types={mockTypes}
        onUpdate={jest.fn()}
      />
    );

    expect(screen.getByText('Bug')).toBeInTheDocument();
  });

  it('renders all priority options', () => {
    render(
      <TaskDetailMetadata
        task={mockTask}
        states={mockStates}
        types={mockTypes}
        onUpdate={jest.fn()}
      />
    );

    expect(screen.getByText('Lowest')).toBeInTheDocument();
    expect(screen.getByText('Low')).toBeInTheDocument();
    expect(screen.getByText('Medium')).toBeInTheDocument();
    expect(screen.getByText('High')).toBeInTheDocument();
    expect(screen.getByText('Highest')).toBeInTheDocument();
  });

  it('highlights current priority', () => {
    render(
      <TaskDetailMetadata
        task={mockTask}
        states={mockStates}
        types={mockTypes}
        onUpdate={jest.fn()}
      />
    );

    // Priority 3 (Medium) should be pressed - use getAllByRole and find the one with aria-pressed
    const priorityButtons = screen.getAllByRole('button', { name: /Set priority to/i });
    const mediumButton = priorityButtons.find((btn) =>
      btn.getAttribute('aria-label')?.includes('Medium')
    );
    expect(mediumButton).toHaveAttribute('aria-pressed', 'true');
  });

  it('calls onUpdate when priority clicked', async () => {
    const onUpdate = jest.fn().mockResolvedValue(undefined);
    render(
      <TaskDetailMetadata
        task={mockTask}
        states={mockStates}
        types={mockTypes}
        onUpdate={onUpdate}
      />
    );

    // Get all priority buttons and find the High one (priority 2 = "High")
    const priorityButtons = screen.getAllByRole('button', { name: /Set priority to/i });
    const highButton = priorityButtons.find(
      (btn) =>
        btn.getAttribute('aria-label')?.includes('High') &&
        !btn.getAttribute('aria-label')?.includes('Highest')
    );
    expect(highButton).toBeDefined();
    fireEvent.click(highButton!);

    await waitFor(() => {
      expect(onUpdate).toHaveBeenCalledWith({ priority: 2 });
    });
  });

  it('renders current state badge', () => {
    render(
      <TaskDetailMetadata
        task={mockTask}
        states={mockStates}
        types={mockTypes}
        onUpdate={jest.fn()}
      />
    );

    // State name badge should be visible
    const stateBadges = screen.getAllByText('In Progress');
    expect(stateBadges.length).toBeGreaterThan(0);
  });

  it('shows (completed) for terminal state', () => {
    const terminalTask = {
      ...mockTask,
      stateId: 'state-2',
      stateName: 'Done',
      isTerminal: true,
    };

    render(
      <TaskDetailMetadata
        task={terminalTask}
        states={mockStates}
        types={mockTypes}
        onUpdate={jest.fn()}
      />
    );

    expect(screen.getByText(/completed/i)).toBeInTheDocument();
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

    it('shows type selector when typeBadge=true', () => {
      render(
        <TaskDetailMetadata
          task={mockTask}
          states={mockStates}
          types={mockTypes}
          onUpdate={jest.fn()}
          fieldVisibility={allOn}
        />
      );
      expect(screen.getByText('Bug')).toBeInTheDocument();
    });

    it('hides type selector when typeBadge=false', () => {
      render(
        <TaskDetailMetadata
          task={mockTask}
          states={mockStates}
          types={mockTypes}
          onUpdate={jest.fn()}
          fieldVisibility={{ ...allOn, typeBadge: false }}
        />
      );
      expect(screen.queryByText('Bug')).not.toBeInTheDocument();
    });

    it('shows priority selector when priority=true', () => {
      render(
        <TaskDetailMetadata
          task={mockTask}
          states={mockStates}
          types={mockTypes}
          onUpdate={jest.fn()}
          fieldVisibility={allOn}
        />
      );
      expect(screen.getByText('Medium')).toBeInTheDocument();
    });

    it('hides priority selector when priority=false', () => {
      render(
        <TaskDetailMetadata
          task={mockTask}
          states={mockStates}
          types={mockTypes}
          onUpdate={jest.fn()}
          fieldVisibility={{ ...allOn, priority: false }}
        />
      );
      expect(screen.queryByText('Medium')).not.toBeInTheDocument();
    });

    it('shows assignee field when assignee=true and task has assigneeId', () => {
      render(
        <TaskDetailMetadata
          task={{ ...mockTask, assigneeId: '@drew' }}
          states={mockStates}
          types={mockTypes}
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
          states={mockStates}
          types={mockTypes}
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
          states={mockStates}
          types={mockTypes}
          onUpdate={onUpdate}
          fieldVisibility={{ ...allOn, assignee: true }}
        />
      );
      const input = screen.getByLabelText(/assignee/i);
      fireEvent.change(input, { target: { value: 'claude' } });
      fireEvent.blur(input);
      expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ assigneeId: 'claude' }));
    });

    describe('WCAG D-05: keyboard accessibility for priority buttons', () => {
      it('priority buttons should respond to Enter key (calls onUpdate)', async () => {
        const onUpdate = jest.fn().mockResolvedValue(undefined);
        render(
          <TaskDetailMetadata
            task={mockTask}
            states={mockStates}
            types={mockTypes}
            onUpdate={onUpdate}
            fieldVisibility={allOn}
          />
        );
        const priorityButtons = screen.getAllByRole('button', { name: /Set priority to/i });
        const highButton = priorityButtons.find(
          (btn) =>
            btn.getAttribute('aria-label')?.includes('High') &&
            !btn.getAttribute('aria-label')?.includes('Highest')
        );
        expect(highButton).toBeDefined();
        fireEvent.keyDown(highButton!, { key: 'Enter' });
        await waitFor(() => {
          expect(onUpdate).toHaveBeenCalledWith({ priority: 2 });
        });
      });

      it('priority buttons should have tabIndex={0}', () => {
        render(
          <TaskDetailMetadata
            task={mockTask}
            states={mockStates}
            types={mockTypes}
            onUpdate={jest.fn()}
            fieldVisibility={allOn}
          />
        );
        const priorityButtons = screen.getAllByRole('button', { name: /Set priority to/i });
        priorityButtons.forEach((btn) => {
          expect(btn).toHaveAttribute('tabindex', '0');
        });
      });
    });
  });
});
