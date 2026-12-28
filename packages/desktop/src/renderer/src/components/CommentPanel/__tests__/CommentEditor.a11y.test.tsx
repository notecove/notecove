/**
 * CommentEditor accessibility tests (replaces the CommentTextField a11y tests).
 * Layout rules (contrast, target size) are covered by the Playwright axe scan.
 */

import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { CommentEditor } from '../CommentEditor';
import { expectNoA11yViolations } from '../../../__tests__/a11y-test-utils';
import { resetTicketAutolinkStateForTests } from '../../EditorPanel/extensions/TicketAutolink';

const mockImageSave = jest.fn();
const mockPickAndSave = jest.fn();
const mockSaveForNote = jest.fn();
const mockSaveForTask = jest.fn();
const mockPickAndSaveForNote = jest.fn();
const mockPickAndSaveForTask = jest.fn();
const mockAddFile = jest.fn();

jest.mock('@notecove/shared', () => ({
  ...jest.requireActual('@notecove/shared'),
  getEmojiRegistry: () => ({ get: () => undefined, search: () => [] }),
}));

Object.defineProperty(window, 'electronAPI', {
  value: {
    user: { getCurrentProfile: jest.fn().mockResolvedValue(null) },
    mention: {
      getUsers: jest.fn().mockResolvedValue([{ profileId: 'p1', handle: '@bob', name: 'Bob' }]),
    },
    sd: { getActive: jest.fn().mockResolvedValue('sd1') },
    shell: { openExternal: jest.fn() },
    image: {
      onAvailable: jest.fn(() => () => undefined),
      getDataUrl: jest.fn(),
      save: (...args: unknown[]) => mockImageSave(...args),
      pickAndSave: (...args: unknown[]) => mockPickAndSave(...args),
    },
    media: {
      getByRef: jest.fn().mockResolvedValue(null),
      saveForNote: (...args: unknown[]) => mockSaveForNote(...args),
      saveForTask: (...args: unknown[]) => mockSaveForTask(...args),
      pickAndSaveForNote: (...args: unknown[]) => mockPickAndSaveForNote(...args),
      pickAndSaveForTask: (...args: unknown[]) => mockPickAndSaveForTask(...args),
    },
    attachment: {
      addFile: (...args: unknown[]) => mockAddFile(...args),
    },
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

beforeEach(() => {
  resetTicketAutolinkStateForTests();
});

// jsdom has no layout; ProseMirror's scrollIntoView needs these
const emptyRect = { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 };
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => emptyRect as DOMRect;

(globalThis as unknown as { IntersectionObserver: unknown }).IntersectionObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const theme = createTheme();
const renderEditor = (props: Partial<React.ComponentProps<typeof CommentEditor>> = {}) =>
  render(
    <ThemeProvider theme={theme}>
      <CommentEditor {...props} />
    </ThemeProvider>
  );

describe('CommentEditor accessibility', () => {
  it('has no axe violations', async () => {
    const { container } = renderEditor({ ariaLabel: 'Reply', placeholder: 'Write a reply' });
    await screen.findByRole('textbox', { name: 'Reply' });
    await expectNoA11yViolations(container);
  });

  it('is never unnamed: defaults to "Comment"', async () => {
    renderEditor();
    expect(await screen.findByRole('textbox', { name: 'Comment' })).toBeInTheDocument();
  });

  it('exposes a labelled toolbar whose buttons report pressed state', async () => {
    renderEditor();
    await screen.findByRole('textbox', { name: 'Comment' });
    expect(screen.getByRole('toolbar', { name: 'Comment formatting' })).toBeInTheDocument();
    for (const button of screen.getAllByRole('button')) {
      expect(button).toHaveAccessibleName();
      expect(button).toHaveAttribute('aria-pressed');
    }
  });

  it('shows a visible focus indicator (2px border) when focused', async () => {
    renderEditor();
    const box = await screen.findByRole('textbox', { name: 'Comment' });
    const frame = box.closest('.MuiBox-root') as HTMLElement;
    const before = getComputedStyle(frame).borderWidth;
    fireEvent.focus(box);
    await waitFor(() => expect(getComputedStyle(frame).borderWidth).not.toBe(before));
  });

  it('is not editable when disabled', async () => {
    renderEditor({ disabled: true });
    const box = await screen.findByRole('textbox', { name: 'Comment' });
    expect(box).toHaveAttribute('contenteditable', 'false');
  });
});
