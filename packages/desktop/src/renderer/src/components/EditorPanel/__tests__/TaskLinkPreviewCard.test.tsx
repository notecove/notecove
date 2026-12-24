/**
 * Tests for TaskLinkPreviewCard component
 *
 * The preview card shows task details when a task link is clicked.
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { TaskLinkPreviewCard, type TaskLinkPreviewProps } from '../TaskLinkPreviewCard';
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

// Sample task data for testing
const mockTask = {
  id: '7zjn42r72k7cgzy589m7jy7f7f',
  title: 'Implement user authentication',
  sdId: 'test-sd',
  folderId: null,
  created: Date.now(),
  modified: Date.now(),
  deleted: false,
  pinned: false,
  projectId: 'test-project-id',
  stateId: 'in_progress',
  priority: 2 as const,
  typeId: 'feature',
  typeIds: ['feature'],
  parentTaskId: null,
  position: null,
  listPosition: null,
  folderListPosition: null,

  assigneeId: null,
  contentPreview: 'Add OAuth2 support with Google and GitHub providers...',
  stateName: 'In Progress',
  stateColor: '#3B82F6',
  isTerminal: false,
  typeNames: ['Feature'],
  childCount: 3,
  hasGrandchildren: false,
  hasGreatGrandchildren: false,
  hasUncompletedBlockers: false,
  blockerCount: 0,
  discoveredFromCount: 0,
  commentCount: 0,
  projectSlugPrefix: 'auth',
  slug: {
    full: 'auth-7zj:n42r72k7cgzy589m7jy7f7f',
    short: 'auth-7zj',
    uniquePrefix: '7zj',
    rest: 'n42r72k7cgzy589m7jy7f7f',
  },
};

const defaultProps: TaskLinkPreviewProps = {
  task: mockTask,
  slug: 'auth-abc',
  onOpenTask: jest.fn(),
  onClose: jest.fn(),
};

describe('TaskLinkPreviewCard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('rendering', () => {
    it('should render task slug', () => {
      render(<TaskLinkPreviewCard {...defaultProps} />);
      expect(screen.getByText('auth-abc')).toBeInTheDocument();
    });

    it('should render task title', () => {
      render(<TaskLinkPreviewCard {...defaultProps} />);
      expect(screen.getByText('Implement user authentication')).toBeInTheDocument();
    });

    it('should render emoji shortcode in title as emoji character', () => {
      const taskWithEmoji = { ...mockTask, title: 'Fix the :smile: issue' };
      const { container } = render(<TaskLinkPreviewCard {...defaultProps} task={taskWithEmoji} />);
      expect(container.textContent).toContain('😊');
      expect(container.textContent).not.toContain(':smile:');
    });

    it('should render state name', () => {
      render(<TaskLinkPreviewCard {...defaultProps} />);
      const stateBadge = screen.getByText('In Progress');
      expect(stateBadge).toBeInTheDocument();
    });

    it('should render priority indicator', () => {
      render(<TaskLinkPreviewCard {...defaultProps} />);
      expect(screen.getByText('P2')).toBeInTheDocument();
    });

    it('should render type name when present', () => {
      render(<TaskLinkPreviewCard {...defaultProps} />);
      expect(screen.getByText('Feature')).toBeInTheDocument();
    });

    it('should render content preview when present', () => {
      render(<TaskLinkPreviewCard {...defaultProps} />);
      expect(screen.getByText(/Add OAuth2 support/)).toBeInTheDocument();
    });

    it('should render child count when > 0', () => {
      render(<TaskLinkPreviewCard {...defaultProps} />);
      expect(screen.getByText('3 subtasks')).toBeInTheDocument();
    });

    it('should not render type name when null', () => {
      const taskWithoutType = { ...mockTask, typeNames: [] as string[] };
      render(<TaskLinkPreviewCard {...defaultProps} task={taskWithoutType} />);
      expect(screen.queryByText('Feature')).not.toBeInTheDocument();
    });

    it('should not render content preview when empty', () => {
      const taskWithoutContent = { ...mockTask, contentPreview: '' };
      render(<TaskLinkPreviewCard {...defaultProps} task={taskWithoutContent} />);
      expect(screen.queryByText(/Add OAuth2/)).not.toBeInTheDocument();
    });
  });

  describe('loading state', () => {
    it('should show loading indicator when isLoading is true', () => {
      render(<TaskLinkPreviewCard {...defaultProps} task={null} isLoading={true} />);
      expect(screen.getByText(/Loading/i)).toBeInTheDocument();
    });

    it('should show slug even when loading', () => {
      render(<TaskLinkPreviewCard {...defaultProps} task={null} isLoading={true} />);
      expect(screen.getByText('auth-abc')).toBeInTheDocument();
    });
  });

  describe('error state', () => {
    it('should show error message when task is null and not loading', () => {
      render(<TaskLinkPreviewCard {...defaultProps} task={null} isLoading={false} />);
      expect(screen.getByText(/Task not found/i)).toBeInTheDocument();
    });
  });

  describe('interactions', () => {
    it('should call onOpenTask when "Open Task" button is clicked', () => {
      const onOpenTask = jest.fn();
      render(<TaskLinkPreviewCard {...defaultProps} onOpenTask={onOpenTask} />);

      const openButton = screen.getByRole('button', { name: /Open Task/i });
      fireEvent.click(openButton);

      expect(onOpenTask).toHaveBeenCalledWith(mockTask.id);
    });

    it('should have an "Open Task" button', () => {
      render(<TaskLinkPreviewCard {...defaultProps} />);
      expect(screen.getByRole('button', { name: /Open Task/i })).toBeInTheDocument();
    });

    it('should disable "Open Task" button when task is null', () => {
      render(<TaskLinkPreviewCard {...defaultProps} task={null} isLoading={false} />);
      const openButton = screen.getByRole('button', { name: /Open Task/i });
      expect(openButton).toBeDisabled();
    });
  });

  describe('blocker indicator', () => {
    it('should show blocker warning when hasUncompletedBlockers is true', () => {
      const taskWithBlockers = { ...mockTask, hasUncompletedBlockers: true };
      render(<TaskLinkPreviewCard {...defaultProps} task={taskWithBlockers} />);
      expect(screen.getByText(/blocked/i)).toBeInTheDocument();
    });

    it('should not show blocker warning when hasUncompletedBlockers is false', () => {
      render(<TaskLinkPreviewCard {...defaultProps} />);
      expect(screen.queryByText(/blocked/i)).not.toBeInTheDocument();
    });
  });
});
