/**
 * NoteBreadcrumb tests for minimal window mode.
 *
 * IS_MINIMAL_WINDOW is a module-level constant, so we mock the entire
 * useWindowMode module here to set it true. This must be a separate file
 * from NoteBreadcrumb.test.tsx to avoid conflicts with the default (false) mock.
 */

import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';

jest.mock('../../../hooks/useWindowMode', () => ({
  IS_MINIMAL_WINDOW: true,
  IS_PROJECT_WINDOW: false,
  IS_POOLED_WINDOW: false,
}));

import { NoteBreadcrumb } from '../NoteBreadcrumb';

const mockSdList = jest.fn();
const mockFolderList = jest.fn();
const mockGetMetadata = jest.fn();
const mockOnPinned = jest.fn(() => () => {});
const mockDeleteNote = jest.fn().mockResolvedValue(undefined);
const mockEmitSelected = jest.fn().mockResolvedValue(undefined);

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    sd: { list: mockSdList },
    folder: {
      list: mockFolderList,
      emitSelected: mockEmitSelected,
      onUpdated: jest.fn(() => () => {}),
    },
    note: {
      getMetadata: mockGetMetadata,
      togglePin: jest.fn().mockResolvedValue(undefined),
      onPinned: mockOnPinned,
      delete: mockDeleteNote,
    },
    menu: {
      onToggleOutline: jest.fn(() => () => {}),
    },
  },
});

beforeEach(() => {
  jest.clearAllMocks();
  mockSdList.mockResolvedValue([{ id: 'sd-1', name: 'My SD' }]);
  mockFolderList.mockResolvedValue([
    { id: 'folder-root', name: 'Projects', parentId: null },
    { id: 'folder-child', name: 'Work', parentId: 'folder-root' },
  ]);
  mockGetMetadata.mockResolvedValue({ pinned: false });
});

describe('NoteBreadcrumb in minimal window mode', () => {
  describe('when noteId is null (transient state before selectedNoteId is committed)', () => {
    it('renders the breadcrumb container rather than null', () => {
      const { container } = render(<NoteBreadcrumb noteId={null} />);
      expect(container.firstChild).not.toBeNull();
    });

    it('renders a visible skeleton', () => {
      render(<NoteBreadcrumb noteId={null} />);
      expect(screen.getByTestId('breadcrumb-skeleton')).toBeInTheDocument();
    });

    it('renders the breadcrumb bar with sticky positioning pinned to the top (issue #13)', () => {
      render(<NoteBreadcrumb noteId={null} />);
      expect(screen.getByTestId('note-breadcrumb')).toHaveStyle({
        position: 'sticky',
        top: '0px',
      });
    });
  });

  it('still renders folder names in the breadcrumb', async () => {
    render(
      <NoteBreadcrumb
        noteId="note-abc"
        noteSdId="sd-1"
        noteFolderId="folder-child"
        noteTitle="My Note"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Projects')).toBeInTheDocument();
      expect(screen.getByText('Work')).toBeInTheDocument();
    });
  });

  it('does not call emitSelected when a folder segment is clicked', async () => {
    render(
      <NoteBreadcrumb
        noteId="note-abc"
        noteSdId="sd-1"
        noteFolderId="folder-child"
        noteTitle="My Note"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Projects')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Projects'));
    expect(mockEmitSelected).not.toHaveBeenCalled();
  });

  it('renders folder segments without cursor pointer style', async () => {
    render(
      <NoteBreadcrumb
        noteId="note-abc"
        noteSdId="sd-1"
        noteFolderId="folder-child"
        noteTitle="My Note"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Projects')).toBeInTheDocument();
    });

    expect(screen.getByText('Projects')).not.toHaveStyle({ cursor: 'pointer' });
  });
});

describe('NoteBreadcrumb delete button in minimal window', () => {
  it('shows the delete button and deletes the note once confirmed', async () => {
    render(
      <NoteBreadcrumb
        noteId="note-abc"
        noteSdId="sd-1"
        noteFolderId="folder-1"
        noteTitle="My Note"
      />
    );

    fireEvent.click(screen.getByLabelText('Delete note'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(mockDeleteNote).toHaveBeenCalledWith('note-abc');
    });
  });
});
