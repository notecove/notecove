/**
 * TipTapEditor — "View Item JSON" menu command focus guard (GH #72)
 *
 * The main process now broadcasts menu:viewItemJSON to every open window
 * (see safeBroadcast in menu.ts) instead of only the OS-focused window, so
 * every mounted TipTapEditor's listener fires on every keypress/click.
 * Each listener must therefore check document.hasFocus() itself and no-op
 * when its own window isn't the focused one, or every open note window
 * would pop a JSON viewer simultaneously.
 */

import { render, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider, createTheme } from '@mui/material';

let capturedOnViewItemJSON: (() => void) | null = null;

const mockEditor = {
  isDestroyed: false,
  isEditable: true,
  setEditable: jest.fn(),
  getJSON: jest.fn(() => ({ type: 'doc', content: [] })),
  commands: {},
  on: jest.fn(),
  off: jest.fn(),
  destroy: jest.fn(),
  state: { doc: { firstChild: null, descendants: jest.fn() } } as any,
  view: { state: {}, dom: document.createElement('div') } as any,
  storage: {} as any,
  schema: {} as any,
  extensionManager: { extensions: [] } as any,
} as any;

jest.mock('../getEditorExtensions', () => ({ getEditorExtensions: jest.fn(() => []) }));
jest.mock('../tipTapEditorStyles', () => ({ getTipTapEditorStyles: jest.fn(() => ({})) }));
jest.mock('@tiptap/react', () => ({
  useEditor: () => mockEditor,
  EditorContent: () => <div data-testid="editor-content" />,
}));
jest.mock('yjs', () => ({
  Doc: jest.fn(() => ({ on: jest.fn(), off: jest.fn(), destroy: jest.fn() })),
}));
jest.mock('../useNoteSync', () => ({ useNoteSync: () => ({ showSyncIndicator: false }) }));
jest.mock('../useEditorStateRestoration', () => ({ useEditorStateRestoration: jest.fn() }));
jest.mock('../useEditorImages', () => ({
  useEditorImages: () => ({ handleImageButtonClick: jest.fn() }),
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
jest.mock('../extensions/WebLink', () => ({ setWebLinkCallbacks: jest.fn() }));
jest.mock('../ImageLightbox', () => ({ ImageLightbox: () => null }));
jest.mock('../ImageContextMenu', () => ({ ImageContextMenu: () => null }));
jest.mock('../EditorToolbar', () => ({
  EditorToolbar: () => <div data-testid="editor-toolbar">Toolbar</div>,
}));
jest.mock('../TableSizePickerDialog', () => ({ TableSizePickerDialog: () => null }));
jest.mock('../DatePickerDialog', () => ({ DatePickerDialog: () => null }));
jest.mock('../MentionPopover', () => ({ MentionPopover: () => null }));
jest.mock('../SearchPanel', () => ({ SearchPanel: () => null }));
jest.mock('../TaskUnfurlBodyEditor', () => ({ TaskUnfurlBodyEditor: () => null }));

const mockOpenJSONViewer = jest.fn().mockResolvedValue({ success: true });
const mockGetInfo = jest.fn().mockResolvedValue({ id: 'test-note-id', title: 'My Note' });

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
      onProfileChanged: jest.fn(() => () => {}),
    },
    menu: {
      onViewItemJSON: jest.fn((cb: () => void) => {
        capturedOnViewItemJSON = cb;
        return jest.fn();
      }),
    },
    note: { getInfo: mockGetInfo },
    task: { get: jest.fn() },
    window: { openJSONViewer: mockOpenJSONViewer },
  },
});

// Import after mocks
import { TipTapEditor } from '../TipTapEditor';

const theme = createTheme();

function renderEditor() {
  return render(
    <ThemeProvider theme={theme}>
      <TipTapEditor noteId="test-note-id" />
    </ThemeProvider>
  );
}

describe('TipTapEditor — View Item JSON focus guard (GH #72)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    capturedOnViewItemJSON = null;
    jest.spyOn(document, 'hasFocus').mockReturnValue(true);
  });

  afterEach(() => {
    jest.spyOn(document, 'hasFocus').mockReturnValue(true);
  });

  it('opens the JSON viewer when the window is focused', async () => {
    renderEditor();
    expect(capturedOnViewItemJSON).not.toBeNull();

    act(() => {
      capturedOnViewItemJSON?.();
    });

    await waitFor(() => {
      expect(mockOpenJSONViewer).toHaveBeenCalled();
    });
  });

  it('does nothing when the window is not focused (GH #72 — safeBroadcast reaches every window)', async () => {
    jest.spyOn(document, 'hasFocus').mockReturnValue(false);
    renderEditor();
    expect(capturedOnViewItemJSON).not.toBeNull();

    act(() => {
      capturedOnViewItemJSON?.();
    });

    // Give any stray microtasks a chance to run before asserting the negative.
    await act(async () => {
      await Promise.resolve();
    });

    expect(mockGetInfo).not.toHaveBeenCalled();
    expect(mockOpenJSONViewer).not.toHaveBeenCalled();
  });
});
