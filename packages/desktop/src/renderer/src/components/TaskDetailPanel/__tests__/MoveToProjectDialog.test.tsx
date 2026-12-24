/**
 * MoveToProjectDialog Tests
 *
 * Tests for type checking behavior:
 * - Move button blocked when type needs override (user must explicitly pick type or None)
 * - "Type preserved" message shown when type auto-maps successfully
 */

import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { setWindowElectronAPI } from '../../../__tests__/test-utils';
import { MoveToProjectDialog } from '../MoveToProjectDialog';
import type { TaskCache, ProjectCache, StateConfig, TypeConfig } from '../../../types/electron';

// Mock data

const TASK_PROJECT_ID = 'project-a';
const TARGET_PROJECT_ID = 'project-b';

const mockTask = (overrides: Partial<TaskCache> = {}): TaskCache => ({
  id: 'task-1',
  title: 'Test Task',
  sdId: 'sd-1',
  folderId: 'folder-1',
  created: Date.now(),
  modified: Date.now(),
  deleted: false,
  pinned: false,
  projectId: TASK_PROJECT_ID,
  stateId: 'state-a1',
  priority: 3,
  typeId: null,
  parentTaskId: null,
  position: null,
  listPosition: null,
  folderListPosition: null,

  assigneeId: null,
  typeIds: [],
  blockerCount: 0,
  discoveredFromCount: 0,
  commentCount: 0,
  contentPreview: '',
  stateName: 'To Do',
  stateColor: '#888',
  isTerminal: false,
  typeNames: [],
  childCount: 0,
  hasGrandchildren: false,
  hasGreatGrandchildren: false,
  hasUncompletedBlockers: false,
  projectSlugPrefix: 'PROJ',
  slug: {
    full: 'PROJ-tas:k-1',
    short: 'PROJ-tas',
    uniquePrefix: 'tas',
    rest: 'k-1',
  },
  ...overrides,
});

const DEFAULT_FIELD_VISIBILITY = {
  slug: false,
  typeBadge: false,
  tags: false,
  folderPath: false,
  priority: false,
  modifiedTime: false,
  relationships: false,
  discussion: false,
  assignee: false,
};

const mockCurrentProject: ProjectCache = {
  id: TASK_PROJECT_ID,
  name: 'Project A',
  description: null,
  sdId: 'sd-1',
  defaultFolderId: null,
  slugPrefix: 'PRJA',
  created: Date.now(),
  modified: Date.now(),
  deleted: false,
  order: 0,
  taskCount: 0,
  openTaskCount: 0,
  fieldVisibility: DEFAULT_FIELD_VISIBILITY,
};

const mockTargetProject: ProjectCache = {
  id: TARGET_PROJECT_ID,
  name: 'Project B',
  description: null,
  sdId: 'sd-1',
  defaultFolderId: null,
  slugPrefix: 'PRJB',
  created: Date.now(),
  modified: Date.now(),
  deleted: false,
  order: 0,
  taskCount: 0,
  openTaskCount: 0,
  fieldVisibility: DEFAULT_FIELD_VISIBILITY,
};

const mockTargetStates: StateConfig[] = [
  { id: 'state-b1', name: 'Backlog', color: '#888', order: 0, isTerminal: false },
  { id: 'state-b2', name: 'Done', color: '#0f0', order: 1, isTerminal: true },
];

const mockTargetStatesWithMatch: StateConfig[] = [
  { id: 'state-b-todo', name: 'To Do', color: '#888', order: 0, isTerminal: false },
  { id: 'state-b-done', name: 'Done', color: '#0f0', order: 1, isTerminal: true },
];

const mockTargetTypes: TypeConfig[] = [
  { id: 'type-b1', name: 'Story', order: 0 },
  { id: 'type-b2', name: 'Chore', order: 1 },
];

const mockTargetTypesWithBug: TypeConfig[] = [
  { id: 'type-b-bug', name: 'Bug', order: 0 },
  { id: 'type-b-story', name: 'Story', order: 1 },
];

