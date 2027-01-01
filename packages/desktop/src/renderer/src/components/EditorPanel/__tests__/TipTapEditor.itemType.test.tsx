/**
 * TDD tests for Bug 4: TipTapEditor itemType prop.
 *
 * Verifies that when TipTapEditor is rendered with itemType="task", the
 * attachment context menu callbacks forward itemType='task' (not 'note').
 *
 * These tests fail until the itemType prop is added to TipTapEditor and
 * all hardcoded 'note' references are replaced with the prop value.
 */

import React from 'react';
import { render, fireEvent } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material';

// ── mocks ──────────────────────────────────────────────────────────────────

const mockGetEditorExtensions = jest.fn<unknown[], any[]>(() => []);
jest.mock('../getEditorExtensions', () => ({
  getEditorExtensions: (...args: any[]) => mockGetEditorExtensions(...args),
}));

jest.mock('../tipTapEditorStyles', () => ({
  getTipTapEditorStyles: jest.fn(() => ({})),
}));

jest.mock('@tiptap/react', () => ({
  useEditor: () => null,
  EditorContent: () => <div data-testid="editor-content" />,
}));

jest.mock('yjs', () => ({
  Doc: jest.fn(() => ({ on: jest.fn(), off: jest.fn(), destroy: jest.fn() })),
}));

jest.mock('../useNoteSync', () => ({
  useNoteSync: () => ({ showSyncIndicator: false }),
}));

jest.mock('../useEditorStateRestoration', () => ({
  useEditorStateRestoration: jest.fn(),
}));

jest.mock('../useEditorImages', () => ({
  useEditorImages: () => ({ handleImageButtonClick: jest.fn() }),
}));

const mockUseEditorComments = jest.fn();
jest.mock('../useEditorComments', () => ({
  useEditorComments: (...args: unknown[]) => mockUseEditorComments(...args),
}));

jest.mock('../useEditorContextMenu', () => ({
  useEditorContextMenu: () => ({
    contextMenu: null,
    spellSuggestions: null,
    handleContextMenu: jest.fn(),
    handleContextMenuClose: jest.fn(),
    handleContextMenuCut: jest.fn(),
    handleContextMenuCopy: jest.fn(),
    handleContextMenuPaste: jest.fn(),
    handleContextMenuSelectAll: jest.fn(),
    handleContextMenuSearchGoogle: jest.fn(),
    handleContextMenuLookUp: jest.fn(),
    contextMenuSelectedText: '',
    hasLink: false,
    handleContextMenuOpenLink: jest.fn(),
    handleContextMenuCopyLink: jest.fn(),
    handleContextMenuEditLink: jest.fn(),
    handleContextMenuRemoveLink: jest.fn(),
    handleSuggestionAccept: jest.fn(),
    handleAddToDictionary: jest.fn().mockResolvedValue(undefined),
    handleIgnoreWord: jest.fn().mockResolvedValue(undefined),
  }),
}));

jest.mock('../useEditorLinkPopovers', () => ({
  useEditorLinkPopovers: () => ({
    linkPopoverData: null,
    showLinkInputPopover: false,
    linkInputAnchorEl: null,
    linkEditMode: 'text-and-url',
    setLinkPopoverData: jest.fn(),
    handleLinkPopoverClose: jest.fn(),
    handleLinkClick: jest.fn(),
    handleLinkEdit: jest.fn(),
    handleLinkRemove: jest.fn(),
    handleLinkButtonClick: jest.fn(),
    handleLinkInputSubmit: jest.fn(),
    handleLinkInputClose: jest.fn(),
    handleCmdKRef: { current: null },
  }),
}));

jest.mock('../extensions/WebLink', () => ({
  setWebLinkCallbacks: jest.fn(),
}));

jest.mock('../ImageLightbox', () => ({ ImageLightbox: () => null }));
jest.mock('../ImageContextMenu', () => ({ ImageContextMenu: () => null }));
jest.mock('../PDFContextMenu', () => ({
  PDFContextMenu: () => null,
  openPDFContextMenu: jest.fn(),
}));
jest.mock('../VideoContextMenu', () => ({
  VideoContextMenu: () => null,
  openVideoContextMenu: jest.fn(),
}));
jest.mock('../FileAttachmentContextMenu', () => ({
  FileAttachmentContextMenu: () => null,
  openFileContextMenu: jest.fn(),
}));
jest.mock('../EditorToolbar', () => ({
  EditorToolbar: () => <div data-testid="editor-toolbar" />,
}));
jest.mock('../TableSizePickerDialog', () => ({ TableSizePickerDialog: () => null }));
jest.mock('../DatePickerDialog', () => ({ DatePickerDialog: () => null }));
jest.mock('../MentionPopover', () => ({ MentionPopover: () => null }));
jest.mock('../SearchPanel', () => ({ SearchPanel: () => null }));
jest.mock('../TaskUnfurlBodyEditor', () => ({ TaskUnfurlBodyEditor: () => null }));

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    sd: { getActive: jest.fn().mockResolvedValue({ id: 'test-sd' }) },
    user: {
      getCurrentProfile: jest.fn().mockResolvedValue({
        profileId: 'test-profile',
        username: 'Test User',
        handle: '@test',
      }),
      onProfileChanged: jest.fn(() => () => undefined),
    },
  },
});

// ── import after mocks ─────────────────────────────────────────────────────

import { TipTapEditor } from '../TipTapEditor';
import { openPDFContextMenu } from '../PDFContextMenu';
import { openVideoContextMenu } from '../VideoContextMenu';
import { openFileContextMenu } from '../FileAttachmentContextMenu';

