/**
 * TaskDetailPanel Tests
 *
 * Covers layout and behavioral properties of the TaskDetailPanel,
 * particularly the SearchPanel positioning fix.
 */

import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { TaskDetailPanel } from '../TaskDetailPanel';
import type { TaskCache, ProjectCache, StateConfig, TypeConfig } from '../../../types/electron';
import type { Editor } from '@tiptap/react';
import { setWindowElectronAPI } from '../../../__tests__/test-utils';

// ── Mocks ─────────────────────────────────────────────────────────────────────

// Spy functions for the resizable panel imperative handle
const mockExpand = jest.fn();
const mockCollapse = jest.fn();
const mockResize = jest.fn();

// Mock react-resizable-panels (v4 API). Panel accepts panelRef as a regular prop.
jest.mock('react-resizable-panels', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ReactModule = require('react') as typeof import('react');
  const SimpleDiv = ({ children }: { children: React.ReactNode }) => <div>{children}</div>;
  return {
    Group: SimpleDiv,
    Separator: SimpleDiv,
    Panel: ({
      children,
      panelRef,
    }: {
      children: React.ReactNode;
      panelRef?: React.RefObject<unknown>;
    }) => {
      ReactModule.useImperativeHandle(panelRef, () => ({
        expand: mockExpand,
        collapse: mockCollapse,
        resize: mockResize,
      }));
      return <div>{children}</div>;
    },
    usePanelRef: () => ReactModule.useRef(null),
  };
});

// Mock TipTapEditor: calls onEditorReady (new prop) with a minimal mock editor.
// This simulates the post-implementation behavior where TipTapEditor exposes
// the editor instance so the parent can render SearchPanel externally.
const mockEditor = {
  commands: {
    setSearchTerm: jest.fn(),
    setCaseSensitive: jest.fn(),
    nextSearchResult: jest.fn(),
    previousSearchResult: jest.fn(),
    setReplaceTerm: jest.fn(),
    replace: jest.fn(),
    replaceAll: jest.fn(),
  },
  storage: {
    searchAndReplace: { results: [], resultIndex: -1 },
  },
} as unknown as Editor;

// Capture the last props passed to TipTapEditor for assertion in tests.
let lastTipTapEditorProps: Record<string, unknown> = {};

jest.mock('../../EditorPanel/TipTapEditor', () => ({
  TipTapEditor: (
    props: Record<string, unknown> & { onEditorReady?: (editor: Editor | null) => void }
  ) => {
    lastTipTapEditorProps = props;
    const { onEditorReady } = props;
    React.useEffect(() => {
      if (onEditorReady) {
        onEditorReady(mockEditor);
      }
    }, [onEditorReady]);
    return <div data-testid="tiptap-editor" />;
  },
}));

jest.mock('../../HistoryView/HistoryView', () => ({
  HistoryView: () => <div data-testid="history-overlay" />,
}));

jest.mock('../../BacklinksPanel', () => ({
  BacklinksPanel: ({ onClose }: { onClose: () => void }) => (
    <div data-testid="backlinks-panel">
      <button onClick={onClose}>Close backlinks</button>
    </div>
  ),
}));

jest.mock('../TaskBreadcrumb', () => ({
  TaskBreadcrumb: () => <div data-testid="task-breadcrumb" />,
}));

jest.mock('../TaskDetailHeader', () => ({
  TaskDetailHeader: () => <div data-testid="task-detail-header" />,
}));

jest.mock('../TaskDetailMetadata', () => ({
  TaskDetailMetadata: () => <div data-testid="task-detail-metadata" />,
}));

jest.mock('../../TaskRelationshipsSection', () => ({
  TaskRelationshipsSection: () => <div data-testid="task-relationships" />,
}));

jest.mock('../../TaskCommentsSection', () => ({
  TaskCommentsSection: () => <div data-testid="task-comments" />,
}));

// ── Hook mocks ────────────────────────────────────────────────────────────────

const MOCK_TASK_ID = 'test-task-id-12345';

const mockTask: TaskCache = {
  id: MOCK_TASK_ID,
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
  typeId: null,
  color: null,
  parentTaskId: null,
  contentPreview: 'Test content',
  stateName: 'In Progress',
  stateColor: '#3b82f6',
  isTerminal: false,
  typeNames: [],
  childCount: 0,
  hasGrandchildren: false,
  hasGreatGrandchildren: false,
  hasUncompletedBlockers: false,
  blockerCount: 0,
  discoveredFromCount: 0,
  commentCount: 0,
  projectSlugPrefix: 'TEST',
};

const mockProject: ProjectCache = {
  id: 'project-1',
  name: 'Test Project',
  sdId: 'sd-1',
  folderId: null,
  slugPrefix: 'TEST',
  slugCounter: 1,
  boardPositions: {},
  color: null,
  emoji: null,
};

