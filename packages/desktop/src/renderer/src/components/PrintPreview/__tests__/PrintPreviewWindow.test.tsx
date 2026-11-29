/**
 * PrintPreviewWindow Component Tests — task support (gh#104, Phase 3).
 *
 * Covers the new taskId-scoped rendering path: fetching body content via
 * export.getTasksForExport, metadata via task.get, and rendering a
 * state/priority/assignee/project/type header above the body.
 */

import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { PrintPreviewWindow } from '../PrintPreviewWindow';
import type { JSONContent } from '@tiptap/core';

const mockGetNotesForExport = jest.fn();
const mockGetTasksForExport = jest.fn();
const mockTaskGet = jest.fn();
const mockCommentGetThreads = jest.fn().mockResolvedValue([]);
const mockCommentGetReplies = jest.fn().mockResolvedValue([]);
const mockMediaGetByRef = jest.fn().mockResolvedValue(null);
const mockThumbnailGetDataUrl = jest.fn().mockResolvedValue(null);
const mockImageGetDataUrl = jest.fn().mockResolvedValue(null);

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    export: {
      getNotesForExport: mockGetNotesForExport,
      getTasksForExport: mockGetTasksForExport,
    },
    task: {
      get: mockTaskGet,
    },
    comment: {
      getThreads: mockCommentGetThreads,
      getReplies: mockCommentGetReplies,
    },
    media: {
      getByRef: mockMediaGetByRef,
    },
    thumbnail: {
      getDataUrl: mockThumbnailGetDataUrl,
    },
    image: {
      getDataUrl: mockImageGetDataUrl,
    },
  },
});

function makeTaskContent(bodyText: string): JSONContent {
  return {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: bodyText }] }],
  };
}

function makeTaskForExport(content: JSONContent) {
  return {
    id: 'task-1',
    title: 'Write the report',
    folderId: null,
    sdId: 'sd-1',
    content,
    isEmpty: false,
    pinned: false,
    created: 0,
    modified: 0,
  };
}

function makeTaskCache() {
  return {
    id: 'task-1',
    title: 'Write the report',
    sdId: 'sd-1',
    folderId: null,
    created: 0,
    modified: 0,
    deleted: false,
    pinned: false,
    projectId: 'proj-1',
    stateId: 'state-1',
    priority: 2 as const,
    typeId: null,
    typeIds: [],
    parentTaskId: null,
    position: null,
    listPosition: null,
    folderListPosition: null,
    contentPreview: '',
    stateName: 'In Progress',
    stateColor: '#2196f3',
    isTerminal: false,
    typeNames: ['Bug'],
    childCount: 0,
    hasGrandchildren: false,
    hasGreatGrandchildren: false,
    hasUncompletedBlockers: false,
    blockerCount: 0,
    discoveredFromCount: 0,
    commentCount: 0,
    projectSlugPrefix: 'CLAU',
    assigneeId: 'andy',
    slug: { full: 'CLAU-1', short: 'CLAU-1', uniquePrefix: 'CLAU-1', rest: '' },
  };
}

describe('PrintPreviewWindow — task support', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCommentGetThreads.mockResolvedValue([]);
    mockCommentGetReplies.mockResolvedValue([]);
    mockMediaGetByRef.mockResolvedValue(null);
    mockThumbnailGetDataUrl.mockResolvedValue(null);
    mockImageGetDataUrl.mockResolvedValue(null);
  });

  it('shows loading state initially when given a taskId', () => {
    mockGetTasksForExport.mockReturnValue(new Promise(() => {})); // never resolves
    render(<PrintPreviewWindow taskId="task-1" />);
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
  });

  it('fetches body via export.getTasksForExport, not getNotesForExport', async () => {
    mockGetTasksForExport.mockResolvedValue([makeTaskForExport(makeTaskContent('Body text'))]);
    mockTaskGet.mockResolvedValue(makeTaskCache());
    render(<PrintPreviewWindow taskId="task-1" />);
    await waitFor(() => expect(screen.getByText('Body text')).toBeInTheDocument());
    expect(mockGetTasksForExport).toHaveBeenCalledWith(['task-1']);
    expect(mockGetNotesForExport).not.toHaveBeenCalled();
  });

  it('shows error when task not found', async () => {
    mockGetTasksForExport.mockResolvedValue([]);
    mockTaskGet.mockResolvedValue(makeTaskCache());
    render(<PrintPreviewWindow taskId="task-1" />);
    await waitFor(() => expect(screen.getByText(/task not found/i)).toBeInTheDocument());
  });

  it('renders a metadata header with title, state, priority, assignee, project, and type', async () => {
    mockGetTasksForExport.mockResolvedValue([makeTaskForExport(makeTaskContent('Body text'))]);
    mockTaskGet.mockResolvedValue(makeTaskCache());
    render(<PrintPreviewWindow taskId="task-1" />);
    await waitFor(() => expect(screen.getByText('Body text')).toBeInTheDocument());

    expect(screen.getByText('Write the report')).toBeInTheDocument();
    expect(screen.getByText('In Progress')).toBeInTheDocument();
    expect(screen.getByText(/high/i)).toBeInTheDocument();
    expect(screen.getByText(/andy/i)).toBeInTheDocument();
    expect(screen.getByText('CLAU')).toBeInTheDocument();
    expect(screen.getByText('Bug')).toBeInTheDocument();
  });

  it('renders the metadata title as an h2 heading', async () => {
    mockGetTasksForExport.mockResolvedValue([makeTaskForExport(makeTaskContent('Body text'))]);
    mockTaskGet.mockResolvedValue(makeTaskCache());
    render(<PrintPreviewWindow taskId="task-1" />);
    await waitFor(() =>
      expect(
        screen.getByRole('heading', { level: 2, name: 'Write the report' })
      ).toBeInTheDocument()
    );
  });

  it('fetches comments by taskId via comment.getThreads', async () => {
    mockGetTasksForExport.mockResolvedValue([makeTaskForExport(makeTaskContent('Body text'))]);
    mockTaskGet.mockResolvedValue(makeTaskCache());
    render(<PrintPreviewWindow taskId="task-1" />);
    await waitFor(() => expect(screen.getByText('Body text')).toBeInTheDocument());
    expect(mockCommentGetThreads).toHaveBeenCalledWith('task-1');
  });
});
