/**
 * Accessibility test for TipTapEditor's overlapping-comments selection popover
 * (axe "list" rule, WCAG 1.3.1): the List's ListItemButton children were
 * rendered with no <li> wrapper.
 */

import { render } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material';
import { expectNoA11yViolations } from '../../../__tests__/a11y-test-utils';

// ── mocks ──────────────────────────────────────────────────────────────────

jest.mock('../getEditorExtensions', () => ({
  getEditorExtensions: jest.fn(() => []),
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

const overlapAnchorEl = document.createElement('div');
document.body.appendChild(overlapAnchorEl);

jest.mock('../useEditorComments', () => ({
  useEditorComments: () => ({
    openCommentCount: 0,
    handleCommentButtonClick: jest.fn(),
    overlapPopover: {
      anchorEl: overlapAnchorEl,
      threadIds: ['thread-1', 'thread-2', 'thread-3'],
    },
    closeOverlapPopover: jest.fn(),
  }),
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

describe('TipTapEditor overlap-comments popover accessibility', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('has no axe violations when the overlapping-comments popover is shown', async () => {
    const theme = createTheme();
    // The Popper attaches to document.body, outside RTL's default container,
    // so scan baseElement.
    const { baseElement } = render(
      <ThemeProvider theme={theme}>
        <TipTapEditor noteId="note-001" />
      </ThemeProvider>
    );

    await expectNoA11yViolations(baseElement);
  });
});