const mockStates: StateConfig[] = [
  { id: 'state-1', name: 'In Progress', color: '#3b82f6', order: 0, isTerminal: false },
];

const mockTypes: TypeConfig[] = [];

const allOn = {
  slug: true,
  typeBadge: true,
  tags: true,
  folderPath: true,
  priority: true,
  modifiedTime: true,
  relationships: true,
  discussion: true,
};

const mockUseProjectFieldVisibility = jest.fn((_projectId: string | null) => ({
  fieldVisibility: allOn,
  loading: false,
  setField: jest.fn(),
}));

// Wrapping jest.fn() lets individual tests override return values via mockReturnValue
const mockUseTask = jest.fn();
const mockUseProject = jest.fn();
const mockUseProjectStates = jest.fn();
const mockUseProjectTypes = jest.fn();

jest.mock('../../../hooks/useTasks', () => ({
  useTask: (...args: unknown[]) => mockUseTask(...args),
  useProject: (...args: unknown[]) => mockUseProject(...args),
  useProjectStates: (...args: unknown[]) => mockUseProjectStates(...args),
  useProjectTypes: (...args: unknown[]) => mockUseProjectTypes(...args),
  useProjectFieldVisibility: (projectId: string | null) => mockUseProjectFieldVisibility(projectId),
}));

// ── Setup ─────────────────────────────────────────────────────────────────────

