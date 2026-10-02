/**
 * CreateTaskDialog Tests
 */

import { render, screen, fireEvent, waitFor, configure } from '@testing-library/react';
import '@testing-library/jest-dom';
import { CreateTaskDialog } from '../CreateTaskDialog';
import { setWindowElectronAPI } from '../../../__tests__/test-utils';

const noop = () => {};

// Mock electronAPI
const mockElectronAPI = {
  task: {
    create: jest.fn(),
    updateState: jest.fn(),
  },
  project: {
    list: jest.fn().mockResolvedValue([]),
    getStates: jest.fn().mockResolvedValue([]),
    getTypes: jest.fn().mockResolvedValue([]),
    onCreated: jest.fn().mockReturnValue(noop),
    onUpdated: jest.fn().mockReturnValue(noop),
    onDeleted: jest.fn().mockReturnValue(noop),
    onStateAdded: jest.fn().mockReturnValue(noop),
    onStateUpdated: jest.fn().mockReturnValue(noop),
    onStateRemoved: jest.fn().mockReturnValue(noop),
    onStatesReordered: jest.fn().mockReturnValue(noop),
    onTypeAdded: jest.fn().mockReturnValue(noop),
    onTypeUpdated: jest.fn().mockReturnValue(noop),
    onTypeRemoved: jest.fn().mockReturnValue(noop),
    onTypesReordered: jest.fn().mockReturnValue(noop),
  },
  sd: {
    onUpdated: jest.fn().mockReturnValue(noop),
  },
};

beforeEach(() => {
  jest.clearAllMocks();
  setWindowElectronAPI(mockElectronAPI);
});

afterEach(() => {
  // Clean up any pending timers/promises to prevent test pollution
  jest.useRealTimers();
});

const mockProject = {
  id: 'project-1',
  name: 'Test Project',
  description: 'Test description',
  slugPrefix: 'TEST',
  sdId: 'sd-1',
  defaultFolderId: 'folder-1',
  created: Date.now(),
  modified: Date.now(),
  deleted: false,
  order: 0,
  taskCount: 0,
  openTaskCount: 0,
};

const mockState = {
  id: 'state-1',
  name: 'Open',
  color: '#0000ff',
  order: 0,
  isTerminal: false,
};

const mockStateInProgress = {
  id: 'state-2',
  name: 'In Progress',
  color: '#ff8800',
  order: 1,
  isTerminal: false,
};

const mockStateDone = {
  id: 'state-3',
  name: 'Done',
  color: '#00aa00',
  order: 2,
  isTerminal: true,
};

const mockCreatedTask = {
  id: '12345678-1234-1234-1234-123456789abc',
  title: 'Test Task',
  sdId: 'sd-1',
  folderId: 'folder-1',
  created: Date.now(),
  modified: Date.now(),
  deleted: false,
  pinned: false,
  projectId: 'project-1',
  stateId: 'state-1',
  priority: 3 as const,
  typeId: null,
  color: null,
  parentTaskId: null,
  contentPreview: '',
  stateName: 'Open',
  stateColor: '#0000ff',
  isTerminal: false,
  typeNames: [],
  childCount: 0,
  hasGrandchildren: false,
  hasGreatGrandchildren: false,
  hasUncompletedBlockers: false,
  projectSlugPrefix: 'TEST',
};

/**
 * Simulate typing in EmojiTextField's contenteditable div.
 * For CreateTaskDialog tests we only need plain text (no cursor for autocomplete).
 */
function setTitle(element: HTMLElement, text: string): void {
  element.textContent = text;
  fireEvent.input(element);
}

// Rendering this MUI dialog is slow; under full-suite load the default 1s
// waitFor/findBy timeout flakes on whichever test happens to be slowest.
const defaultAsyncUtilTimeout = 1000;
beforeAll(() => {
  configure({ asyncUtilTimeout: 5000 });
});
afterAll(() => {
  configure({ asyncUtilTimeout: defaultAsyncUtilTimeout });
});

