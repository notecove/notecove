/**
 * TipTapEditor Loading Spinner Tests
 *
 * The loading overlay is wrapped in a MUI <Fade>. Without `unmountOnExit`,
 * the indeterminate CircularProgress spinner stays mounted (and its CSS
 * animation keeps running) forever after the fade-out completes, even
 * though it's invisible (opacity: 0, visibility: hidden). A CDP profile of
 * a live renderer confirmed this pins the compositor thread running full
 * paint/commit cycles at the display refresh rate indefinitely for every
 * open note window.
 */

import { render, screen, waitForElementToBeRemoved } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider, createTheme } from '@mui/material';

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
  Doc: jest.fn(() => ({
    on: jest.fn(),
    off: jest.fn(),
    destroy: jest.fn(),
  })),
}));

// Simulate the real useNoteSync hook completing its load shortly after mount,
// by calling the setIsLoading it's given -- exactly like the real hook does
// once window.electronAPI.note.getState() resolves.
jest.mock('../useNoteSync', () => ({
  useNoteSync: (
    _noteId: unknown,
    _editor: unknown,
    _yDoc: unknown,
    _refs: unknown,
    state: { setIsLoading: (loading: boolean) => void }
  ) => {
    const React = jest.requireActual('react');
    React.useEffect(() => {
      state.setIsLoading(false);
    }, [state]);
    return { showSyncIndicator: false };
  },
}));

jest.mock('../useEditorStateRestoration', () => ({
  useEditorStateRestoration: jest.fn(),
}));

jest.mock('../useEditorImages', () => ({
  useEditorImages: () => ({
    handleImageButtonClick: jest.fn(),
  }),
}));

jest.mock('../useEditorComments', () => ({
  useEditorComments: () => ({
    openCommentCount: 0,
    handleCommentButtonClick: jest.fn(),
    overlapPopover: { open: false, threadIds: [], anchorEl: null },
    handleOverlapPopoverClose: jest.fn(),
    handleOverlapPopoverSelectThread: jest.fn(),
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

jest.mock('../ImageLightbox', () => ({
  ImageLightbox: () => null,
}));

jest.mock('../ImageContextMenu', () => ({
  ImageContextMenu: () => null,
}));

jest.mock('../EditorToolbar', () => ({
  EditorToolbar: () => <div data-testid="editor-toolbar">Toolbar</div>,
}));

jest.mock('../TableSizePickerDialog', () => ({
  TableSizePickerDialog: () => null,
}));

jest.mock('../DatePickerDialog', () => ({
  DatePickerDialog: () => null,
}));

jest.mock('../MentionPopover', () => ({
  MentionPopover: () => null,
}));

jest.mock('../SearchPanel', () => ({
  SearchPanel: () => null,
}));

// Avoids pulling in the real extension set (and its real @tiptap/react usages,
// e.g. Hashtag.ts) through TaskLink.ts -> TaskLinkUnfurlCard -> TaskUnfurlBodyEditor.
jest.mock('../TaskUnfurlBodyEditor', () => ({
  TaskUnfurlBodyEditor: () => null,
}));

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    sd: {
      getActive: jest.fn().mockResolvedValue({ id: 'test-sd' }),
    },
    user: {
      getCurrentProfile: jest.fn().mockResolvedValue({
        profileId: 'test-profile',
        username: 'Test User',
        handle: '@test',
      }),
      onProfileChanged: jest.fn(() => () => {
        /* unsubscribe */
      }),
    },
  },
});

import { TipTapEditor } from '../TipTapEditor';

const theme = createTheme();

const renderWithTheme = (component: React.ReactElement) => {
  return render(<ThemeProvider theme={theme}>{component}</ThemeProvider>);
};

describe('TipTapEditor loading spinner cleanup', () => {
  it('removes the loading spinner from the DOM once loading completes, instead of leaving it mounted and animating while hidden', async () => {
    const { container } = renderWithTheme(<TipTapEditor noteId="test-note-id" />);

    // Initially loading: spinner is present.
    expect(screen.getByRole('progressbar')).toBeInTheDocument();

    // Once useNoteSync reports loading is done, the spinner's Fade wrapper
    // must fully unmount (not just fade to opacity: 0) so its indeterminate
    // CSS animation actually stops running.
    await waitForElementToBeRemoved(() => container.querySelector('.MuiCircularProgress-root'));
  });
});