// Mock electronAPI
const mockListBySd = jest.fn();
const mockGetStates = jest.fn();
const mockGetTypes = jest.fn();
const mockMoveToProject = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  setWindowElectronAPI({
    project: {
      listBySd: mockListBySd,
      getStates: mockGetStates,
      getTypes: mockGetTypes,
    },
    task: {
      moveToProject: mockMoveToProject,
    },
  });

  // Defaults: target project available, states with no match, no types
  mockListBySd.mockResolvedValue([mockTargetProject]);
  mockGetStates.mockResolvedValue(mockTargetStates);
  mockGetTypes.mockResolvedValue([]);
  mockMoveToProject.mockResolvedValue({});
});

const defaultProps = {
  open: true,
  task: mockTask(),
  currentProject: mockCurrentProject,
  onClose: jest.fn(),
  onMoved: jest.fn(),
};

describe('MoveToProjectDialog — type override blocking', () => {
  it('Move button is disabled when type needs override and user has not selected', async () => {
    const task = mockTask({ typeId: 'type-a1', typeNames: ['Bug'] });
    // Target project has no 'Bug' type → typeNeedsOverride=true
    mockGetTypes.mockResolvedValue(mockTargetTypes);
    // State matches so that state doesn't block
    mockGetStates.mockResolvedValue(mockTargetStatesWithMatch);

    render(<MoveToProjectDialog {...defaultProps} task={task} />);

    // Select target project
    await waitFor(() => expect(screen.getByLabelText('Target Project')).toBeInTheDocument());
    const projectSelect = screen.getByLabelText('Target Project');
    fireEvent.mouseDown(projectSelect);
    const projectOption = await screen.findByText('Project B');
    fireEvent.click(projectOption);

    // Wait for type override section to appear
    await waitFor(() => expect(screen.getByText(/No matching type/)).toBeInTheDocument());

    // Move button should be disabled (type override not resolved)
    const moveButton = screen.getByRole('button', { name: 'Move' });
    expect(moveButton).toBeDisabled();
  });

  it('Move button is enabled after user selects a type from the dropdown', async () => {
    const task = mockTask({ typeId: 'type-a1', typeNames: ['Bug'] });
    mockGetTypes.mockResolvedValue(mockTargetTypes);
    mockGetStates.mockResolvedValue(mockTargetStatesWithMatch);

    render(<MoveToProjectDialog {...defaultProps} task={task} />);

    // Select target project
    await waitFor(() => expect(screen.getByLabelText('Target Project')).toBeInTheDocument());
    const projectSelect = screen.getByLabelText('Target Project');
    fireEvent.mouseDown(projectSelect);
    const projectOption = await screen.findByText('Project B');
    fireEvent.click(projectOption);

    await waitFor(() => expect(screen.getByText(/No matching type/)).toBeInTheDocument());

    // Use keyboard interaction on the type select: focus + open + navigate + select
    const typeSelectTrigger = screen.getByLabelText('Map to Type');
    // Open the dropdown with keyboard
    fireEvent.keyDown(typeSelectTrigger, { key: 'ArrowDown' });
    // Wait for options to appear in the portal
    const storyOption = await screen.findByText('Story');
    // Click on the Story option
    fireEvent.click(storyOption);

    // Move button should now be enabled
    await waitFor(() => {
      const moveButton = screen.getByRole('button', { name: 'Move' });
      expect(moveButton).not.toBeDisabled();
    });
  });

  it('Move button is enabled when task has no type (no override needed)', async () => {
    const task = mockTask({ typeId: null, typeNames: [] });
    mockGetTypes.mockResolvedValue(mockTargetTypes);
    mockGetStates.mockResolvedValue(mockTargetStatesWithMatch);

    render(<MoveToProjectDialog {...defaultProps} task={task} />);

    await waitFor(() => expect(screen.getByLabelText('Target Project')).toBeInTheDocument());
    const projectSelect = screen.getByLabelText('Target Project');
    fireEvent.mouseDown(projectSelect);
    const projectOption = await screen.findByText('Project B');
    fireEvent.click(projectOption);

    await waitFor(() => expect(screen.getByText('Project B')).toBeInTheDocument());

    // No type override needed, state matches → Move should be enabled
    const moveButton = screen.getByRole('button', { name: 'Move' });
    expect(moveButton).not.toBeDisabled();
  });
});

