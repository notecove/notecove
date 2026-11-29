/**
 * TaskDetailPanel Tests
 *
 * Covers layout and behavioral properties of the TaskDetailPanel,
 * particularly the SearchPanel positioning fix.
 */

import React from 'react';
import { render, screen, waitFor, fireEvent, within, act } from '@testing-library/react';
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

jest.mock('../../AttachmentsPanel', () => ({
  AttachmentsPanel: ({ itemType, onClose }: { itemType: 'note' | 'task'; onClose: () => void }) => (
    <div data-testid="attachments-panel" data-item-type={itemType}>
      <button onClick={onClose}>Close attachments</button>
    </div>
  ),
}));

jest.mock('../TaskBreadcrumb', () => ({
  TaskBreadcrumb: () => <div data-testid="task-breadcrumb" />,
}));

jest.mock('../TaskDetailHeader', () => ({
  TaskDetailHeader: ({ onJumpToComments }: { onJumpToComments?: () => void }) => (
    <div data-testid="task-detail-header">
      {onJumpToComments && <button onClick={onJumpToComments}>Jump to comments</button>}
    </div>
  ),
}));

// The mock calls onUpdate with the exact payload shapes TaskDetailMetadata's
// real handlers produce (see TaskDetailMetadata.tsx), so TaskDetailPanel's
// interception logic is exercised without re-driving the real MUI Select —
// that wiring is already covered by TaskDetailMetadata.test.tsx.
jest.mock('../TaskDetailMetadata', () => ({
  TaskDetailMetadata: ({ onUpdate }: { onUpdate: (updates: Record<string, unknown>) => void }) => (
    <div data-testid="task-detail-metadata">
      <button onClick={() => onUpdate({ stateId: 'state-2' })}>Change State</button>
      <button onClick={() => onUpdate({ title: 'Renamed' })}>Change Title</button>
    </div>
  ),
}));

jest.mock('../../TaskRelationshipsSection', () => ({
  TaskRelationshipsSection: () => <div data-testid="task-relationships" />,
}));

// forwardRef mock so tests can drive hasUnsavedDraft() the same way the real
// TaskCommentsSection does (via a ref), by typing into a real input whose
// value is exposed through the imperative handle.
jest.mock('../../TaskCommentsSection', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ReactModule = require('react') as typeof import('react');
  return {
    TaskCommentsSection: ReactModule.forwardRef(function MockTaskCommentsSection(
      _props: unknown,
      ref: React.Ref<{ hasUnsavedDraft: () => boolean }>
    ) {
      const [draft, setDraft] = ReactModule.useState('');
      ReactModule.useImperativeHandle(ref, () => ({
        hasUnsavedDraft: () => draft.trim().length > 0,
      }));
      return (
        <div data-testid="task-comments">
          <input
            aria-label="new comment"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
        </div>
      );
    }),
  };
});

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
  typeIds: [],
  parentTaskId: null,
  position: null,
  listPosition: null,
  folderListPosition: null,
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
  assigneeId: null,
  projectSlugPrefix: 'TEST',
  slug: {
    full: 'TEST-tes:t-task-id-12345',
    short: 'TEST-tes',
    uniquePrefix: 'tes',
    rest: 't-task-id-12345',
  },
};

