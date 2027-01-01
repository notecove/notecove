/**
 * Accessibility test for QuickSearchDialog's results list (axe "list" rule,
 * WCAG 1.3.1): List directly contained a wrapping <div> (for the optional
 * section header) around each ListItemButton instead of only <li> children.
 */

import { render, act, waitFor, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { QuickSearchDialog } from '../QuickSearchDialog';
import { setWindowElectronAPI } from '../../../__tests__/test-utils';
import { expectNoA11yViolations } from '../../../__tests__/a11y-test-utils';
import type { UnifiedSearchResult } from '@notecove/shared';

const mockSearchUnified = jest.fn().mockResolvedValue([]);
const mockGetRecentlyModified = jest.fn().mockResolvedValue([]);
const mockGetMetadata = jest.fn();
const mockTaskGet = jest.fn();

const mockElectronAPI = {
  note: {
    searchUnified: mockSearchUnified,
    getRecentlyModified: mockGetRecentlyModified,
    getMetadata: mockGetMetadata,
  },
  task: {
    get: mockTaskGet,
  },
  folder: {
    get: jest.fn().mockResolvedValue(null),
  },
};

const mockTaskResult: UnifiedSearchResult = {
  type: 'task',
  taskId: 'task-1',
  noteId: 'task-1',
  title: 'My Test Task',
  snippet: 'Task description',
  rank: 2,
  projectId: 'project-1',
  projectSlugPrefix: 'NOTE',
  stateId: 'state-1',
  stateName: 'Doing',
  stateColor: '#0088ff',
  priority: 3 as const,
  folderId: 'folder-1',
  created: Date.now(),
  modified: Date.now(),
  sdId: 'sd-1',
};

beforeEach(() => {
  jest.clearAllMocks();
  setWindowElectronAPI(mockElectronAPI);
  mockGetMetadata.mockResolvedValue({
    id: 'note-1',
    title: 'Recently Opened Note',
    folderId: 'folder-1',
  });
  mockGetRecentlyModified.mockResolvedValue([mockTaskResult]);
});

const defaultProps = {
  open: true,
  onClose: jest.fn(),
  onSelectNote: jest.fn(),
  onSelectTask: jest.fn(),
  recentItems: [{ id: 'note-1', type: 'note' as const }],
};

describe('QuickSearchDialog accessibility', () => {
  it('has no axe violations with both "Recently Opened" and "Recently Modified" sections shown', async () => {
    // MUI's Dialog renders via a React Portal to document.body, not into RTL's
    // default container, so the scan target must be baseElement.
    const { baseElement } = await act(async () => render(<QuickSearchDialog {...defaultProps} />));

    await waitFor(() => {
      expect(screen.getByText('Recently Opened Note')).toBeInTheDocument();
      expect(screen.getByText('My Test Task')).toBeInTheDocument();
    });

    await expectNoA11yViolations(baseElement);
  });
});
