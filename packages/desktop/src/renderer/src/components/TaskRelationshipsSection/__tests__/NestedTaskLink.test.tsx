/**
 * NestedTaskLink Component Tests
 *
 * Verifies that NestedTaskLink subscribes to live updates for its children.
 * Specifically tests the fix for: grandchild tasks not live-updating in the task child tree.
 */

import '@testing-library/jest-dom';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { NestedTaskLink } from '../NestedTaskLink';
import type { TaskCache } from '../../../types/electron';
import { getEmojiRegistry } from '@notecove/shared';

beforeAll(() => {
  const registry = getEmojiRegistry();
  if (!registry.get('smile')) {
    registry.register({
      shortcode: 'smile',
      unicode: '😊',
      category: 'smileys',
      tags: [],
      name: 'Smile',
    });
  }
});

// Valid 22-char compact UUIDs
const TASK_ID = 'aDjw5qmHQxaPJwGqLJsqMw';
const CHILD_1_ID = 'bEkx6rnIRyaPKxHrMKtrNx';
const CHILD_2_ID = 'cFlz7soJSzaQLyIsMltuOy';

type TaskUpdatedPayload = { task: TaskCache; projectId: string; updates?: unknown };
type TaskStateChangedPayload = { task: TaskCache; projectId: string; newStateId: string };
type TaskDeletedPayload = { taskId: string };

function createMockTask(id: string, overrides: Partial<TaskCache> = {}): TaskCache {
  const uniquePrefix = id.slice(0, 3);
  const rest = id.slice(3);
  return {
    id,
    title: `Task ${id.slice(0, 4)}`,
    sdId: 'sd-1',
    folderId: 'folder-1',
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
    stateName: 'Todo',
    stateColor: '#6B7280',
    isTerminal: false,
    typeNames: [],
    childCount: 0,
    hasGrandchildren: false,
    hasGreatGrandchildren: false,
    hasUncompletedBlockers: false,
    blockerCount: 0,
    discoveredFromCount: 0,
    commentCount: 0,
    assigneeId: null,
    projectSlugPrefix: 'PROJ',
    slug: {
      full: `PROJ-${uniquePrefix}:${rest}`,
      short: `PROJ-${uniquePrefix}`,
      uniquePrefix,
      rest,
    },
    ...overrides,
  };
}