beforeEach(() => {
  jest.clearAllMocks();
  lastTipTapEditorProps = {};
  mockUseTask.mockReturnValue({ task: mockTask, loading: false, error: null });
  mockUseProject.mockReturnValue({ project: mockProject, loading: false });
  mockUseProjectStates.mockReturnValue({ states: mockStates, loading: false });
  mockUseProjectTypes.mockReturnValue({ types: mockTypes, loading: false });
  mockUseProjectFieldVisibility.mockReturnValue({
    fieldVisibility: allOn,
    loading: false,
    setField: jest.fn(),
  });
  setWindowElectronAPI({
    task: {
      update: jest.fn().mockResolvedValue(undefined),
    },
  });
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('TaskDetailPanel', () => {
  // WCAG 2.4.11: the sticky toolbar must not cover a field focused by keyboard
  it('reserves scroll padding for the sticky toolbar so focused fields are not hidden', async () => {
    render(<TaskDetailPanel taskId={MOCK_TASK_ID} />);
    const scrollContainer = await screen.findByTestId('task-detail-scroll-container');
    expect(scrollContainer).toHaveStyle({ scrollPaddingTop: '56px' });
  });

  describe('SearchPanel positioning', () => {
    it('renders SearchPanel outside the scroll container when showSearchPanel is true', async () => {
      const { container } = render(
        <TaskDetailPanel
          taskId={MOCK_TASK_ID}
          showSearchPanel={true}
          onSearchPanelClose={jest.fn()}
        />
      );

      // SearchPanel must be visible (identified by its placeholder text)
      await waitFor(() => {
        expect(screen.getByPlaceholderText('Find in note...')).toBeInTheDocument();
      });

      const scrollContainer = container.querySelector(
        '[data-testid="task-detail-scroll-container"]'
      );
      expect(scrollContainer).toBeInTheDocument();

      const searchInput = screen.getByPlaceholderText('Find in note...');

      // SearchPanel must NOT be inside the scroll container — it must remain
      // visible as the description scrolls, anchored to the panel viewport.
      expect(scrollContainer).not.toContainElement(searchInput);
    });

    it('does not render SearchPanel when showSearchPanel is false', () => {
      render(<TaskDetailPanel taskId={MOCK_TASK_ID} />);

      expect(screen.queryByPlaceholderText('Find in note...')).not.toBeInTheDocument();
    });
  });

  describe('fieldVisibility', () => {
    it('shows relationships section when relationships=true', () => {
      render(<TaskDetailPanel taskId={MOCK_TASK_ID} />);
      expect(screen.getByTestId('task-relationships')).toBeInTheDocument();
    });

    it('hides relationships section when relationships=false', () => {
      mockUseProjectFieldVisibility.mockReturnValue({
        fieldVisibility: { ...allOn, relationships: false },
        loading: false,
        setField: jest.fn(),
      });

      render(<TaskDetailPanel taskId={MOCK_TASK_ID} />);
      expect(screen.queryByTestId('task-relationships')).not.toBeInTheDocument();
    });

    it('shows comments section when discussion=true', () => {
      render(<TaskDetailPanel taskId={MOCK_TASK_ID} />);
      expect(screen.getByTestId('task-comments')).toBeInTheDocument();
    });

    it('hides comments section when discussion=false', () => {
      mockUseProjectFieldVisibility.mockReturnValue({
        fieldVisibility: { ...allOn, discussion: false },
        loading: false,
        setField: jest.fn(),
      });

      render(<TaskDetailPanel taskId={MOCK_TASK_ID} />);
      expect(screen.queryByTestId('task-comments')).not.toBeInTheDocument();
    });
  });

  describe('backlinks panel', () => {
    it('renders backlinks panel when showBacklinksPanel=true', () => {
      render(
        <TaskDetailPanel
          taskId={MOCK_TASK_ID}
          showBacklinksPanel={true}
          onBacklinksPanelClose={jest.fn()}
        />
      );
      expect(screen.getByTestId('backlinks-panel')).toBeInTheDocument();
    });

    it('does not render backlinks panel when showBacklinksPanel=false', () => {
      render(<TaskDetailPanel taskId={MOCK_TASK_ID} />);
      expect(screen.queryByTestId('backlinks-panel')).not.toBeInTheDocument();
    });

    it('resizes the side panel after loading completes when showBacklinksPanel=true', async () => {
      // Start with all hooks returning loading=true (panel ref not yet mounted)
      mockUseTask.mockReturnValue({ task: null, loading: true, error: null });
      mockUseProject.mockReturnValue({ project: null, loading: true });
      mockUseProjectStates.mockReturnValue({ states: [], loading: true });
      mockUseProjectTypes.mockReturnValue({ types: [], loading: true });

      const { rerender } = render(
        <TaskDetailPanel taskId={MOCK_TASK_ID} showBacklinksPanel={true} />
      );

      // Panel is loading — side panel ref not available yet, resize not called
      expect(mockResize).not.toHaveBeenCalled();

      // Simulate loading completing
      mockUseTask.mockReturnValue({ task: mockTask, loading: false, error: null });
      mockUseProject.mockReturnValue({ project: mockProject, loading: false });
      mockUseProjectStates.mockReturnValue({ states: mockStates, loading: false });
      mockUseProjectTypes.mockReturnValue({ types: mockTypes, loading: false });
      rerender(<TaskDetailPanel taskId={MOCK_TASK_ID} showBacklinksPanel={true} />);

      // After loading, the effect re-runs and resize() must be called
      await waitFor(() => {
        expect(mockResize).toHaveBeenCalled();
      });
    });

    it('does not call resize when showBacklinksPanel=false and loading completes', async () => {
      mockUseTask.mockReturnValue({ task: null, loading: true, error: null });
      mockUseProject.mockReturnValue({ project: null, loading: true });
      mockUseProjectStates.mockReturnValue({ states: [], loading: true });
      mockUseProjectTypes.mockReturnValue({ types: [], loading: true });

      const { rerender } = render(<TaskDetailPanel taskId={MOCK_TASK_ID} />);

      mockUseTask.mockReturnValue({ task: mockTask, loading: false, error: null });
      mockUseProject.mockReturnValue({ project: mockProject, loading: false });
      mockUseProjectStates.mockReturnValue({ states: mockStates, loading: false });
      mockUseProjectTypes.mockReturnValue({ types: mockTypes, loading: false });
      rerender(<TaskDetailPanel taskId={MOCK_TASK_ID} />);

      await waitFor(() => {
        expect(mockCollapse).toHaveBeenCalled();
      });
      expect(mockResize).not.toHaveBeenCalled();
    });

    it('calls onBacklinksPanelClose when close button is clicked', async () => {
      const onBacklinksPanelClose = jest.fn();
      render(
        <TaskDetailPanel
          taskId={MOCK_TASK_ID}
          showBacklinksPanel={true}
          onBacklinksPanelClose={onBacklinksPanelClose}
        />
      );

      const closeBtn = screen.getByText('Close backlinks');
      closeBtn.click();
      expect(onBacklinksPanelClose).toHaveBeenCalled();
    });
  });

  describe('editor toolbar scroll behavior', () => {
    it('passes stickyToolbar=true to TipTapEditor so the toolbar stays visible when scrolling', () => {
      render(<TaskDetailPanel taskId={MOCK_TASK_ID} />);
      // The task editor must request a sticky toolbar so it doesn't scroll off
      // screen as the task description grows.
      expect(lastTipTapEditorProps['stickyToolbar']).toBe(true);
    });
  });

  describe('history panel', () => {
    it('renders history overlay when showHistoryPanel=true', () => {
      render(
        <TaskDetailPanel
          taskId={MOCK_TASK_ID}
          showHistoryPanel={true}
          onHistoryPanelClose={jest.fn()}
        />
      );
      expect(screen.getByTestId('history-overlay')).toBeInTheDocument();
    });

    it('does not render history overlay when showHistoryPanel=false', () => {
      render(<TaskDetailPanel taskId={MOCK_TASK_ID} />);
      expect(screen.queryByTestId('history-overlay')).not.toBeInTheDocument();
    });
  });
});