describe('CreateTaskDialog', () => {
  it('renders dialog when open', () => {
    mockElectronAPI.project.list.mockResolvedValue([mockProject]);
    mockElectronAPI.project.getStates.mockResolvedValue([mockState]);

    render(<CreateTaskDialog open={true} onClose={jest.fn()} />);

    expect(screen.getByText('Create Task')).toBeInTheDocument();
    // The title field is a contenteditable div with data-placeholder (not a native input placeholder)
    const titleField = screen.getByRole('textbox');
    expect(titleField).toHaveAttribute('data-placeholder', 'What needs to be done?');
    expect(screen.getByText('Project')).toBeInTheDocument(); // Label text
  });

  it('does not render dialog when closed', () => {
    render(<CreateTaskDialog open={false} onClose={jest.fn()} />);

    expect(screen.queryByText('Create Task')).not.toBeInTheDocument();
  });

  it('disables Create button when title is empty', async () => {
    mockElectronAPI.project.list.mockResolvedValue([mockProject]);
    mockElectronAPI.project.getStates.mockResolvedValue([mockState]);

    render(<CreateTaskDialog open={true} onClose={jest.fn()} />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
    });
  });

  it('creates task and calls onCreated', async () => {
    mockElectronAPI.project.list.mockResolvedValue([mockProject]);
    mockElectronAPI.project.getStates.mockResolvedValue([mockState]);
    mockElectronAPI.task.create.mockResolvedValue(mockCreatedTask);

    const onClose = jest.fn();
    const onCreated = jest.fn();

    render(<CreateTaskDialog open={true} onClose={onClose} onCreated={onCreated} />);

    // Wait for projects to load - verify by checking loading is complete
    // (MenuItem with project name should appear when not loading)
    await waitFor(() => {
      expect(mockElectronAPI.project.list).toHaveBeenCalled();
    });

    // Wait for project to be loaded and auto-selected
    // The create button should initially be disabled until title is entered
    await waitFor(() => {
      // Project should be loaded (no "Loading" text)
      expect(screen.queryByText('Loading projects...')).not.toBeInTheDocument();
    });

    // Wait for states to load — the State selector only renders when states.length > 0
    await waitFor(() => {
      expect(mockElectronAPI.project.getStates).toHaveBeenCalled();
      expect(screen.getByText('Open')).toBeInTheDocument();
    });

    // Type a title
    const titleInput = screen.getByRole('textbox');
    setTitle(titleInput, 'My New Task');

    // Wait for Create button to be enabled (project auto-selected + title filled)
    await waitFor(
      () => {
        const createButton = screen.getByRole('button', { name: 'Create' });
        expect(createButton).not.toBeDisabled();
      },
      { timeout: 3000 }
    );

    // Click Create and wait for async operation
    const createButton = screen.getByRole('button', { name: 'Create' });
    fireEvent.click(createButton);

    // Wait for task creation
    await waitFor(
      () => {
        expect(mockElectronAPI.task.create).toHaveBeenCalled();
      },
      { timeout: 3000 }
    );

    // folderId is set from the project's defaultFolderId, priority defaults to 3 (Medium)
    // stateId should be the first non-terminal state (state-1 = 'Open')
    expect(mockElectronAPI.task.create).toHaveBeenCalledWith({
      title: 'My New Task',
      projectId: 'project-1',
      folderId: 'folder-1',
      priority: 3,
      stateId: 'state-1',
    });

    // Callbacks should be called
    await waitFor(() => {
      expect(onCreated).toHaveBeenCalledWith(mockCreatedTask);
      expect(onClose).toHaveBeenCalled();
    });
  });

  it('calls onClose when Cancel is clicked', () => {
    mockElectronAPI.project.list.mockResolvedValue([mockProject]);

    const onClose = jest.fn();

    render(<CreateTaskDialog open={true} onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onClose).toHaveBeenCalled();
  });

  it('auto-selects project when only one is available', async () => {
    mockElectronAPI.project.list.mockResolvedValue([mockProject]);
    mockElectronAPI.project.getStates.mockResolvedValue([mockState]);

    render(<CreateTaskDialog open={true} onClose={jest.fn()} />);

    // Wait for projects to load
    await waitFor(() => {
      expect(mockElectronAPI.project.list).toHaveBeenCalled();
    });

    // Type a title - button should be enabled since project is auto-selected
    const titleInput = screen.getByRole('textbox');
    setTitle(titleInput, 'Test Task');

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Create' })).not.toBeDisabled();
    });
  });

  it('shows message when no projects available', async () => {
    mockElectronAPI.project.list.mockResolvedValue([]);

    render(<CreateTaskDialog open={true} onClose={jest.fn()} />);

    await waitFor(() => {
      expect(
        screen.getByText(/You need to create a project before creating tasks/i)
      ).toBeInTheDocument();
    });
  });

  it('clears title field when dialog is reopened after creating a task', async () => {
    mockElectronAPI.project.list.mockResolvedValue([mockProject]);
    mockElectronAPI.project.getStates.mockResolvedValue([mockState]);
    mockElectronAPI.task.create.mockResolvedValue(mockCreatedTask);

    const onClose = jest.fn();
    const onCreated = jest.fn();

    const { rerender } = render(
      <CreateTaskDialog open={true} onClose={onClose} onCreated={onCreated} />
    );

    // Wait for projects to load and auto-select
    await waitFor(() => {
      expect(screen.queryByText('Loading projects...')).not.toBeInTheDocument();
    });

    // Type a title and create the task
    const titleInput = screen.getByRole('textbox');
    setTitle(titleInput, 'First Task');

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Create' })).not.toBeDisabled();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => {
      expect(onCreated).toHaveBeenCalled();
    });

    // Close the dialog
    rerender(<CreateTaskDialog open={false} onClose={onClose} onCreated={onCreated} />);

    // Reopen the dialog
    rerender(<CreateTaskDialog open={true} onClose={onClose} onCreated={onCreated} />);

    // Title should be empty
    await waitFor(() => {
      const newTitleInput = screen.getByRole('textbox');
      expect(newTitleInput.textContent).toBe('');
    });
  });

  it('renders state selector with all project states after project is selected', async () => {
    mockElectronAPI.project.list.mockResolvedValue([mockProject]);
    mockElectronAPI.project.getStates.mockResolvedValue([
      mockState,
      mockStateInProgress,
      mockStateDone,
    ]);

    render(<CreateTaskDialog open={true} onClose={jest.fn()} />);

    // Wait for state selector combobox to appear (states load asynchronously)
    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: /state/i })).toBeInTheDocument();
    });
  });

  it('defaults state selector to first non-terminal state', async () => {
    mockElectronAPI.project.list.mockResolvedValue([mockProject]);
    // mockState (Open, order 0) is first non-terminal; mockStateDone is terminal
    mockElectronAPI.project.getStates.mockResolvedValue([
      mockStateDone,
      mockState,
      mockStateInProgress,
    ]);

    render(<CreateTaskDialog open={true} onClose={jest.fn()} />);

    // Wait for state selector and verify it shows the first non-terminal state (Open, order 0)
    await waitFor(() => {
      const stateCombobox = screen.getByRole('combobox', { name: /state/i });
      expect(stateCombobox).toHaveTextContent('Open');
    });
  });

  it('respects defaultStateId prop to pre-select a specific state', async () => {
    mockElectronAPI.project.list.mockResolvedValue([mockProject]);
    mockElectronAPI.project.getStates.mockResolvedValue([
      mockState,
      mockStateInProgress,
      mockStateDone,
    ]);

    render(<CreateTaskDialog open={true} onClose={jest.fn()} defaultStateId="state-2" />);

    // Wait for state selector pre-selected to 'In Progress'
    await waitFor(() => {
      const stateCombobox = screen.getByRole('combobox', { name: /state/i });
      expect(stateCombobox).toHaveTextContent('In Progress');
    });
  });

  it('includes selected state in task.create call', async () => {
    mockElectronAPI.project.list.mockResolvedValue([mockProject]);
    mockElectronAPI.project.getStates.mockResolvedValue([
      mockState,
      mockStateInProgress,
      mockStateDone,
    ]);
    mockElectronAPI.task.create.mockResolvedValue({
      ...mockCreatedTask,
      stateId: 'state-2',
      stateName: 'In Progress',
    });

    render(<CreateTaskDialog open={true} onClose={jest.fn()} defaultStateId="state-2" />);

    // Wait for state selector to show 'In Progress' — confirms stateId effect has fired
    await waitFor(() => {
      const stateCombobox = screen.getByRole('combobox', { name: /state/i });
      expect(stateCombobox).toHaveTextContent('In Progress');
    });

    const titleInput = screen.getByRole('textbox');
    setTitle(titleInput, 'My Task');

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Create' })).not.toBeDisabled();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => {
      expect(mockElectronAPI.task.create).toHaveBeenCalledWith(
        expect.objectContaining({ stateId: 'state-2' })
      );
    });

    // updateState should NOT be called — state is passed at creation time
    expect(mockElectronAPI.task.updateState).not.toHaveBeenCalled();
  });

  it('passes parentTaskId to task.create when defaultParentTaskId is provided', async () => {
    mockElectronAPI.project.list.mockResolvedValue([mockProject]);
    mockElectronAPI.project.getStates.mockResolvedValue([mockState]);
    mockElectronAPI.task.create.mockResolvedValue({
      ...mockCreatedTask,
      parentTaskId: 'parent-task-123',
    });

    render(
      <CreateTaskDialog
        open={true}
        onClose={jest.fn()}
        defaultProjectId="project-1"
        defaultParentTaskId="parent-task-123"
      />
    );

    await waitFor(() => {
      expect(screen.queryByText('Loading projects...')).not.toBeInTheDocument();
    });

    const titleInput = screen.getByRole('textbox');
    setTitle(titleInput, 'Child Task');

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Create' })).not.toBeDisabled();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => {
      expect(mockElectronAPI.task.create).toHaveBeenCalledWith(
        expect.objectContaining({ parentTaskId: 'parent-task-123' })
      );
    });
  });

  it('disables project selector when defaultProjectId is provided (subtask flow)', async () => {
    mockElectronAPI.project.list.mockResolvedValue([mockProject]);
    mockElectronAPI.project.getStates.mockResolvedValue([mockState]);

    render(
      <CreateTaskDialog
        open={true}
        onClose={jest.fn()}
        defaultProjectId="project-1"
        defaultParentTaskId="parent-task-123"
      />
    );

    await waitFor(() => {
      expect(screen.queryByText('Loading projects...')).not.toBeInTheDocument();
    });

    // Project selector should be disabled when defaultProjectId is provided.
    // MUI Select renders a div[role="combobox"] so it uses aria-disabled rather than native disabled.
    const projectCombobox = screen.getByRole('combobox', { name: /project/i });
    expect(projectCombobox).toHaveAttribute('aria-disabled', 'true');
  });

  it('includes terminal state in task.create when Done state is selected', async () => {
    mockElectronAPI.project.list.mockResolvedValue([mockProject]);
    mockElectronAPI.project.getStates.mockResolvedValue([
      mockState,
      mockStateInProgress,
      mockStateDone,
    ]);
    mockElectronAPI.task.create.mockResolvedValue({
      ...mockCreatedTask,
      stateId: 'state-3',
      stateName: 'Done',
    });

    render(<CreateTaskDialog open={true} onClose={jest.fn()} defaultStateId="state-3" />);

    // Wait for state selector to show 'Done' — confirms stateId effect has fired
    await waitFor(() => {
      const stateCombobox = screen.getByRole('combobox', { name: /state/i });
      expect(stateCombobox).toHaveTextContent('Done');
    });

    const titleInput = screen.getByRole('textbox');
    setTitle(titleInput, 'Already Done Task');

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Create' })).not.toBeDisabled();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => {
      expect(mockElectronAPI.task.create).toHaveBeenCalledWith(
        expect.objectContaining({ stateId: 'state-3' })
      );
    });
  });
});
