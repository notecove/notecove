/**
 * Fast unit coverage for TipTapEditor's clipboard-image paste handler
 * (gh#121). The e2e spec (cli-pasted-image-download.spec.ts) exercises the
 * full round trip through a real Electron app; this test instead captures
 * the `editorProps.handlePaste` function passed into `useEditor` and invokes
 * it directly, asserting it forwards to `savePastedImage` with the
 * component's own `noteId`/`itemType` rather than a hardcoded value — a
 * regression here would compile and pass every other Jest suite, and only
 * be caught by the (slower) e2e run.
 */

import React from 'react';
import { render, waitFor } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material';
import type { EditorProps } from '@tiptap/pm/view';

// ── mocks ──────────────────────────────────────────────────────────────────

jest.mock('../getEditorExtensions', () => ({
  getEditorExtensions: jest.fn(() => []),
}));

jest.mock('../tipTapEditorStyles', () => ({
  getTipTapEditorStyles: jest.fn(() => ({})),
}));

let capturedEditorProps: EditorProps | undefined;
jest.mock('@tiptap/react', () => ({
  useEditor: (options: { editorProps: EditorProps }) => {
    capturedEditorProps = options.editorProps;
    return null;
  },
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

const mockSavePastedImage = jest.fn();
jest.mock('../useEditorImages', () => ({
  useEditorImages: () => undefined,
  savePastedImage: (...args: unknown[]) => mockSavePastedImage(...args),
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
    sd: { getActive: jest.fn().mockResolvedValue('sd-01') },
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

// ── helpers ────────────────────────────────────────────────────────────────

const theme = createTheme();

function renderEditor(props: React.ComponentProps<typeof TipTapEditor>) {
  return render(
    <ThemeProvider theme={theme}>
      <TipTapEditor {...props} />
    </ThemeProvider>
  );
}

/** A fake clipboard paste event carrying a single image item. */
function createPasteEvent(fileName: string, mimeType: string) {
  const blob = {
    name: fileName,
    arrayBuffer: jest.fn().mockResolvedValue(new ArrayBuffer(4)),
  };
  const clipboardData = {
    getData: jest.fn().mockReturnValue(''),
    items: [{ type: mimeType, getAsFile: () => blob }],
  };
  return {
    clipboardData,
    preventDefault: jest.fn(),
  } as unknown as ClipboardEvent;
}

/** A minimal fake ProseMirror view, enough to drive the image-paste branch. */
function createFakeView(isDestroyed = false) {
  return {
    state: {
      selection: { empty: true },
      schema: {
        nodes: {
          notecoveImage: {
            create: jest.fn((attrs: unknown) => ({ type: 'notecoveImage', attrs })),
          },
        },
      },
      tr: { replaceSelectionWith: jest.fn().mockReturnValue('fake-tr') },
    },
    dispatch: jest.fn(),
    isDestroyed,
  };
}

// ── tests ─────────────────────────────────────────────────────────────────

describe('TipTapEditor clipboard image paste (gh#121)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    capturedEditorProps = undefined;
  });

  it.each([
    ['note', 'note-001'],
    ['task', 'task-001'],
  ] as const)(
    'routes a pasted image through savePastedImage for itemType=%s',
    async (itemType, noteId) => {
      mockSavePastedImage.mockResolvedValue({ imageId: `${itemType}s_${noteId}_0` });
      renderEditor({ noteId, itemType });

      expect(capturedEditorProps?.handlePaste).toBeDefined();

      const view = createFakeView();
      const event = createPasteEvent('clip.png', 'image/png');
      const handled = capturedEditorProps!.handlePaste!(view as never, event, null as never);

      expect(handled).toBe(true);
      expect(event.preventDefault).toHaveBeenCalled();

      await waitFor(() => expect(mockSavePastedImage).toHaveBeenCalled());

      expect(mockSavePastedImage).toHaveBeenCalledWith(
        'sd-01',
        noteId,
        itemType,
        expect.any(Uint8Array),
        'image/png',
        'clip.png'
      );
      await waitFor(() => expect(view.dispatch).toHaveBeenCalled());
    }
  );

  it('does not dispatch into a destroyed view after the save resolves', async () => {
    mockSavePastedImage.mockResolvedValue({ imageId: 'tasks_task-001_0' });
    renderEditor({ noteId: 'task-001', itemType: 'task' });

    const view = createFakeView(/* isDestroyed */ false);
    const event = createPasteEvent('clip.png', 'image/png');
    capturedEditorProps!.handlePaste!(view as never, event, null as never);

    // Simulate the user navigating away (force-remount) while the async
    // save is still in flight, which destroys the ProseMirror view.
    view.isDestroyed = true;

    await waitFor(() => expect(mockSavePastedImage).toHaveBeenCalled());
    // Give the post-await continuation a tick to run.
    await Promise.resolve();
    await Promise.resolve();

    expect(view.dispatch).not.toHaveBeenCalled();
  });
});
