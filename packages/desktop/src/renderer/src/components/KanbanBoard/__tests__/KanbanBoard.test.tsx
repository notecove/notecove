/**
 * KanbanBoard Component Tests
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { KanbanBoard } from '../KanbanBoard';
import type { KanbanColumnConfig } from '../KanbanColumn';
import type { TaskCache } from '../../../types/electron';

// Wrapper component with DndProvider
const DndWrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <DndProvider backend={HTML5Backend}>{children}</DndProvider>
);

// Valid UUIDs for testing
const MOCK_UUIDS = {
  board: '550e8400-e29b-41d4-a716-446655440000',
  task1: '550e8400-e29b-41d4-a716-446655440001',
  task2: '550e8400-e29b-41d4-a716-446655440002',
  task3: '550e8400-e29b-41d4-a716-446655440003',
  project: '550e8400-e29b-41d4-a716-446655440010',
  state1: '550e8400-e29b-41d4-a716-446655440020',
  state2: '550e8400-e29b-41d4-a716-446655440021',
  state3: '550e8400-e29b-41d4-a716-446655440022',
  col1: '550e8400-e29b-41d4-a716-446655440030',
  col2: '550e8400-e29b-41d4-a716-446655440031',
  col3: '550e8400-e29b-41d4-a716-446655440032',
};

// Mock board configuration
const createMockBoard = (
  overrides: Partial<{
    id: string;
    name: string;
    boardType: 'state-based' | 'custom';
    columns: KanbanColumnConfig[];
  }> = {}
) => ({
  id: MOCK_UUIDS.board,
  name: 'Main Board',
  boardType: 'state-based' as const,
  columns: [
    { id: MOCK_UUIDS.col1, name: 'To Do', stateId: MOCK_UUIDS.state1, color: '#888888', order: 0 },
    { id: MOCK_UUIDS.col2, name: 'Doing', stateId: MOCK_UUIDS.state2, color: '#3B82F6', order: 1 },
    { id: MOCK_UUIDS.col3, name: 'Done', stateId: MOCK_UUIDS.state3, color: '#22C55E', order: 2 },
  ],
  ...overrides,
});

// Mock states
const mockStates = [
  { id: MOCK_UUIDS.state1, name: 'To Do', color: '#888888', isTerminal: false, order: 0 },
  { id: MOCK_UUIDS.state2, name: 'Doing', color: '#3B82F6', isTerminal: false, order: 1 },
  { id: MOCK_UUIDS.state3, name: 'Done', color: '#22C55E', isTerminal: true, order: 2 },
];

// Mock task
const createMockTask = (overrides: Partial<TaskCache> = {}): TaskCache => ({
  id: MOCK_UUIDS.task1,
  projectId: MOCK_UUIDS.project,
  title: 'Test Task',
  stateId: MOCK_UUIDS.state1,
  priority: 3,
  typeName: null,
  color: null,
  hasUncompletedBlockers: false,
  childCount: 0,
  modified: Date.now(),
  deleted: false,
  parentTaskId: null,
  description: null,
  typeId: null,
  ...overrides,
});

describe('KanbanBoard', () => {
  const defaultProps = {
    board: createMockBoard(),
    tasks: [] as TaskCache[],
    states: mockStates,
    projectSlugPrefix: 'proj',
    projectId: MOCK_UUIDS.project,
    selectedTaskId: null,
    onTaskClick: jest.fn(),
    onTaskStateChange: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders all columns', () => {
    render(
      <DndWrapper>
        <KanbanBoard {...defaultProps} />
      </DndWrapper>
    );

    expect(screen.getByText('To Do')).toBeInTheDocument();
    expect(screen.getByText('Doing')).toBeInTheDocument();
    expect(screen.getByText('Done')).toBeInTheDocument();
  });

  it('renders empty state message when no columns', () => {
    const board = createMockBoard({ columns: [] });
    render(
      <DndWrapper>
        <KanbanBoard {...defaultProps} board={board} />
      </DndWrapper>
    );

    expect(screen.getByText('No columns configured for this board')).toBeInTheDocument();
  });

  it('displays task count in column headers', () => {
    const tasks = [
      createMockTask({ id: MOCK_UUIDS.task1, stateId: MOCK_UUIDS.state1 }),
      createMockTask({ id: MOCK_UUIDS.task2, stateId: MOCK_UUIDS.state1 }),
      createMockTask({ id: MOCK_UUIDS.task3, stateId: MOCK_UUIDS.state2 }),
    ];

    render(
      <DndWrapper>
        <KanbanBoard {...defaultProps} tasks={tasks} />
      </DndWrapper>
    );

    // To Do column should show 2 tasks
    expect(screen.getByText('2')).toBeInTheDocument();
    // Doing column should show 1 task
    expect(screen.getByText('1')).toBeInTheDocument();
    // Done column should show 0 tasks
    expect(screen.getByText('0')).toBeInTheDocument();
  });

  it('groups tasks by stateId into correct columns', () => {
    const tasks = [
      createMockTask({ id: MOCK_UUIDS.task1, title: 'Task in To Do', stateId: MOCK_UUIDS.state1 }),
      createMockTask({ id: MOCK_UUIDS.task2, title: 'Task in Doing', stateId: MOCK_UUIDS.state2 }),
      createMockTask({ id: MOCK_UUIDS.task3, title: 'Task in Done', stateId: MOCK_UUIDS.state3 }),
    ];

    render(
      <DndWrapper>
        <KanbanBoard {...defaultProps} tasks={tasks} />
      </DndWrapper>
    );

    expect(screen.getByText('Task in To Do')).toBeInTheDocument();
    expect(screen.getByText('Task in Doing')).toBeInTheDocument();
    expect(screen.getByText('Task in Done')).toBeInTheDocument();
  });

  it('excludes deleted tasks', () => {
    const tasks = [
      createMockTask({
        id: MOCK_UUIDS.task1,
        title: 'Active Task',
        stateId: MOCK_UUIDS.state1,
        deleted: false,
      }),
      createMockTask({
        id: MOCK_UUIDS.task2,
        title: 'Deleted Task',
        stateId: MOCK_UUIDS.state1,
        deleted: true,
      }),
    ];

    render(
      <DndWrapper>
        <KanbanBoard {...defaultProps} tasks={tasks} />
      </DndWrapper>
    );

    expect(screen.getByText('Active Task')).toBeInTheDocument();
    expect(screen.queryByText('Deleted Task')).not.toBeInTheDocument();
  });

  it('sorts columns by order', () => {
    const board = createMockBoard({
      columns: [
        {
          id: MOCK_UUIDS.col3,
          name: 'Done',
          stateId: MOCK_UUIDS.state3,
          color: '#22C55E',
          order: 2,
        },
        {
          id: MOCK_UUIDS.col1,
          name: 'To Do',
          stateId: MOCK_UUIDS.state1,
          color: '#888888',
          order: 0,
        },
        {
          id: MOCK_UUIDS.col2,
          name: 'Doing',
          stateId: MOCK_UUIDS.state2,
          color: '#3B82F6',
          order: 1,
        },
      ],
    });

    render(
      <DndWrapper>
        <KanbanBoard {...defaultProps} board={board} />
      </DndWrapper>
    );

    const columnHeaders = screen.getAllByRole('heading', { level: 6 });
    // Should be sorted by order: To Do, Doing, Done (using subtitle2 which is h6)
    const columnTexts = columnHeaders.map((h) => h.textContent);
    expect(columnTexts).toEqual(['To Do', 'Doing', 'Done']);
  });

  it('shows "No tasks" when column is empty', () => {
    render(
      <DndWrapper>
        <KanbanBoard {...defaultProps} tasks={[]} />
      </DndWrapper>
    );

    // All three columns should show "No tasks"
    expect(screen.getAllByText('No tasks')).toHaveLength(3);
  });
});