describe('MoveToProjectDialog — type None option removed when target has types', () => {
  it('does not show "None" option in type dropdown when target project has types', async () => {
    const task = mockTask({ typeId: 'type-a1', typeNames: ['Bug'] });
    // Target has types but no 'Bug' → typeNeedsOverride=true
    mockGetTypes.mockResolvedValue(mockTargetTypes);
    mockGetStates.mockResolvedValue(mockTargetStatesWithMatch);

    render(<MoveToProjectDialog {...defaultProps} task={task} />);

    await waitFor(() => expect(screen.getByLabelText('Target Project')).toBeInTheDocument());
    const projectSelect = screen.getByLabelText('Target Project');
    fireEvent.mouseDown(projectSelect);
    const projectOption = await screen.findByText('Project B');
    fireEvent.click(projectOption);

    await waitFor(() => expect(screen.getByText(/No matching type/)).toBeInTheDocument());

    // Open the type dropdown
    const typeSelect = screen.getByLabelText('Map to Type');
    fireEvent.mouseDown(typeSelect);

    // "None" should NOT be present as an option
    await waitFor(() => expect(screen.getByText('Story')).toBeInTheDocument());
    expect(screen.queryByText('None')).not.toBeInTheDocument();
  });

  it('auto-clears type when target project has no types', async () => {
    const task = mockTask({ typeId: 'type-a1', typeNames: ['Bug'] });
    // Target has NO types
    mockGetTypes.mockResolvedValue([]);
    mockGetStates.mockResolvedValue(mockTargetStatesWithMatch);

    render(<MoveToProjectDialog {...defaultProps} task={task} />);

    await waitFor(() => expect(screen.getByLabelText('Target Project')).toBeInTheDocument());
    const projectSelect = screen.getByLabelText('Target Project');
    fireEvent.mouseDown(projectSelect);
    const projectOption = await screen.findByText('Project B');
    fireEvent.click(projectOption);

    // Should show info message about type being cleared
    await waitFor(() => expect(screen.getByText(/type will be cleared/i)).toBeInTheDocument());

    // Type dropdown should NOT be shown
    expect(screen.queryByLabelText('Map to Type')).not.toBeInTheDocument();

    // Move button should be enabled (type auto-resolved)
    const moveButton = screen.getByRole('button', { name: 'Move' });
    expect(moveButton).not.toBeDisabled();
  });
});

describe('MoveToProjectDialog — type preservation message', () => {
  it('shows "Type will be preserved" when type auto-maps successfully', async () => {
    const task = mockTask({ typeId: 'type-a-bug', typeNames: ['Bug'] });
    // Target project has 'Bug' → type auto-maps
    mockGetTypes.mockResolvedValue(mockTargetTypesWithBug);
    mockGetStates.mockResolvedValue(mockTargetStatesWithMatch);

    render(<MoveToProjectDialog {...defaultProps} task={task} />);

    await waitFor(() => expect(screen.getByLabelText('Target Project')).toBeInTheDocument());
    const projectSelect = screen.getByLabelText('Target Project');
    fireEvent.mouseDown(projectSelect);
    const projectOption = await screen.findByText('Project B');
    fireEvent.click(projectOption);

    // Should show preservation message
    await waitFor(() =>
      expect(screen.getByText(/Type.*Bug.*will be preserved/)).toBeInTheDocument()
    );
  });

  it('does not show preservation message when task has no type', async () => {
    const task = mockTask({ typeId: null, typeNames: [] });
    mockGetTypes.mockResolvedValue(mockTargetTypesWithBug);
    mockGetStates.mockResolvedValue(mockTargetStatesWithMatch);

    render(<MoveToProjectDialog {...defaultProps} task={task} />);

    await waitFor(() => expect(screen.getByLabelText('Target Project')).toBeInTheDocument());
    const projectSelect = screen.getByLabelText('Target Project');
    fireEvent.mouseDown(projectSelect);
    const projectOption = await screen.findByText('Project B');
    fireEvent.click(projectOption);

    await waitFor(() =>
      expect(screen.getByText('State "To Do" will be preserved.')).toBeInTheDocument()
    );

    expect(screen.queryByText(/Type.*will be preserved/)).not.toBeInTheDocument();
  });
});
