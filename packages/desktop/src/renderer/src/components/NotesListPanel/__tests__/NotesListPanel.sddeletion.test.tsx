/**
 * NotesListPanel SD Deletion Handling Tests
 *
 * Tests for Storage Directory deletion behavior.
 * Extracted from NotesListPanel.test.tsx for modularity.
 */

import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NotesListPanel } from '../NotesListPanel';
import {
  mockElectronAPI,
  defaultProps,
  TestWrapper,
  setupMocks,
  sdUpdatedCallbacks,
} from './test-utils';

describe('NotesListPanel - SD Deletion Handling', () => {
  beforeEach(() => {
    setupMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('should clear notes list when viewing deleted SD', async () => {
    jest.useRealTimers();

    const mockNotes = [
      {
        id: 'note1',
        title: 'Test Note',
        sdId: 'sd-to-delete',
        folderId: null,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: 'Test content',
        contentText: 'Test content text',
      },
    ];

    mockElectronAPI.note.list.mockResolvedValue(mockNotes);
    mockElectronAPI.appState.get.mockImplementation((key: string) => {
      if (key === 'selectedFolderId') return Promise.resolve('all-notes');
      if (key === 'searchQuery') return Promise.resolve(null);
      return Promise.resolve(null);
    });

    render(
      <NotesListPanel {...defaultProps} activeSdId="sd-to-delete" selectedFolderId="all-notes" />
    );

    // Wait for notes to load
    await waitFor(() => {
      expect(screen.getByText('Test Note')).toBeInTheDocument();
    });

    // Simulate SD deletion
    sdUpdatedCallbacks.forEach((cb) => {
      cb({ operation: 'delete', sdId: 'sd-to-delete' });
    });

    // Notes should be cleared
    await waitFor(() => {
      expect(screen.queryByText('Test Note')).not.toBeInTheDocument();
    });
  });

  it('should not clear notes when different SD is deleted', async () => {
    jest.useRealTimers();

    const mockNotes = [
      {
        id: 'note1',
        title: 'Test Note',
        sdId: 'my-sd',
        folderId: null,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: 'Test content',
        contentText: 'Test content text',
      },
    ];

    mockElectronAPI.note.list.mockResolvedValue(mockNotes);
    mockElectronAPI.appState.get.mockImplementation((key: string) => {
      if (key === 'selectedFolderId') return Promise.resolve('all-notes');
      if (key === 'searchQuery') return Promise.resolve(null);
      return Promise.resolve(null);
    });

    render(<NotesListPanel {...defaultProps} activeSdId="my-sd" selectedFolderId="all-notes" />, {
      wrapper: TestWrapper,
    });

    // Wait for notes to load
    await waitFor(() => {
      expect(screen.getByText('Test Note')).toBeInTheDocument();
    });

    // Simulate a DIFFERENT SD being deleted
    sdUpdatedCallbacks.forEach((cb) => {
      cb({ operation: 'delete', sdId: 'other-sd' });
    });

    // Wait a bit and verify notes are still there
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByText('Test Note')).toBeInTheDocument();
  });
});
