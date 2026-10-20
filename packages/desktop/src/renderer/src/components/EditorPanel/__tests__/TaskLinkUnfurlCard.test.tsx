/**
 * Tests for TaskLinkUnfurlCard — the trimmed, read-only card shown in place
 * of a task-link chip when unfurled (GH #57, Step 3).
 *
 * Reuses TaskCard's field rendering (slug, title, state, priority, type,
 * tags, pinned, folder path) but excludes relationships (blockers/children)
 * and comments, since this is a single-task, read-only view.
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider, createTheme } from '@mui/material';
import * as Y from 'yjs';
import { TaskLinkUnfurlCard } from '../TaskLinkUnfurlCard';
import type { TaskCardData } from '../../TaskCard/TaskCard';

// The card now embeds a read-only TaskUnfurlBodyEditor (GH #57, Step 6), which needs
// window.electronAPI.note for its load/sync/unload lifecycle. The resolved value must be a
// real (if content-free) Yjs update - a zero-length Uint8Array is not decodable and would
// otherwise surface as an unhandled rejection in useTaskUnfurlBodySync.
Object.defineProperty(window, 'electronAPI', {
  value: {
    note: {
      loadAndGetState: jest.fn().mockResolvedValue(Y.encodeStateAsUpdate(new Y.Doc())),
      onUpdated: jest.fn().mockReturnValue(() => {}),
      unload: jest.fn().mockResolvedValue(undefined),
    },
  },
  writable: true,
});

// jsdom has no layout; ProseMirror's scrollIntoView/positioning needs these.
const emptyRect = { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 };
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => emptyRect as DOMRect;
(globalThis as unknown as { IntersectionObserver: unknown }).IntersectionObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const theme = createTheme();

const baseTask: TaskCardData = {
  id: 'task-1',
  title: 'Fix the thing',
  projectSlugPrefix: 'CLAU',
  slug: { full: 'CLAU-abc:123', short: 'CLAU-abc', uniquePrefix: 'abc', rest: '123' },
  stateId: 'doing',
  stateName: 'Doing',
  stateColor: '#3B82F6',
  priority: 2,
  typeNames: ['bug'],
  hasUncompletedBlockers: true,
  childCount: 3,
  modified: Date.now(),
  isTerminal: false,
  pinned: true,
  hasDescription: true,
  folderPath: 'Projects / Work',
  tags: [{ id: 't1', name: 'urgent' }],
  commentCount: 5,
};

function renderCard(props: {
  task: TaskCardData | null;
  taskId?: string;
  onGoToTicket?: () => void;
  onCollapse?: () => void;
}) {
  return render(
    <ThemeProvider theme={theme}>
      <TaskLinkUnfurlCard
        task={props.task}
        taskId={props.taskId ?? 'task-1'}
        onGoToTicket={props.onGoToTicket ?? jest.fn()}
        onCollapse={props.onCollapse ?? jest.fn()}
      />
    </ThemeProvider>
  );
}

describe('TaskLinkUnfurlCard', () => {
  it('renders the reused TaskCard fields: slug, state, priority, type, tags, pinned, folder path', () => {
    renderCard({ task: baseTask });

    expect(screen.getByText('CLAU-abc')).toBeInTheDocument();
    expect(screen.getByTestId('task-state-dot')).toBeInTheDocument();
    expect(screen.getByText('Fix the thing')).toBeInTheDocument();
    expect(screen.getByText('bug')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Priority 2 of 5' })).toBeInTheDocument();
    expect(screen.getByText('#urgent')).toBeInTheDocument();
    expect(screen.getByLabelText('Pinned')).toBeInTheDocument();
    expect(screen.getByText('Projects / Work')).toBeInTheDocument();
  });

  it('does not render relationships (blockers/children) or comments', () => {
    renderCard({ task: baseTask });

    expect(screen.queryByLabelText('Has uncompleted blockers')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/subtask/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/comment/)).not.toBeInTheDocument();
  });

  it('calls onGoToTicket when "Go to ticket" is clicked', () => {
    const onGoToTicket = jest.fn();
    renderCard({ task: baseTask, onGoToTicket });

    screen.getByRole('button', { name: 'Go to ticket' }).click();
    expect(onGoToTicket).toHaveBeenCalledTimes(1);
  });

  it('calls onCollapse when "Collapse" is clicked', () => {
    const onCollapse = jest.fn();
    renderCard({ task: baseTask, onCollapse });

    screen.getByRole('button', { name: 'Collapse' }).click();
    expect(onCollapse).toHaveBeenCalledTimes(1);
  });

  it('marks the Collapse control as aria-expanded, reflecting the card is open', () => {
    renderCard({ task: baseTask });

    expect(screen.getByRole('button', { name: 'Collapse' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
  });

  it('exposes the card as a labelled group naming the task', () => {
    renderCard({ task: baseTask });

    expect(screen.getByRole('group', { name: 'Unfurled task: Fix the thing' })).toBeInTheDocument();
  });

  it('renders a deleted-task placeholder with only a Collapse control when task is null', () => {
    const onGoToTicket = jest.fn();
    renderCard({ task: null, onGoToTicket });

    expect(screen.getByRole('group', { name: 'Deleted task' })).toBeInTheDocument();
    expect(screen.getByText(/deleted/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Go to ticket' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Collapse' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
  });

  it('calls onCollapse from the deleted placeholder', () => {
    const onCollapse = jest.fn();
    renderCard({ task: null, onCollapse });

    screen.getByRole('button', { name: 'Collapse' }).click();
    expect(onCollapse).toHaveBeenCalledTimes(1);
  });

  it('mounts the embedded read-only body editor for a live task', () => {
    renderCard({ task: baseTask, taskId: 'task-1' });

    expect(screen.getByTestId('task-unfurl-body')).toBeInTheDocument();
  });

  it('does not mount the body editor for the deleted-task placeholder', () => {
    renderCard({ task: null, taskId: 'task-1' });

    expect(screen.queryByTestId('task-unfurl-body')).not.toBeInTheDocument();
  });
});
