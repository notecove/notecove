/**
 * TaskDetailMetadata Tests
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { TaskDetailMetadata } from '../TaskDetailMetadata';
import type { TaskCache, StateConfig, TypeConfig } from '../../../types/electron';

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
  color: 'red',
  parentTaskId: null,
  contentPreview: 'Test content preview',
  stateName: 'In Progress',
  stateColor: '#0000ff',
  isTerminal: false,
  typeName: 'Bug',
  childCount: 0,
  hasUncompletedBlockers: false,
  projectSlugPrefix: 'TEST',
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
  it('renders task title', () => {
    render(
      <TaskDetailMetadata
        task={mockTask}
        states={mockStates}
        types={mockTypes}
        onUpdate={jest.fn()}
      />
    );

    // Title is now in an editable input field
    expect(screen.getByDisplayValue('Test Task')).toBeInTheDocument();
  });

  it('renders "Untitled Task" placeholder for empty title', () => {
    const taskWithoutTitle = { ...mockTask, title: '' };
    render(
      <TaskDetailMetadata
        task={taskWithoutTitle}
        states={mockStates}
        types={mockTypes}
        onUpdate={jest.fn()}
      />
    );

    // Empty title shows placeholder
    expect(screen.getByPlaceholderText('Untitled Task')).toBeInTheDocument();
  });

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

    // Get all priority buttons and find the High one
    const priorityButtons = screen.getAllByRole('button', { name: /Set priority to/i });
    const highButton = priorityButtons.find(
      (btn) =>
        btn.getAttribute('aria-label')?.includes('High') &&
        !btn.getAttribute('aria-label')?.includes('Highest')
    );
    expect(highButton).toBeDefined();
    fireEvent.click(highButton!);

    await waitFor(() => {
      expect(onUpdate).toHaveBeenCalledWith({ priority: 4 });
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

  it('renders color swatch when task has color', () => {
    render(
      <TaskDetailMetadata
        task={mockTask}
        states={mockStates}
        types={mockTypes}
        onUpdate={jest.fn()}
      />
    );

    // Should show the color label
    expect(screen.getByText('Color')).toBeInTheDocument();
  });

  it('renders "No color" when task has no color', () => {
    const taskWithoutColor = { ...mockTask, color: null };
    render(
      <TaskDetailMetadata
        task={taskWithoutColor}
        states={mockStates}
        types={mockTypes}
        onUpdate={jest.fn()}
      />
    );

    expect(screen.getByText('No color')).toBeInTheDocument();
  });
});
