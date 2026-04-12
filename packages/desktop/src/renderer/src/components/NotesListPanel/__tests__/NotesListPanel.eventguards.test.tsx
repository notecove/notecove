/**
 * NotesListPanel Event Guard Tests
 *
 * The `'note.modified'` IPC channel is overloaded: onPinned, onMoved, and
 * onTitleUpdated all listen to the same channel. When a title-update fires
 * with {noteId, title, modified} (no `pinned`, no `newFolderId`), the
 * onPinned handler must NOT apply `pinned: undefined` to the note, and the
 * onMoved handler must NOT apply `folderId: undefined`.
 */

import { render, screen, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NotesListPanel } from '../NotesListPanel';
import {
  mockElectronAPI,
  defaultProps,
  TestWrapper,
  setupMocks,
  notePinnedCallbacks,
  noteMovedCallbacks,
} from './test-utils';

describe('NotesListPanel - event payload guards', () => {
  beforeEach(() => {
    setupMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('onPinned with missing pinned field should not clear note pin status', async () => {
    jest.useRealTimers();

    const pinnedNote = {
      id: 'note1',
      title: 'Pinned Note',
      sdId: 'default',
      folderId: 'folder-123',
      created: Date.now(),
      modified: Date.now(),
      deleted: false,
      pinned: true,
      contentPreview: 'content',
      contentText: 'content text',
    };

    mockElectronAPI.note.list.mockResolvedValue([pinnedNote]);

    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="all-notes" />, {
      wrapper: TestWrapper,
    });

    // Wait for pinned note to appear with pin icon (data-testid could vary; check via aria or text)
    await waitFor(() => {
      expect(screen.getByText('Pinned Note')).toBeInTheDocument();
    });

    // Simulate a title-update event arriving via the onPinned channel —
    // this is what happens in production when 'note.modified' fires for a
    // content/title save: the payload has no `pinned` field.
    act(() => {
      notePinnedCallbacks.forEach((cb) =>
        cb({ noteId: 'note1', pinned: undefined as unknown as boolean })
      );
    });

    // The PushPin icon should still be rendered (note.pinned must remain true)
    await waitFor(() => {
      // Pin icon is rendered as an SVG with title "PushPin" by MUI
      const pinIcons = document.querySelectorAll('[data-testid="PushPinIcon"]');
      expect(pinIcons.length).toBeGreaterThan(0);
    });

    unmount();
  });

  it('onMoved with missing newFolderId should not clear note folderId in all-notes view', async () => {
    jest.useRealTimers();

    const noteInFolder = {
      id: 'note1',
      title: 'Folder Note',
      sdId: 'default',
      folderId: 'folder-123',
      created: Date.now(),
      modified: Date.now(),
      deleted: false,
      pinned: false,
      contentPreview: 'content',
      contentText: 'content text',
    };

    mockElectronAPI.note.list.mockResolvedValue([noteInFolder]);

    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="all-notes" />, {
      wrapper: TestWrapper,
    });

    // Wait for note to appear with folder path
    await waitFor(() => {
      expect(screen.getByText('Folder Note')).toBeInTheDocument();
    });

    // folder-123 is named "Projects" in the test mock's folder list
    await waitFor(() => {
      expect(screen.getByText('Projects')).toBeInTheDocument();
    });

    // Simulate a title-update event arriving via the onMoved channel — the
    // payload has no newFolderId, simulating a cross-channel pollution.
    act(() => {
      noteMovedCallbacks.forEach((cb) =>
        cb({
          noteId: 'note1',
          oldFolderId: undefined as unknown as null,
          newFolderId: undefined as unknown as string,
        })
      );
    });

    // The folder path "Projects" should still be visible
    await waitFor(() => {
      expect(screen.getByText('Projects')).toBeInTheDocument();
    });

    unmount();
  });
});
