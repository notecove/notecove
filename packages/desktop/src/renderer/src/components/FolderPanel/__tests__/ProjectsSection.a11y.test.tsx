/**
 * Accessibility tests for the Projects section (WCAG 4.1.2 nested interactive controls).
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ProjectsSection } from '../ProjectsSection';
import { expectNoA11yViolations } from '../../../__tests__/a11y-test-utils';

jest.mock('../../../hooks/useTasks', () => ({
  useProjects: jest.fn(),
}));

import { useProjects } from '../../../hooks/useTasks';
const mockUseProjects = useProjects as jest.MockedFunction<typeof useProjects>;

const noop = () => {};

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    project: {
      openWindow: jest.fn(),
      delete: jest.fn(),
      restore: jest.fn(),
      purge: jest.fn(),
      onCreated: jest.fn().mockReturnValue(noop),
      onUpdated: jest.fn().mockReturnValue(noop),
      onDeleted: jest.fn().mockReturnValue(noop),
      onPurged: jest.fn().mockReturnValue(noop),
    },
    sd: {
      list: jest.fn().mockResolvedValue([]),
      getCloudStoragePaths: jest.fn().mockResolvedValue({}),
    },
    appState: {
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockResolvedValue(undefined),
    },
  },
});

const project = {
  id: 'project-1',
  sdId: 'sd-1',
  name: 'Test Project',
  slugPrefix: 'test',
  deleted: false,
  stateCount: 3,
  typeCount: 2,
  defaultFolderId: null,
  description: null,
  created: Date.now(),
  modified: Date.now(),
  order: 0,
  taskCount: 0,
  openTaskCount: 0,
  fieldVisibility: {
    slug: false,
    typeBadge: false,
    tags: false,
    folderPath: false,
    priority: false,
    modifiedTime: false,
    relationships: false,
    discussion: false,
    assignee: false,
  },
};

describe('ProjectsSection accessibility', () => {
  beforeEach(() => {
    mockUseProjects.mockReturnValue({ projects: [project], loading: false, error: null });
  });

  it('has no axe violations (no buttons nested inside buttons)', async () => {
    const { container } = render(
      <ProjectsSection collapsed={false} onToggleCollapse={jest.fn()} />
    );
    await screen.findByText('Test Project');
    await expectNoA11yViolations(container);
  });

  it('names the icon buttons', async () => {
    render(<ProjectsSection collapsed={false} onToggleCollapse={jest.fn()} />);
    await screen.findByText('Test Project');
    expect(screen.getByRole('button', { name: 'Project options' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create project' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Options for Test Project' })).toBeInTheDocument();
  });
});
