/**
 * NoteBreadcrumb tests for pooled window mode (IS_POOLED_WINDOW=true).
 *
 * Pool windows load with ?pooled=true and receive their configuration later via
 * window:configure. During the brief window between configure arriving and
 * selectedNoteId being committed to state, noteId can be null. The breadcrumb
 * must show a skeleton in this case rather than returning null and disappearing.
 *
 * IS_POOLED_WINDOW is a module-level constant, so we mock the entire
 * useWindowMode module here. This must be a separate file from
 * NoteBreadcrumb.test.tsx to avoid conflicts.
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';

jest.mock('../../../hooks/useWindowMode', () => ({
  IS_MINIMAL_WINDOW: false,
  IS_PROJECT_WINDOW: false,
  IS_POOLED_WINDOW: true,
}));

jest.mock('../../../contexts/OutlineTocSettingsContext', () => ({
  useOutlineTocSettings: () => ({
    outlineTocVisible: true,
    setOutlineTocVisible: jest.fn(),
    showOutlineToc: true,
    setShowOutlineToc: jest.fn(),
    isLoading: false,
  }),
}));

import { NoteBreadcrumb } from '../NoteBreadcrumb';

const mockSdList = jest.fn();
const mockFolderList = jest.fn();
const mockGetMetadata = jest.fn();
const mockOnPinned = jest.fn(() => () => {});
const mockDeleteNote = jest.fn().mockResolvedValue(undefined);

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    sd: { list: mockSdList },
    folder: {
      list: mockFolderList,
      emitSelected: jest.fn().mockResolvedValue(undefined),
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
  mockFolderList.mockResolvedValue([{ id: 'folder-1', name: 'Notes', parentId: null }]);
  mockGetMetadata.mockResolvedValue({ pinned: false });
});

describe('NoteBreadcrumb in pooled window (IS_POOLED_WINDOW=true)', () => {
  describe('when noteId is null (waiting for window:configure)', () => {
    it('renders the breadcrumb container rather than null', () => {
      const { container } = render(<NoteBreadcrumb noteId={null} />);
      expect(container.firstChild).not.toBeNull();
    });

    it('renders the note-breadcrumb testid element', () => {
      render(<NoteBreadcrumb noteId={null} />);
      expect(screen.getByTestId('note-breadcrumb')).toBeInTheDocument();
    });

    it('renders a visible skeleton', () => {
      render(<NoteBreadcrumb noteId={null} />);
      expect(screen.getByTestId('breadcrumb-skeleton')).toBeInTheDocument();
    });

    it('renders the outline toggle button (does not depend on noteId)', () => {
      render(<NoteBreadcrumb noteId={null} />);
      expect(
        screen.getByRole('button', { name: /hide outline|show outline/i })
      ).toBeInTheDocument();
    });
  });

  describe('when noteId is set (normal operation)', () => {
    it('renders the breadcrumb container', () => {
      const { container } = render(<NoteBreadcrumb noteId="note-abc" noteSdId={undefined} />);
      expect(container.firstChild).not.toBeNull();
    });

    it('renders a loading skeleton while noteSdId is undefined', () => {
      render(<NoteBreadcrumb noteId="note-abc" noteSdId={undefined} />);
      expect(screen.getByTestId('breadcrumb-skeleton')).toBeInTheDocument();
    });
  });
});

describe('NoteBreadcrumb delete button in pooled window', () => {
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