// ── helpers ────────────────────────────────────────────────────────────────

const theme = createTheme();

function renderEditor(props: React.ComponentProps<typeof TipTapEditor>) {
  return render(
    <ThemeProvider theme={theme}>
      <TipTapEditor {...props} />
    </ThemeProvider>
  );
}

function getLastCallbacks() {
  const calls = mockGetEditorExtensions.mock.calls;
  if (calls.length === 0) throw new Error('getEditorExtensions was not called');
  // second argument is the callbacks object

  return (calls[calls.length - 1] as any[])[1] as Record<string, unknown>;
}

const DUMMY_PDF_ATTRS = {
  attachmentId: 'att-01',
  sdId: 'sd-01',
  filename: 'test.pdf',
  pageCount: 1,
};

const DUMMY_VIDEO_ATTRS = {
  attachmentId: 'att-vid-01',
  sdId: 'sd-01',
  filename: 'demo.mp4',
  width: 1920,
  height: 1080,
  duration: 60,
};

const DUMMY_FILE_ATTRS = {
  attachmentId: 'att-file-01',
  sdId: 'sd-01',
  filename: 'doc.docx',
  mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  size: 1024,
};

// ── tests ─────────────────────────────────────────────────────────────────

describe('TipTapEditor itemType prop', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Matches the real useEditorComments() return shape (openCommentCount,
    // overlapPopover, closeOverlapPopover, handleCommentButtonClick) so that a
    // drift between this mock and the hook's real API is caught by tests
    // instead of only surfacing at runtime in the real app.
    mockUseEditorComments.mockReturnValue({
      openCommentCount: 0,
      handleCommentButtonClick: jest.fn(),
      overlapPopover: { open: false, threadIds: [], anchorEl: null },
      closeOverlapPopover: jest.fn(),
    });
  });

  describe('when itemType="task"', () => {
    it('passes itemType="task" to onPDFContextMenu callback', () => {
      renderEditor({ noteId: 'task-001', itemType: 'task' });

      const callbacks = getLastCallbacks();
      const onPDF = callbacks['onPDFContextMenu'] as (...args: unknown[]) => void;
      onPDF(100, 100, DUMMY_PDF_ATTRS, jest.fn(), jest.fn());

      expect(openPDFContextMenu).toHaveBeenCalledWith(
        expect.objectContaining({ itemType: 'task', itemId: 'task-001' })
      );
    });

    it('passes itemType="task" to onVideoContextMenu callback', () => {
      renderEditor({ noteId: 'task-001', itemType: 'task' });

      const callbacks = getLastCallbacks();
      const onVideo = callbacks['onVideoContextMenu'] as (...args: unknown[]) => void;
      onVideo(100, 100, DUMMY_VIDEO_ATTRS, jest.fn(), jest.fn());

      expect(openVideoContextMenu).toHaveBeenCalledWith(
        expect.objectContaining({ itemType: 'task', itemId: 'task-001' })
      );
    });

    it('passes itemType="task" to onFileContextMenu callback', () => {
      renderEditor({ noteId: 'task-001', itemType: 'task' });

      const callbacks = getLastCallbacks();
      const onFile = callbacks['onFileContextMenu'] as (...args: unknown[]) => void;
      onFile(100, 100, DUMMY_FILE_ATTRS, jest.fn(), jest.fn());

      expect(openFileContextMenu).toHaveBeenCalledWith(
        expect.objectContaining({ itemType: 'task', itemId: 'task-001' })
      );
    });

    it('getItemType callback returns "task"', () => {
      renderEditor({ noteId: 'task-001', itemType: 'task' });

      const callbacks = getLastCallbacks();
      const getItemType = callbacks['getItemType'] as () => string;
      expect(getItemType()).toBe('task');
    });
  });

  describe('when itemType="note" (default)', () => {
    it('passes itemType="note" to onPDFContextMenu callback', () => {
      renderEditor({ noteId: 'note-001', itemType: 'note' });

      const callbacks = getLastCallbacks();
      const onPDF = callbacks['onPDFContextMenu'] as (...args: unknown[]) => void;
      onPDF(100, 100, DUMMY_PDF_ATTRS, jest.fn(), jest.fn());

      expect(openPDFContextMenu).toHaveBeenCalledWith(
        expect.objectContaining({ itemType: 'note', itemId: 'note-001' })
      );
    });

    it('getItemType callback returns "note"', () => {
      renderEditor({ noteId: 'note-001', itemType: 'note' });

      const callbacks = getLastCallbacks();
      const getItemType = callbacks['getItemType'] as () => string;
      expect(getItemType()).toBe('note');
    });
  });

  describe('overlapping comments popover', () => {
    it('selecting a thread invokes onCommentClick and closes the popover', () => {
      const onCommentClick = jest.fn();
      const closeOverlapPopover = jest.fn();
      mockUseEditorComments.mockReturnValue({
        openCommentCount: 2,
        handleCommentButtonClick: jest.fn(),
        overlapPopover: { open: true, threadIds: ['thread-1', 'thread-2'], anchorEl: null },
        closeOverlapPopover,
      });

      const { getByText } = renderEditor({
        noteId: 'note-001',
        itemType: 'note',
        onCommentClick,
      });

      fireEvent.click(getByText('Comment 1'));

      expect(onCommentClick).toHaveBeenCalledWith('thread-1');
      expect(closeOverlapPopover).toHaveBeenCalled();
    });
  });
});
