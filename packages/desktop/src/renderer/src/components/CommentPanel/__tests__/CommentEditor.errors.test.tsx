/**
 * CommentEditor Error Surfacing Tests (Finding #7)
 *
 * Failed drop/paste/picker operations previously only logged to the console
 * and left the user with no indication anything went wrong.
 */

import React, { createRef } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { CommentEditor, type CommentDraft, type CommentEditorHandle } from '../CommentEditor';
import { resetTicketAutolinkStateForTests } from '../../EditorPanel/extensions/TicketAutolink';

const mockImageSave = jest.fn();
const mockPickAndSave = jest.fn();
const mockPickAndAddFile = jest.fn();
const mockGetActive = jest.fn();

jest.mock('@notecove/shared', () => ({
  ...jest.requireActual('@notecove/shared'),
  getEmojiRegistry: () => ({ get: () => undefined, search: () => [] }),
}));

Object.defineProperty(window, 'electronAPI', {
  value: {
    user: { getCurrentProfile: jest.fn().mockResolvedValue(null) },
    mention: { getUsers: jest.fn().mockResolvedValue([]) },
    sd: { getActive: (...args: unknown[]) => mockGetActive(...args) },
    shell: { openExternal: jest.fn() },
    image: {
      onAvailable: jest.fn(() => () => undefined),
      getDataUrl: jest.fn(),
      save: (...args: unknown[]) => mockImageSave(...args),
      pickAndSave: (...args: unknown[]) => mockPickAndSave(...args),
    },
    media: {
      getByRef: jest.fn().mockResolvedValue(null),
      saveForNote: jest.fn(),
      saveForTask: jest.fn(),
      pickAndSaveForNote: jest.fn(),
      pickAndSaveForTask: jest.fn(),
    },
    attachment: {
      addFile: jest.fn(),
      pickAndAddFile: (...args: unknown[]) => mockPickAndAddFile(...args),
    },
    getPathForFile: (file: File) => `/tmp/${file.name}`,
    // gh#130 Phase 4: TicketAutolinkExtension fetches known project slug prefixes on
    // mount and resolves slug candidates it finds while typing/pasting.
    project: {
      list: jest.fn().mockResolvedValue([]),
      onCreated: jest.fn(() => () => undefined),
      onRestored: jest.fn(() => () => undefined),
      onDeleted: jest.fn(() => () => undefined),
      onPurged: jest.fn(() => () => undefined),
      onStateUpdated: jest.fn(() => () => undefined),
    },
    task: {
      resolveSlugPrefix: jest.fn().mockResolvedValue({ type: 'not_found', matches: [] }),
      search: jest.fn().mockResolvedValue([]),
      // gh#131: TaskLinkExtension (ported for live chip rendering) fetches task data
      // on mount and subscribes to live updates for any [[T:id|title]] link it finds.
      get: jest.fn().mockResolvedValue(null),
      findByIdPrefix: jest.fn().mockResolvedValue([]),
      onUpdated: jest.fn(() => () => undefined),
      onStateChanged: jest.fn(() => () => undefined),
      onDeleted: jest.fn(() => () => undefined),
    },
    // gh#131: InterNoteLink (ported for live chip rendering) resolves note titles
    // and headings for any [[id|title]] link it finds.
    note: {
      getMetadata: jest.fn().mockRejectedValue(new Error('not found')),
      findByIdPrefix: jest.fn().mockResolvedValue([]),
    },
    link: {
      getHeadingsForNote: jest.fn().mockResolvedValue([]),
      searchNotesForAutocomplete: jest.fn().mockResolvedValue([]),
    },
  },
  writable: true,
});

const emptyRect = { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 };
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => emptyRect as DOMRect;
document.elementFromPoint = () => null;

(globalThis as unknown as { IntersectionObserver: unknown }).IntersectionObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const theme = createTheme();
const renderEditor = (props: Partial<React.ComponentProps<typeof CommentEditor>> = {}) => {
  const onChange = jest.fn<void, [CommentDraft]>();
  const ref = createRef<CommentEditorHandle>();
  const utils = render(
    <ThemeProvider theme={theme}>
      <CommentEditor ref={ref} onChange={onChange} ariaLabel="Comment" {...props} />
    </ThemeProvider>
  );
  return { ...utils, onChange, ref };
};

const editorEl = () => screen.getByRole('textbox', { name: 'Comment' });

beforeEach(() => {
  resetTicketAutolinkStateForTests();
  mockImageSave.mockClear();
  mockPickAndSave.mockClear();
  mockPickAndAddFile.mockClear();
  mockGetActive.mockReset().mockResolvedValue('sd1');
});

describe('CommentEditor error surfacing', () => {
  it('shows an inline error when a dropped image fails to save', async () => {
    mockImageSave.mockRejectedValue(new Error('disk full'));
    renderEditor({ itemId: 'note-1', itemType: 'note' });

    const file = new File([new Uint8Array([1, 2, 3])], 'dropped.png', { type: 'image/png' });
    fireEvent.drop(editorEl(), {
      dataTransfer: { types: ['Files'], files: [file] },
    });

    await waitFor(() => {
      expect(screen.getByText(/couldn't save the image/i)).toBeInTheDocument();
    });
  });

  it('shows an inline error when picking images fails', async () => {
    mockPickAndSave.mockRejectedValue(new Error('picker crashed'));
    renderEditor();

    fireEvent.click(screen.getByRole('button', { name: 'Image' }));

    await waitFor(() => {
      expect(screen.getByText(/couldn't pick images/i)).toBeInTheDocument();
    });
  });

  it('shows an inline error when picking and attaching a file fails', async () => {
    mockPickAndAddFile.mockRejectedValue(new Error('attach failed'));
    renderEditor({ itemId: 'note-1', itemType: 'note' });

    fireEvent.click(screen.getByRole('button', { name: 'Attach file' }));

    await waitFor(() => {
      expect(screen.getByText(/couldn't attach the file/i)).toBeInTheDocument();
    });
  });
});