const mockProject: ProjectCache = {
  id: 'project-1',
  name: 'Test Project',
  description: null,
  sdId: 'sd-1',
  defaultFolderId: null,
  slugPrefix: 'TEST',
  created: 1704067200000,
  modified: 1704153600000,
  deleted: false,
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

let mockTaskUpdate: jest.Mock;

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
  mockTaskUpdate = jest.fn().mockResolvedValue(undefined);
  setWindowElectronAPI({
    task: {
      update: mockTaskUpdate,
    },
    // Default to the "warn" (unset) state; individual tests override this to
    // exercise the preference-off bypass.
    appState: {
      get: jest.fn().mockResolvedValue(undefined),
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

  describe('attachments panel (gh#106, Phase 5)', () => {
    const clickAttachmentsToggle = () => {
      act(() => {
        (lastTipTapEditorProps['onAttachmentsPanelClick'] as () => void)();
      });
    };

    it('does not render the attachments panel initially', () => {
      render(<TaskDetailPanel taskId={MOCK_TASK_ID} />);
      expect(screen.queryByTestId('attachments-panel')).not.toBeInTheDocument();
    });

    it('passes an onAttachmentsPanelClick handler to TipTapEditor that opens the attachments panel for the task', () => {
      render(<TaskDetailPanel taskId={MOCK_TASK_ID} />);

      expect(lastTipTapEditorProps['onAttachmentsPanelClick']).toBeInstanceOf(Function);
      clickAttachmentsToggle();

      const panel = screen.getByTestId('attachments-panel');
      expect(panel).toBeInTheDocument();
      expect(panel).toHaveAttribute('data-item-type', 'task');
    });

    it('closes the attachments panel when its close button is clicked', () => {
      render(<TaskDetailPanel taskId={MOCK_TASK_ID} />);

      clickAttachmentsToggle();
      expect(screen.getByTestId('attachments-panel')).toBeInTheDocument();

      fireEvent.click(screen.getByText('Close attachments'));
      expect(screen.queryByTestId('attachments-panel')).not.toBeInTheDocument();
    });

    it('toggles the attachments panel closed on a second click', () => {
      render(<TaskDetailPanel taskId={MOCK_TASK_ID} />);

      clickAttachmentsToggle();
      expect(screen.getByTestId('attachments-panel')).toBeInTheDocument();

      clickAttachmentsToggle();
      expect(screen.queryByTestId('attachments-panel')).not.toBeInTheDocument();
    });
  });

  describe('backlinks/attachments mutual exclusivity (gh#9c)', () => {
    const clickAttachmentsToggle = () => {
      act(() => {
        (lastTipTapEditorProps['onAttachmentsPanelClick'] as () => void)();
      });
    };

    it('closes the attachments panel once the backlinks panel opens', () => {
      const { rerender } = render(
        <TaskDetailPanel taskId={MOCK_TASK_ID} showBacklinksPanel={false} />
      );

      clickAttachmentsToggle();
      expect(screen.getByTestId('attachments-panel')).toBeInTheDocument();

      rerender(<TaskDetailPanel taskId={MOCK_TASK_ID} showBacklinksPanel={true} />);

      expect(screen.queryByTestId('attachments-panel')).not.toBeInTheDocument();
      expect(screen.getByTestId('backlinks-panel')).toBeInTheDocument();
    });

    it('asks the backlinks panel to close when attachments is opened while backlinks is showing', () => {
      const onBacklinksPanelClose = jest.fn();
      render(
        <TaskDetailPanel
          taskId={MOCK_TASK_ID}
          showBacklinksPanel={true}
          onBacklinksPanelClose={onBacklinksPanelClose}
        />
      );

      expect(screen.getByTestId('backlinks-panel')).toBeInTheDocument();

      clickAttachmentsToggle();

      expect(onBacklinksPanelClose).toHaveBeenCalled();
      expect(screen.getByTestId('attachments-panel')).toBeInTheDocument();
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

  describe('jump to comments scroll (GH #98)', () => {
    it('scrolls the comments section into view when the header requests a jump', () => {
      const scrollIntoViewMock = jest.fn();
      Element.prototype.scrollIntoView = scrollIntoViewMock;

      render(<TaskDetailPanel taskId={MOCK_TASK_ID} />);

      fireEvent.click(screen.getByText('Jump to comments'));

      expect(scrollIntoViewMock).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
    });
  });

  describe('scroll-to-top button (GH #98)', () => {
    function setLayout(el: HTMLElement, offsetTop: number, offsetHeight: number) {
      Object.defineProperty(el, 'offsetTop', { configurable: true, value: offsetTop });
      Object.defineProperty(el, 'offsetHeight', { configurable: true, value: offsetHeight });
    }

    it('is hidden before scrolling, appears after scrolling past the metadata block, scrolls to top when clicked, and hides again once scrolled back', () => {
      render(<TaskDetailPanel taskId={MOCK_TASK_ID} />);

      const scrollContainer = screen.getByTestId('task-detail-scroll-container');
      const metadataBox = screen.getByTestId('task-metadata-box');
      setLayout(metadataBox, 100, 300); // bottom edge at 400

      expect(screen.queryByLabelText('Scroll to top')).not.toBeInTheDocument();

      // At the threshold — still hidden (must scroll PAST the metadata block, not just to its edge).
      Object.defineProperty(scrollContainer, 'scrollTop', { configurable: true, value: 400 });
      fireEvent.scroll(scrollContainer);
      expect(screen.queryByLabelText('Scroll to top')).not.toBeInTheDocument();

      // Past the threshold — button appears.
      Object.defineProperty(scrollContainer, 'scrollTop', { configurable: true, value: 401 });
      fireEvent.scroll(scrollContainer);
      const scrollToTopButton = screen.getByLabelText('Scroll to top');
      expect(scrollToTopButton).toBeInTheDocument();

      const scrollTo = jest.fn();
      scrollContainer.scrollTo = scrollTo;
      fireEvent.click(scrollToTopButton);
      expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });

      // Scrolling back up hides it again.
      Object.defineProperty(scrollContainer, 'scrollTop', { configurable: true, value: 0 });
      fireEvent.scroll(scrollContainer);
      expect(screen.queryByLabelText('Scroll to top')).not.toBeInTheDocument();
    });

    it('appears as soon as the metadata (state/type pulldowns) scrolls off, even before the description editor does (GH #105)', () => {
      render(<TaskDetailPanel taskId={MOCK_TASK_ID} />);

      const scrollContainer = screen.getByTestId('task-detail-scroll-container');
      const metadataBox = screen.getByTestId('task-metadata-box');
      const descriptionBox = screen.getByTestId('task-description-box');
      // Metadata (state/type pulldowns) sits above the description editor and
      // is much shorter, so its bottom edge is reached well before the
      // editor's — the button must appear at that earlier point, not wait
      // for the much-taller description editor to scroll off too.
      setLayout(metadataBox, 0, 100); // bottom edge at 100
      setLayout(descriptionBox, 100, 300); // bottom edge at 400

      Object.defineProperty(scrollContainer, 'scrollTop', { configurable: true, value: 150 });
      fireEvent.scroll(scrollContainer);
      expect(screen.getByLabelText('Scroll to top')).toBeInTheDocument();
    });

    it('hides again when navigating to a different task while still showing', () => {
      const { rerender } = render(<TaskDetailPanel taskId={MOCK_TASK_ID} />);

      const scrollContainer = screen.getByTestId('task-detail-scroll-container');
      const metadataBox = screen.getByTestId('task-metadata-box');
      setLayout(metadataBox, 100, 300); // bottom edge at 400

      Object.defineProperty(scrollContainer, 'scrollTop', { configurable: true, value: 401 });
      fireEvent.scroll(scrollContainer);
      expect(screen.getByLabelText('Scroll to top')).toBeInTheDocument();

      rerender(<TaskDetailPanel taskId="test-task-id-99999" />);

      expect(screen.queryByLabelText('Scroll to top')).not.toBeInTheDocument();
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

  describe('unsaved comment warning on state change (GH #79)', () => {
    function typeIntoNewCommentBox(text: string) {
      fireEvent.change(screen.getByLabelText('new comment'), { target: { value: text } });
    }

    it('shows the warning dialog instead of applying the change when there is an unsaved draft', async () => {
      render(<TaskDetailPanel taskId={MOCK_TASK_ID} />);
      typeIntoNewCommentBox('a draft comment');

      fireEvent.click(screen.getByText('Change State'));

      expect(await screen.findByRole('dialog', { name: 'Unsaved Comment' })).toBeInTheDocument();
      expect(mockTaskUpdate).not.toHaveBeenCalled();
    });

    it('Cancel closes the dialog and leaves stateId unchanged', async () => {
      render(<TaskDetailPanel taskId={MOCK_TASK_ID} />);
      typeIntoNewCommentBox('a draft comment');
      fireEvent.click(screen.getByText('Change State'));

      const dialog = await screen.findByRole('dialog', { name: 'Unsaved Comment' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(mockTaskUpdate).not.toHaveBeenCalled();
    });

    it('Change State Anyway applies the stateId update and leaves the draft text in the box', async () => {
      render(<TaskDetailPanel taskId={MOCK_TASK_ID} />);
      typeIntoNewCommentBox('a draft comment');
      fireEvent.click(screen.getByText('Change State'));

      const dialog = await screen.findByRole('dialog', { name: 'Unsaved Comment' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Change State Anyway' }));

      await waitFor(() => {
        expect(mockTaskUpdate).toHaveBeenCalledWith(MOCK_TASK_ID, { stateId: 'state-2' });
      });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByLabelText('new comment')).toHaveValue('a draft comment');
    });

    it('applies the state change immediately with no dialog when there is no unsaved draft', async () => {
      render(<TaskDetailPanel taskId={MOCK_TASK_ID} />);

      fireEvent.click(screen.getByText('Change State'));

      await waitFor(() => {
        expect(mockTaskUpdate).toHaveBeenCalledWith(MOCK_TASK_ID, { stateId: 'state-2' });
      });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('applies the state change immediately with no dialog when the preference is off', async () => {
      setWindowElectronAPI({
        task: { update: mockTaskUpdate },
        appState: { get: jest.fn().mockResolvedValue('false') },
      });
      render(<TaskDetailPanel taskId={MOCK_TASK_ID} />);
      typeIntoNewCommentBox('a draft comment');

      fireEvent.click(screen.getByText('Change State'));

      await waitFor(() => {
        expect(mockTaskUpdate).toHaveBeenCalledWith(MOCK_TASK_ID, { stateId: 'state-2' });
      });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('does not show the dialog for a non-stateId update, even with an unsaved draft', async () => {
      render(<TaskDetailPanel taskId={MOCK_TASK_ID} />);
      typeIntoNewCommentBox('a draft comment');

      fireEvent.click(screen.getByText('Change Title'));

      await waitFor(() => {
        expect(mockTaskUpdate).toHaveBeenCalledWith(MOCK_TASK_ID, { title: 'Renamed' });
      });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });
});
