/**
 * TipTapEditor — Outline TOC integration tests
 *
 * Tests that onHeadingsChange fires when the note loads, and that the
 * imperative handle exposes scrollToAndExpandHeading.
 */

import React from 'react';
import { render, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider, createTheme } from '@mui/material';
import type { TipTapEditorHandle } from '../TipTapEditor';

// ─── Capture callbacks from useEditor so tests can trigger them ─────────────
type EditorUpdateCallback = (args: { editor: MockEditor }) => void;

interface MockEditor {
  isDestroyed: boolean;
  isEditable: boolean;
  setEditable: jest.Mock;
  getJSON: jest.Mock;
  commands: {
    expandHeadingById: jest.Mock;
  };
  on: jest.Mock;
  off: jest.Mock;
  destroy: jest.Mock;
}

let capturedOnUpdate: EditorUpdateCallback | null = null;
// Options passed to useNoteSync (name must start with `mock` for jest.mock hoisting)
let mockNoteSyncOptions: { onRemoteUpdateApplied?: () => void } | null = null;

const mockEditor: MockEditor = {
  isDestroyed: false,
  isEditable: true,
  setEditable: jest.fn(),
  getJSON: jest.fn(() => ({
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { level: 1, id: 'h_abcdefgh', collapsed: false },
        content: [{ type: 'text', text: 'Hello World' }],
      },
    ],
  })),
  commands: {
    expandHeadingById: jest.fn(() => true),
  },
  on: jest.fn(),
  off: jest.fn(),
  destroy: jest.fn(),
  // Minimal stubs needed for effects in TipTapEditor
  state: {
    doc: {
      firstChild: null,
      descendants: jest.fn(),
    },
  } as any,
  view: {
    state: {},
    dom: document.createElement('div'),
  } as any,
  storage: {} as any,
  schema: {} as any,
  extensionManager: { extensions: [] } as any,
} as any;

jest.mock('../getEditorExtensions', () => ({
  getEditorExtensions: jest.fn(() => []),
}));

jest.mock('../tipTapEditorStyles', () => ({
  getTipTapEditorStyles: jest.fn(() => ({})),
}));

jest.mock('@tiptap/react', () => ({
  useEditor: (config: { onUpdate?: EditorUpdateCallback }) => {
    capturedOnUpdate = config.onUpdate ?? null;
    return mockEditor;
  },
  EditorContent: () => <div data-testid="editor-content" />,
}));

jest.mock('yjs', () => ({
  Doc: jest.fn(() => ({
    on: jest.fn(),
    off: jest.fn(),
    destroy: jest.fn(),
  })),
}));

jest.mock('../useNoteSync', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require('react');
  return {
    useNoteSync: (
      _noteId: unknown,
      _editor: unknown,
      _yDoc: unknown,
      refs: { isLoadingRef?: { current: boolean } },
      state: { setIsLoading?: (v: boolean) => void },
      options: { onNoteLoaded?: () => void; onRemoteUpdateApplied?: () => void }
    ) => {
      mockNoteSyncOptions = options;
      // Simulate note load completing in an effect (mirrors real behaviour)
      useEffect(() => {
        if (refs?.isLoadingRef) refs.isLoadingRef.current = false;
        state?.setIsLoading?.(false);
        if (options?.onNoteLoaded) options.onNoteLoaded();
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return { showSyncIndicator: false };
    },
  };
});

jest.mock('../useEditorStateRestoration', () => ({
  useEditorStateRestoration: jest.fn(),
}));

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

jest.mock('../extensions/WebLink', () => ({
  setWebLinkCallbacks: jest.fn(),
}));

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
      onViewItemJSON: jest.fn(() => () => {}),
    },
  },
});

// Import after mocks
import { TipTapEditor } from '../TipTapEditor';

const theme = createTheme();

function renderEditor(
  props: { onHeadingsChange?: jest.Mock; editorRef?: React.Ref<TipTapEditorHandle> } = {}
) {
  return render(
    <ThemeProvider theme={theme}>
      <TipTapEditor
        {...(props.editorRef !== undefined && { ref: props.editorRef })}
        noteId="test-note-id"
        {...(props.onHeadingsChange !== undefined && { onHeadingsChange: props.onHeadingsChange })}
      />
    </ThemeProvider>
  );
}

describe('TipTapEditor — outline TOC', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    capturedOnUpdate = null;
    mockNoteSyncOptions = null;
    mockEditor.getJSON.mockReturnValue({
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 1, id: 'h_abcdefgh', collapsed: false },
          content: [{ type: 'text', text: 'Hello World' }],
        },
      ],
    });
  });

  it('calls onHeadingsChange after the editor update event fires', async () => {
    const onHeadingsChange = jest.fn();

    renderEditor({ onHeadingsChange });

    // Trigger the onUpdate callback (simulates user editing)
    act(() => {
      capturedOnUpdate?.({ editor: mockEditor as any });
    });

    await waitFor(() => {
      expect(onHeadingsChange).toHaveBeenCalledWith([
        { id: 'h_abcdefgh', text: 'Hello World', level: 1 },
      ]);
    });
  });

  it('re-reports headings when a remote update has been applied (CLI / other window / sync)', async () => {
    const onHeadingsChange = jest.fn();

    renderEditor({ onHeadingsChange });
    await waitFor(() => {
      expect(onHeadingsChange).toHaveBeenCalled();
    });
    onHeadingsChange.mockClear();

    // A remote write adds an H2; onUpdate is skipped for remote updates, so the
    // outline must be refreshed via the post-apply callback passed to useNoteSync.
    mockEditor.getJSON.mockReturnValue({
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 1, id: 'h_abcdefgh', collapsed: false },
          content: [{ type: 'text', text: 'Hello World' }],
        },
        {
          type: 'heading',
          attrs: { level: 2, id: 'h_ijklmnop', collapsed: false },
          content: [{ type: 'text', text: 'Added by CLI' }],
        },
      ],
    });

    expect(mockNoteSyncOptions?.onRemoteUpdateApplied).toBeDefined();
    act(() => {
      mockNoteSyncOptions?.onRemoteUpdateApplied?.();
    });

    expect(onHeadingsChange).toHaveBeenCalledWith([
      { id: 'h_abcdefgh', text: 'Hello World', level: 1 },
      { id: 'h_ijklmnop', text: 'Added by CLI', level: 2 },
    ]);
  });

  it('exposes scrollToAndExpandHeading via imperative handle', async () => {
    const ref = React.createRef<TipTapEditorHandle>();

    renderEditor({ editorRef: ref });

    await waitFor(() => {
      expect(ref.current).not.toBeNull();
    });

    expect(typeof ref.current?.scrollToAndExpandHeading).toBe('function');
  });

  it('calls expandHeadingById when scrollToAndExpandHeading is called', async () => {
    const ref = React.createRef<TipTapEditorHandle>();

    renderEditor({ editorRef: ref });

    await waitFor(() => {
      expect(ref.current).not.toBeNull();
    });

    ref.current?.scrollToAndExpandHeading('h_abcdefgh');

    expect(mockEditor.commands.expandHeadingById).toHaveBeenCalledWith('h_abcdefgh');
  });
});
