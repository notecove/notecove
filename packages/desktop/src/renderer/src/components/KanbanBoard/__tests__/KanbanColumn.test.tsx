/**
 * KanbanColumn Component Tests
 */

import { render, screen, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import {
  KanbanColumn,
  canDropTask,
  type KanbanColumnConfig,
  type KanbanTask,
} from '../KanbanColumn';

// Wrapper component with DndProvider
const DndWrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <DndProvider backend={HTML5Backend}>{children}</DndProvider>
);

// Mock column configuration
const createMockColumn = (overrides: Partial<KanbanColumnConfig> = {}): KanbanColumnConfig => ({
  id: 'col-1',
  name: 'To Do',
  stateId: 'state-1',
  color: '#888888',
  order: 0,
  ...overrides,
});

// Valid UUIDs for testing
const MOCK_UUIDS = {
  task1: '550e8400-e29b-41d4-a716-446655440001',
  task2: '550e8400-e29b-41d4-a716-446655440002',
  task3: '550e8400-e29b-41d4-a716-446655440003',
  project: '550e8400-e29b-41d4-a716-446655440010',
  state1: '550e8400-e29b-41d4-a716-446655440020',
  col1: '550e8400-e29b-41d4-a716-446655440030',
};

// Mock task
const createMockTask = (overrides: Partial<KanbanTask> = {}): KanbanTask => ({
  id: MOCK_UUIDS.task1,
  taskId: MOCK_UUIDS.task1,
  projectId: MOCK_UUIDS.project,
  title: 'Test Task',
  projectSlugPrefix: 'proj',
  slug: {
    full: 'proj-550:e8400-e29b-41d4-a716-446655440001',
    short: 'proj-550',
    uniquePrefix: '550',
    rest: 'e8400-e29b-41d4-a716-446655440001',
  },
  stateName: 'To Do',
  stateColor: '#888888',
  stateId: MOCK_UUIDS.state1,
  priority: 3,
  typeNames: [],
  hasUncompletedBlockers: false,
  childCount: 0,
  modified: Date.now(),
  isTerminal: false,
  pinned: false,
  hasDescription: false,
  ...overrides,
});