describe('NestedTaskLink', () => {
  let mockGetChildren: jest.Mock;
  let mockOnCreated: jest.Mock;
  let mockOnUpdated: jest.Mock;
  let mockOnStateChanged: jest.Mock;
  let mockOnDeleted: jest.Mock;
  let capturedOnUpdated: ((payload: TaskUpdatedPayload) => void) | null;
  let capturedOnStateChanged: ((payload: TaskStateChangedPayload) => void) | null;
  let capturedOnDeleted: ((payload: TaskDeletedPayload) => void) | null;
  const mockCleanup = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    capturedOnUpdated = null;
    capturedOnStateChanged = null;
    capturedOnDeleted = null;

    mockGetChildren = jest.fn().mockResolvedValue([]);
    mockOnCreated = jest.fn().mockReturnValue(mockCleanup);
    mockOnUpdated = jest.fn().mockImplementation((cb: (payload: TaskUpdatedPayload) => void) => {
      capturedOnUpdated = cb;
      return mockCleanup;
    });
    mockOnStateChanged = jest
      .fn()
      .mockImplementation((cb: (payload: TaskStateChangedPayload) => void) => {
        capturedOnStateChanged = cb;
        return mockCleanup;
      });
    mockOnDeleted = jest.fn().mockImplementation((cb: (payload: TaskDeletedPayload) => void) => {
      capturedOnDeleted = cb;
      return mockCleanup;
    });

    Object.defineProperty(window, 'electronAPI', {
      value: {
        task: {
          getChildren: mockGetChildren,
          onCreated: mockOnCreated,
          onUpdated: mockOnUpdated,
          onSynced: jest.fn().mockReturnValue(jest.fn()),
          onStateChanged: mockOnStateChanged,
          onDeleted: mockOnDeleted,
        },
      },
      writable: true,
      configurable: true,
    });
  });

  it('does not fetch children when not expanded', () => {
    const task = createMockTask(TASK_ID, { childCount: 1 });
    render(<NestedTaskLink task={task} />);
    expect(mockGetChildren).not.toHaveBeenCalled();
  });

  it('fetches children when expanded', async () => {
    const child = createMockTask(CHILD_1_ID, { parentTaskId: TASK_ID, title: 'Child Task' });
    mockGetChildren.mockResolvedValue([child]);

    const task = createMockTask(TASK_ID, { childCount: 1 });
    render(<NestedTaskLink task={task} />);

    fireEvent.click(screen.getAllByRole('button')[0]!);

    await waitFor(() => {
      expect(mockGetChildren).toHaveBeenCalledWith(TASK_ID);
      expect(screen.getByText('Child Task')).toBeInTheDocument();
    });
  });

  it('subscribes to task:updated after expanding', async () => {
    const child = createMockTask(CHILD_1_ID, { parentTaskId: TASK_ID, title: 'Child Task' });
    mockGetChildren.mockResolvedValue([child]);

    const task = createMockTask(TASK_ID, { childCount: 1 });
    render(<NestedTaskLink task={task} />);

    fireEvent.click(screen.getAllByRole('button')[0]!);

    await waitFor(() => expect(screen.getByText('Child Task')).toBeInTheDocument());

    expect(mockOnUpdated).toHaveBeenCalled();
    expect(capturedOnUpdated).not.toBeNull();
  });

  it('live-updates a child task title when task:updated fires', async () => {
    const child = createMockTask(CHILD_1_ID, { parentTaskId: TASK_ID, title: 'Original Title' });
    mockGetChildren.mockResolvedValue([child]);

    const task = createMockTask(TASK_ID, { childCount: 1 });
    render(<NestedTaskLink task={task} />);

    fireEvent.click(screen.getAllByRole('button')[0]!);
    await waitFor(() => expect(screen.getByText('Original Title')).toBeInTheDocument());

    expect(capturedOnUpdated).not.toBeNull();

    const updatedChild = createMockTask(CHILD_1_ID, {
      parentTaskId: TASK_ID,
      title: 'Updated Title',
    });
    act(() => {
      capturedOnUpdated!({ task: updatedChild, projectId: 'project-1' });
    });

    await waitFor(() => {
      expect(screen.getByText('Updated Title')).toBeInTheDocument();
      expect(screen.queryByText('Original Title')).not.toBeInTheDocument();
    });
  });

  it('removes a child task when task:deleted fires', async () => {
    const child = createMockTask(CHILD_1_ID, { parentTaskId: TASK_ID, title: 'Child To Delete' });
    mockGetChildren.mockResolvedValue([child]);

    const task = createMockTask(TASK_ID, { childCount: 1 });
    render(<NestedTaskLink task={task} />);

    fireEvent.click(screen.getAllByRole('button')[0]!);
    await waitFor(() => expect(screen.getByText('Child To Delete')).toBeInTheDocument());

    expect(capturedOnDeleted).not.toBeNull();

    act(() => {
      capturedOnDeleted!({ taskId: CHILD_1_ID });
    });

    await waitFor(() => {
      expect(screen.queryByText('Child To Delete')).not.toBeInTheDocument();
    });
  });

  it('adds a new child when task:updated fires with matching parentTaskId', async () => {
    const existingChild = createMockTask(CHILD_1_ID, {
      parentTaskId: TASK_ID,
      title: 'Existing Child',
    });
    mockGetChildren.mockResolvedValue([existingChild]);

    const task = createMockTask(TASK_ID, { childCount: 2 });
    render(<NestedTaskLink task={task} />);

    fireEvent.click(screen.getAllByRole('button')[0]!);
    await waitFor(() => expect(screen.getByText('Existing Child')).toBeInTheDocument());

    expect(capturedOnUpdated).not.toBeNull();

    const newChild = createMockTask(CHILD_2_ID, {
      parentTaskId: TASK_ID,
      title: 'New Child',
    });
    act(() => {
      capturedOnUpdated!({ task: newChild, projectId: 'project-1' });
    });

    await waitFor(() => {
      expect(screen.getByText('New Child')).toBeInTheDocument();
    });
  });

  it('live-updates a child task state when task:stateChanged fires', async () => {
    const child = createMockTask(CHILD_1_ID, {
      parentTaskId: TASK_ID,
      title: 'State Test Child',
      isTerminal: false,
    });
    mockGetChildren.mockResolvedValue([child]);

    const task = createMockTask(TASK_ID, { childCount: 1 });
    render(<NestedTaskLink task={task} />);

    fireEvent.click(screen.getAllByRole('button')[0]!);
    await waitFor(() => expect(screen.getByText('State Test Child')).toBeInTheDocument());

    expect(capturedOnStateChanged).not.toBeNull();

    // Simulate state changing to a terminal state (shows "Done" chip)
    const completedChild = createMockTask(CHILD_1_ID, {
      parentTaskId: TASK_ID,
      title: 'State Test Child',
      isTerminal: true,
      stateColor: '#22C55E',
      stateName: 'Done',
    });
    act(() => {
      capturedOnStateChanged!({
        task: completedChild,
        projectId: 'project-1',
        newStateId: 'done-state',
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Done')).toBeInTheDocument();
    });
  });

  it('cleans up subscriptions when unmounted', async () => {
    const child = createMockTask(CHILD_1_ID, { parentTaskId: TASK_ID, title: 'Child Task' });
    mockGetChildren.mockResolvedValue([child]);

    const task = createMockTask(TASK_ID, { childCount: 1 });
    const { unmount } = render(<NestedTaskLink task={task} />);

    fireEvent.click(screen.getAllByRole('button')[0]!);
    await waitFor(() => expect(mockOnUpdated).toHaveBeenCalled());

    unmount();
    expect(mockCleanup).toHaveBeenCalled();
  });
});
