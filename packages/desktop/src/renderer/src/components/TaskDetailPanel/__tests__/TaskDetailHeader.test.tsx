/**
 * TaskDetailHeader Tests
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { TaskDetailHeader } from '../TaskDetailHeader';
import { formatTaskSlug, MIN_UNIQUE_PREFIX_LENGTH } from '@notecove/shared';
import type { TaskCache, ProjectCache } from '../../../types/electron';

// Mock window.electronAPI
const mockWriteText = jest.fn().mockResolvedValue(undefined);

beforeEach(() => {
  jest.clearAllMocks();
  (window as unknown as { electronAPI: unknown }).electronAPI = {
    clipboard: {
      writeText: mockWriteText,
    },
  };
});

const mockTask: TaskCache = {
  id: '12345678-1234-1234-1234-123456789012',
  title: 'Test Task',
  sdId: 'sd-1',
  folderId: 'folder-1',
  created: 1704067200000, // 2024-01-01 00:00:00
  modified: 1704153600000, // 2024-01-02 00:00:00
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
  hasGrandchildren: false,
  hasGreatGrandchildren: false,
  hasUncompletedBlockers: false,
  projectSlugPrefix: 'TEST',
};

const mockProject: ProjectCache = {
  id: 'project-1',
  name: 'Test Project',
  description: 'Test description',
  slugPrefix: 'TEST',
  sdId: 'sd-1',
  defaultFolderId: 'folder-1',
  created: 1704067200000,
  modified: 1704067200000,
  deleted: false,
  taskCount: 10,
  openTaskCount: 5,
};

// Expected slug using the shared formatTaskSlug function
const expectedSlugObj = formatTaskSlug(
  mockTask.projectSlugPrefix,
  mockTask.id,
  MIN_UNIQUE_PREFIX_LENGTH
);
const expectedSlug = expectedSlugObj.short;

describe('TaskDetailHeader', () => {
  it('renders task slug in compressed format', () => {
    render(<TaskDetailHeader task={mockTask} project={mockProject} />);

    // Slug should use compressed base64url format from @notecove/shared
    expect(screen.getByText(expectedSlug)).toBeInTheDocument();
  });

  it('renders project name', () => {
    render(<TaskDetailHeader task={mockTask} project={mockProject} />);

    expect(screen.getByText('Test Project')).toBeInTheDocument();
  });

  it('renders timestamps', () => {
    render(<TaskDetailHeader task={mockTask} project={mockProject} />);

    expect(screen.getByText(/Created:/)).toBeInTheDocument();
    expect(screen.getByText(/Modified:/)).toBeInTheDocument();
  });

  it('does not render close button', () => {
    render(<TaskDetailHeader task={mockTask} project={mockProject} />);

    // Close button was removed - no longer part of the component
    expect(screen.queryByLabelText('Close')).not.toBeInTheDocument();
  });

  it('copies slug to clipboard when copy button clicked', async () => {
    render(<TaskDetailHeader task={mockTask} project={mockProject} />);

    const copyButton = screen.getByLabelText('Copy slug');
    fireEvent.click(copyButton);

    await waitFor(() => {
      expect(mockWriteText).toHaveBeenCalledWith(expectedSlug);
    });
  });

  it('shows snackbar after copying slug', async () => {
    render(<TaskDetailHeader task={mockTask} project={mockProject} />);

    const copyButton = screen.getByLabelText('Copy slug');
    fireEvent.click(copyButton);

    await waitFor(() => {
      expect(screen.getByText(/copied to clipboard/i)).toBeInTheDocument();
    });
  });

  it('renders without project', () => {
    render(<TaskDetailHeader task={mockTask} project={null} />);

    expect(screen.getByText(expectedSlug)).toBeInTheDocument();
    expect(screen.queryByText('Test Project')).not.toBeInTheDocument();
  });
});