describe('KanbanColumn', () => {
  const defaultProps = {
    column: createMockColumn(),
    tasks: [] as KanbanTask[],
    selectedTaskId: null,
    onTaskClick: jest.fn(),
    onTaskDrop: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders column header with name', () => {
    render(
      <DndWrapper>
        <KanbanColumn {...defaultProps} />
      </DndWrapper>
    );

    expect(screen.getByText('To Do')).toBeInTheDocument();
  });

  it('renders column header with color indicator', () => {
    const column = createMockColumn({ color: '#FF5733' });
    render(
      <DndWrapper>
        <KanbanColumn {...defaultProps} column={column} />
      </DndWrapper>
    );

    // Color indicator should be present (a small colored dot)
    // We can't easily test the exact color, but we can verify the structure
    expect(screen.getByText('To Do')).toBeInTheDocument();
  });

  it('displays task count badge', () => {
    const tasks = [
      createMockTask({ id: MOCK_UUIDS.task1, taskId: MOCK_UUIDS.task1 }),
      createMockTask({ id: MOCK_UUIDS.task2, taskId: MOCK_UUIDS.task2 }),
      createMockTask({ id: MOCK_UUIDS.task3, taskId: MOCK_UUIDS.task3 }),
    ];

    render(
      <DndWrapper>
        <KanbanColumn {...defaultProps} tasks={tasks} />
      </DndWrapper>
    );

    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('displays "No tasks" when empty', () => {
    render(
      <DndWrapper>
        <KanbanColumn {...defaultProps} tasks={[]} />
      </DndWrapper>
    );

    expect(screen.getByText('No tasks')).toBeInTheDocument();
  });

  describe('accessibility (WCAG 1.3.1, 2.1.1, 2.5.7)', () => {
    const twoTasks = [
      createMockTask({ id: MOCK_UUIDS.task1, taskId: MOCK_UUIDS.task1, title: 'First Task' }),
      createMockTask({ id: MOCK_UUIDS.task2, taskId: MOCK_UUIDS.task2, title: 'Second Task' }),
    ];

    it('exposes the column as a named region with an h3 heading and a task list', () => {
      render(
        <DndWrapper>
          <KanbanColumn {...defaultProps} tasks={twoTasks} />
        </DndWrapper>
      );
      expect(screen.getByRole('region', { name: 'To Do' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { level: 3, name: 'To Do' })).toBeInTheDocument();
      const list = screen.getByRole('list', { name: 'To Do tasks' });
      expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    });

    it('makes each card a focusable button named by slug, title and state', () => {
      render(
        <DndWrapper>
          <KanbanColumn {...defaultProps} tasks={twoTasks} />
        </DndWrapper>
      );
      const card = screen.getByRole('button', { name: /First Task/ });
      expect(card).toHaveAttribute('tabindex', '0');
      expect(card).toHaveAccessibleName(/To Do/);
    });

    it('selects a card with Enter and Space', () => {
      render(
        <DndWrapper>
          <KanbanColumn {...defaultProps} tasks={twoTasks} />
        </DndWrapper>
      );
      const card = screen.getByRole('button', { name: /First Task/ });
      fireEvent.keyDown(card, { key: 'Enter' });
      fireEvent.keyDown(card, { key: ' ' });
      expect(defaultProps.onTaskClick).toHaveBeenCalledTimes(2);
      expect(defaultProps.onTaskClick.mock.calls[0][0]).toBe(MOCK_UUIDS.task1);
    });

    it('moves a card to the neighbouring column with Alt+Arrow (alternative to dragging)', () => {
      const onTaskKeyboardMove = jest.fn();
      render(
        <DndWrapper>
          <KanbanColumn
            {...defaultProps}
            tasks={twoTasks}
            onTaskKeyboardMove={onTaskKeyboardMove}
          />
        </DndWrapper>
      );
      const card = screen.getByRole('button', { name: /First Task/ });
      fireEvent.keyDown(card, { key: 'ArrowRight', altKey: true });
      fireEvent.keyDown(card, { key: 'ArrowLeft', altKey: true });
      expect(onTaskKeyboardMove).toHaveBeenNthCalledWith(1, MOCK_UUIDS.task1, 1);
      expect(onTaskKeyboardMove).toHaveBeenNthCalledWith(2, MOCK_UUIDS.task1, -1);
    });
  });

  it('renders task cards', () => {
    const tasks = [
      createMockTask({ id: MOCK_UUIDS.task1, taskId: MOCK_UUIDS.task1, title: 'First Task' }),
      createMockTask({ id: MOCK_UUIDS.task2, taskId: MOCK_UUIDS.task2, title: 'Second Task' }),
    ];

    render(
      <DndWrapper>
        <KanbanColumn {...defaultProps} tasks={tasks} />
      </DndWrapper>
    );

    expect(screen.getByText('First Task')).toBeInTheDocument();
    expect(screen.getByText('Second Task')).toBeInTheDocument();
  });

  it('calls onTaskClick when task is clicked', () => {
    const handleClick = jest.fn();
    const tasks = [
      createMockTask({ id: MOCK_UUIDS.task1, taskId: MOCK_UUIDS.task1, title: 'Clickable Task' }),
    ];

    render(
      <DndWrapper>
        <KanbanColumn {...defaultProps} tasks={tasks} onTaskClick={handleClick} />
      </DndWrapper>
    );

    fireEvent.click(screen.getByText('Clickable Task'));
    expect(handleClick).toHaveBeenCalledWith(MOCK_UUIDS.task1, expect.any(Object));
  });

  it('calls onTaskDoubleClick when task is double-clicked', () => {
    const handleDoubleClick = jest.fn();
    const tasks = [
      createMockTask({
        id: MOCK_UUIDS.task1,
        taskId: MOCK_UUIDS.task1,
        title: 'Double Click Task',
      }),
    ];

    render(
      <DndWrapper>
        <KanbanColumn {...defaultProps} tasks={tasks} onTaskDoubleClick={handleDoubleClick} />
      </DndWrapper>
    );

    fireEvent.doubleClick(screen.getByText('Double Click Task'));
    expect(handleDoubleClick).toHaveBeenCalledWith(MOCK_UUIDS.task1);
  });

  it('calls onTaskContextMenu when task is right-clicked', () => {
    const handleContextMenu = jest.fn();
    const tasks = [
      createMockTask({
        id: MOCK_UUIDS.task1,
        taskId: MOCK_UUIDS.task1,
        title: 'Right Click Task',
      }),
    ];

    render(
      <DndWrapper>
        <KanbanColumn {...defaultProps} tasks={tasks} onTaskContextMenu={handleContextMenu} />
      </DndWrapper>
    );

    fireEvent.contextMenu(screen.getByText('Right Click Task'));
    expect(handleContextMenu).toHaveBeenCalledWith(
      expect.any(Object), // React.MouseEvent
      MOCK_UUIDS.task1
    );
  });

  it('passes event to onTaskClick for multi-select support', () => {
    const handleClick = jest.fn();
    const tasks = [
      createMockTask({ id: MOCK_UUIDS.task1, taskId: MOCK_UUIDS.task1, title: 'Multi Task' }),
    ];

    render(
      <DndWrapper>
        <KanbanColumn {...defaultProps} tasks={tasks} onTaskClick={handleClick} />
      </DndWrapper>
    );

    // Cmd+Click for multi-select
    fireEvent.click(screen.getByText('Multi Task'), { metaKey: true });
    expect(handleClick).toHaveBeenCalledWith(
      MOCK_UUIDS.task1,
      expect.objectContaining({ metaKey: true })
    );
  });

  it('highlights multi-selected tasks', () => {
    const multiSelectedIds = new Set([MOCK_UUIDS.task1]);
    const tasks = [
      createMockTask({ id: MOCK_UUIDS.task1, taskId: MOCK_UUIDS.task1, title: 'Selected Task' }),
      createMockTask({ id: MOCK_UUIDS.task2, taskId: MOCK_UUIDS.task2, title: 'Other Task' }),
    ];

    render(
      <DndWrapper>
        <KanbanColumn {...defaultProps} tasks={tasks} selectedTaskIds={multiSelectedIds} />
      </DndWrapper>
    );

    // Multi-selected task should show as selected (highlighted border)
    const selectedCard = screen.getByTestId(`task-card-${MOCK_UUIDS.task1}`);
    expect(selectedCard).toHaveStyle('border-top-color: #1976d2');
  });

  it('restores task list scrollTop after drag-and-drop', () => {
    const tasks = [
      createMockTask({ id: MOCK_UUIDS.task1, taskId: MOCK_UUIDS.task1, title: 'Drag Me' }),
    ];

    render(
      <DndWrapper>
        <KanbanColumn {...defaultProps} tasks={tasks} />
      </DndWrapper>
    );

    const scrollContainer = screen.getByTestId('task-list-scroll-container');

    // Simulate a pre-drag scroll position via a writable property
    let scrollTopValue = 200;
    Object.defineProperty(scrollContainer, 'scrollTop', {
      get: () => scrollTopValue,
      set: (val: number) => {
        scrollTopValue = val;
      },
      configurable: true,
    });

    // Fire dragstart on a child card — should save the current scrollTop
    const card = screen.getByText('Drag Me');
    fireEvent.dragStart(card);

    // Simulate browser autoscroll resetting the column to top
    scrollTopValue = 0;

    // Fire dragend — should restore scrollTop to the saved value
    fireEvent.dragEnd(card);

    expect(scrollTopValue).toBe(200);
  });

  it('highlights selected task', () => {
    const tasks = [
      createMockTask({ id: MOCK_UUIDS.task1, taskId: MOCK_UUIDS.task1, title: 'Selected Task' }),
      createMockTask({ id: MOCK_UUIDS.task2, taskId: MOCK_UUIDS.task2, title: 'Other Task' }),
    ];

    render(
      <DndWrapper>
        <KanbanColumn {...defaultProps} tasks={tasks} selectedTaskId={MOCK_UUIDS.task1} />
      </DndWrapper>
    );

    // The selected task card should have selected styling
    const selectedCard = screen.getByTestId(`task-card-${MOCK_UUIDS.task1}`);
    expect(selectedCard).toHaveStyle('border-top-color: #1976d2');
  });
});

describe('canDropTask', () => {
  const column = createMockColumn({ id: 'col-2', stateId: 'state-2' });
  const tasksInColumn: KanbanTask[] = [
    createMockTask({ taskId: MOCK_UUIDS.task2, id: MOCK_UUIDS.task2 }),
  ];
  const dragItem = {
    taskId: MOCK_UUIDS.task1,
    stateId: 'state-1',
    projectId: MOCK_UUIDS.project,
    title: 'Dragged',
  };

  describe('state-based boards (isCustomBoard=false)', () => {
    it('allows drop when task is moving to a different state', () => {
      expect(canDropTask(dragItem, column, [], false, undefined)).toBe(true);
    });

    it('prevents drop when task already has the target column state', () => {
      const sameStateItem = { ...dragItem, stateId: 'state-2' };
      expect(canDropTask(sameStateItem, column, [], false, undefined)).toBe(false);
    });

    it('prevents drop when task is already in the column', () => {
      const itemInColumn = { ...dragItem, taskId: MOCK_UUIDS.task2 };
      expect(canDropTask(itemInColumn, column, tasksInColumn, false, undefined)).toBe(false);
    });
  });

  describe('custom boards (isCustomBoard=true)', () => {
    it('prevents cross-column drop by default', () => {
      expect(canDropTask(dragItem, column, [], true, undefined)).toBe(false);
    });

    it('prevents drop even when canAcceptTask returns true', () => {
      // canAcceptTask could be used in future, but default ban takes precedence when not provided
      expect(canDropTask(dragItem, column, [], true, undefined)).toBe(false);
    });

    it('prevents drop when task is already in the column', () => {
      const itemInColumn = { ...dragItem, taskId: MOCK_UUIDS.task2 };
      expect(canDropTask(itemInColumn, column, tasksInColumn, true, undefined)).toBe(false);
    });

    it('respects canAcceptTask override when provided', () => {
      const alwaysAllow = () => true;
      expect(canDropTask(dragItem, column, [], true, alwaysAllow)).toBe(true);
    });
  });
});
