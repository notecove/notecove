/**
 * Tests for CommentEditor: the TipTap rich-text composer used for comment
 * threads, replies and edits. It emits a serialized ProseMirror doc
 * (contentJson) and never touches Yjs.
 */

import React, { createRef } from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { CommentEditor, type CommentDraft, type CommentEditorHandle } from '../CommentEditor';
import { resetTicketAutolinkStateForTests } from '../../EditorPanel/extensions/TicketAutolink';

const mockImageSave = jest.fn();
const mockPickAndSave = jest.fn();
const mockSaveForNote = jest.fn();
const mockSaveForTask = jest.fn();
const mockPickAndSaveForNote = jest.fn();
const mockPickAndSaveForTask = jest.fn();
const mockAddFile = jest.fn();
const mockPickAndAddFile = jest.fn();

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

// jsdom has no layout; ProseMirror's scrollIntoView needs these
const emptyRect = { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 };
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => emptyRect as DOMRect;
// jsdom doesn't implement elementFromPoint at all; ProseMirror's own (unrelated) native
// drop handling calls it via posAtCoords and throws without this stub.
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

const lastDraft = (onChange: jest.Mock): CommentDraft =>
  onChange.mock.calls[onChange.mock.calls.length - 1][0];
const docOf = (draft: CommentDraft) => JSON.parse(draft.contentJson);

const editorEl = () => screen.getByRole('textbox', { name: 'Comment' });

beforeEach(() => {
  resetTicketAutolinkStateForTests();
  mockImageSave.mockClear();
  mockPickAndSave.mockClear();
  mockSaveForNote.mockClear();
  mockSaveForTask.mockClear();
  mockPickAndSaveForNote.mockClear();
  mockPickAndSaveForTask.mockClear();
  mockAddFile.mockClear();
  mockPickAndAddFile.mockClear();
});

describe('CommentEditor', () => {
  it('renders an accessible multiline textbox', async () => {
    renderEditor();
    const el = await screen.findByRole('textbox', { name: 'Comment' });
    expect(el).toHaveAttribute('aria-multiline', 'true');
    expect(el).toHaveAttribute('contenteditable', 'true');
  });

  it('starts empty and reports isEmpty', async () => {
    const { ref } = renderEditor();
    await screen.findByRole('textbox', { name: 'Comment' });
    expect(ref.current?.getDraft().isEmpty).toBe(true);
  });

  describe('initial content', () => {
    it('loads a ProseMirror doc', async () => {
      const contentJson = JSON.stringify({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'bold', marks: [{ type: 'bold' }] }],
          },
        ],
      });
      renderEditor({ initialContentJson: contentJson });
      const strong = await waitFor(() => {
        const el = editorEl().querySelector('strong');
        expect(el).not.toBeNull();
        return el;
      });
      expect(strong).toHaveTextContent('bold');
    });

    it('converts legacy plain text, keeping line breaks as paragraphs and tokens as text', async () => {
      const { ref } = renderEditor({ initialText: 'hello @bob\nsecond line' });
      await screen.findByRole('textbox', { name: 'Comment' });
      const doc = docOf(ref.current!.getDraft());
      expect(doc.content).toHaveLength(2);
      expect(doc.content[0].content[0].text).toBe('hello @bob');
      expect(doc.content[1].content[0].text).toBe('second line');
    });

    it('falls back to legacy text when the JSON is malformed', async () => {
      const { ref } = renderEditor({ initialContentJson: '{nope', initialText: 'kept' });
      await screen.findByRole('textbox', { name: 'Comment' });
      expect(ref.current!.getDraft().plainText).toBe('kept');
    });
  });

  describe('toolbar', () => {
    const toolbarButton = (name: string) => screen.getByRole('button', { name });

    it('exposes labelled formatting buttons', async () => {
      renderEditor();
      await screen.findByRole('textbox', { name: 'Comment' });
      for (const name of [
        'Bold',
        'Italic',
        'Underline',
        'Strikethrough',
        'Code',
        'Link',
        'Bulleted list',
        'Numbered list',
        'Task list',
        'Quote',
        'Code block',
      ]) {
        expect(toolbarButton(name)).toBeInTheDocument();
      }
    });

    it('applies bold to typed text through the toolbar', async () => {
      const { ref, onChange } = renderEditor();
      await screen.findByRole('textbox', { name: 'Comment' });
      await act(async () => {
        ref.current!.focus();
      });
      fireEvent.mouseDown(toolbarButton('Bold'));
      fireEvent.click(toolbarButton('Bold'));
      await act(async () => {
        ref.current!.insertText('strong');
      });
      const para = docOf(lastDraft(onChange)).content[0];
      expect(para.content[0].marks).toEqual([{ type: 'bold' }]);
      expect(para.content[0].text).toBe('strong');
    });

    it('marks pressed state for the active mark', async () => {
      const { ref } = renderEditor();
      await screen.findByRole('textbox', { name: 'Comment' });
      await act(async () => {
        ref.current!.focus();
        ref.current!.insertText('x');
        ref.current!.selectAll();
      });
      fireEvent.click(toolbarButton('Italic'));
      await waitFor(() => expect(toolbarButton('Italic')).toHaveAttribute('aria-pressed', 'true'));
    });

    it('toggles a bulleted list', async () => {
      const { ref, onChange } = renderEditor();
      await screen.findByRole('textbox', { name: 'Comment' });
      await act(async () => {
        ref.current!.focus();
        ref.current!.insertText('item');
      });
      fireEvent.click(toolbarButton('Bulleted list'));
      await waitFor(() => expect(docOf(lastDraft(onChange)).content[0].type).toBe('bulletList'));
    });

    it('toggles a task list', async () => {
      const { ref, onChange } = renderEditor();
      await screen.findByRole('textbox', { name: 'Comment' });
      await act(async () => {
        ref.current!.focus();
        ref.current!.insertText('todo');
      });
      fireEvent.click(toolbarButton('Task list'));
      await waitFor(() => expect(docOf(lastDraft(onChange)).content[0].type).toBe('taskList'));
    });
  });

  describe('markdown input rules', () => {
    it('turns "- " into a bullet list', async () => {
      const { ref, onChange } = renderEditor();
      await screen.findByRole('textbox', { name: 'Comment' });
      await act(async () => {
        ref.current!.focus();
        ref.current!.typeText('- item');
      });
      expect(docOf(lastDraft(onChange)).content[0].type).toBe('bulletList');
    });

    it('turns **text** into bold', async () => {
      const { ref, onChange } = renderEditor();
      await screen.findByRole('textbox', { name: 'Comment' });
      await act(async () => {
        ref.current!.focus();
        ref.current!.typeText('**loud**');
      });
      const para = docOf(lastDraft(onChange)).content[0];
      expect(para.content[0].marks).toEqual([{ type: 'bold' }]);
      expect(para.content[0].text).toBe('loud');
    });

    it('turns "# " into a heading', async () => {
      const { ref, onChange } = renderEditor();
      await screen.findByRole('textbox', { name: 'Comment' });
      await act(async () => {
        ref.current!.focus();
        ref.current!.typeText('# Title');
      });
      expect(docOf(lastDraft(onChange)).content[0]).toMatchObject({
        type: 'heading',
        attrs: { level: 1 },
      });
    });
  });

  describe('keyboard', () => {
    it('Cmd/Ctrl+Enter submits', async () => {
      const onSubmit = jest.fn();
      renderEditor({ onSubmit });
      await screen.findByRole('textbox', { name: 'Comment' });
      fireEvent.keyDown(editorEl(), { key: 'Enter', metaKey: true });
      expect(onSubmit).toHaveBeenCalledTimes(1);
    });

    it('Escape cancels when no autocomplete is open', async () => {
      const onEscape = jest.fn();
      renderEditor({ onEscape });
      await screen.findByRole('textbox', { name: 'Comment' });
      fireEvent.keyDown(editorEl(), { key: 'Escape' });
      expect(onEscape).toHaveBeenCalledTimes(1);
    });

    it('plain Enter does not submit (it starts a new paragraph)', async () => {
      const onSubmit = jest.fn();
      renderEditor({ onSubmit });
      await screen.findByRole('textbox', { name: 'Comment' });
      fireEvent.keyDown(editorEl(), { key: 'Enter' });
      expect(onSubmit).not.toHaveBeenCalled();
    });

    // gh#130 Phase 4: CommentEditor's own handleKeyDown treats Escape-with-no-known-
    // trigger as "cancel the whole comment" - but it has no idea the ticket-autolink
    // disambiguation picker (a separate, module-level piece of state owned by
    // TicketAutolinkExtension) is open, since that isn't one of CommentEditor's own
    // trigger types. Without isTicketAutolinkPickerActive() backing off, Escape would
    // cancel the entire comment instead of just closing that picker.
    it('Escape closes the ticket-autolink picker instead of cancelling the comment', async () => {
      const electronAPI = (
        window as unknown as {
          electronAPI: {
            project: { list: jest.Mock };
            task: { resolveSlugPrefix: jest.Mock };
          };
        }
      ).electronAPI;
      electronAPI.project.list.mockResolvedValue([{ id: 'proj1', slugPrefix: 'foo' } as never]);
      electronAPI.task.resolveSlugPrefix.mockResolvedValue({
        type: 'ambiguous',
        matches: [
          {
            taskId: 'abcd0000000000000000000000',
            title: 'Task One',
            slug: {
              full: 'foo-abc:abcd0000000000000000000000',
              short: 'foo-abc',
              uniquePrefix: 'abc',
              rest: '',
            },
          },
          {
            taskId: 'abce0000000000000000000000',
            title: 'Task Two',
            slug: {
              full: 'foo-abd:abce0000000000000000000000',
              short: 'foo-abd',
              uniquePrefix: 'abd',
              rest: '',
            },
          },
        ],
      });

      const onEscape = jest.fn();
      const { ref } = renderEditor({ onEscape });
      await screen.findByRole('textbox', { name: 'Comment' });
      await act(async () => {
        ref.current!.focus();
        ref.current!.typeText('FOO-abc');
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(electronAPI.task.resolveSlugPrefix).toHaveBeenCalledWith('foo', 'abc');

      fireEvent.keyDown(editorEl(), { key: 'Escape' });

      expect(onEscape).not.toHaveBeenCalled();
      // The picker closing (rather than the comment being cancelled) is the only
      // externally-observable signal available here - onEscape not firing is it.
    });
  });

  describe('draft state', () => {
    it('reports plain text and non-empty once something is typed', async () => {
      const { ref, onChange } = renderEditor();
      await screen.findByRole('textbox', { name: 'Comment' });
      await act(async () => {
        ref.current!.focus();
        ref.current!.insertText('hello');
      });
      const draft = lastDraft(onChange);
      expect(draft.isEmpty).toBe(false);
      expect(draft.plainText).toBe('hello');
    });

    it('treats a comment with only an image as non-empty', async () => {
      const contentJson = JSON.stringify({
        type: 'doc',
        content: [{ type: 'notecoveImage', attrs: { imageId: 'notes_n_a', sdId: 'sd1' } }],
      });
      const { ref } = renderEditor({ initialContentJson: contentJson });
      await screen.findByRole('textbox', { name: 'Comment' });
      expect(ref.current!.getDraft().isEmpty).toBe(false);
    });

    it('sanitizes unsafe link marks out of the emitted doc', async () => {
      const contentJson = JSON.stringify({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'x',
                marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
              },
            ],
          },
        ],
      });
      const { ref } = renderEditor({ initialContentJson: contentJson });
      await screen.findByRole('textbox', { name: 'Comment' });
      expect(ref.current!.getDraft().contentJson).not.toContain('javascript:');
    });

    it('clear() empties the editor', async () => {
      const { ref } = renderEditor({ initialText: 'something' });
      await screen.findByRole('textbox', { name: 'Comment' });
      await act(async () => {
        ref.current!.clear();
      });
      expect(ref.current!.getDraft().isEmpty).toBe(true);
    });
  });

  // gh#131: task/note links were previously shown as raw [[T:id|title]] / [[id|title]]
  // text while composing a chat message - only the read-only RichCommentContent renderer
  // turned that text into a chip. TaskLinkExtension/InterNoteLink are ported in (with their
  // own "[[" autocomplete Suggestion plugins disabled, since CommentLinkAutocomplete already
  // covers that) so the composer decorates them live too.
  describe('task/note link chips (gh#131)', () => {
    const TASK_ID = '7zjn42r72k7cgzy589m7jy7f7f';
    const NOTE_ID = '660e8400-e29b-41d4-a716-446655440001';

    it('renders a [[T:id|title]] link as a task-link chip, not raw text', async () => {
      const contentJson = JSON.stringify({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: `[[T:${TASK_ID}|Test Task]]` }],
          },
        ],
      });
      renderEditor({ initialContentJson: contentJson });
      await screen.findByRole('textbox', { name: 'Comment' });
      await waitFor(() => {
        expect(editorEl().querySelector('.task-link')).not.toBeNull();
      });
      // Raw markup stays in the DOM (hidden via font-size: 0, not removed - see
      // TaskLink.ts) so the cursor can still be positioned correctly; it must be
      // marked hidden rather than shown as plain text alongside the chip.
      expect(editorEl().querySelector('.task-link-hidden')).not.toBeNull();
    });

    it('renders a [[id|title]] link as an inter-note-link chip, not raw text', async () => {
      const contentJson = JSON.stringify({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: `[[${NOTE_ID}|Test Note]]` }],
          },
        ],
      });
      renderEditor({ initialContentJson: contentJson });
      await screen.findByRole('textbox', { name: 'Comment' });
      await waitFor(() => {
        expect(editorEl().querySelector('.inter-note-link')).not.toBeNull();
      });
      // Raw markup stays in the DOM (hidden via font-size: 0, not removed - see
      // InterNoteLink.ts) so the cursor can still be positioned correctly; it must be
      // marked hidden rather than shown as plain text alongside the chip.
      expect(editorEl().querySelector('.inter-note-link-hidden')).not.toBeNull();
    });
  });

  describe('autocomplete triggers', () => {
    it('opens the mention list after typing @', async () => {
      const { ref } = renderEditor();
      await screen.findByRole('textbox', { name: 'Comment' });
      await act(async () => {
        ref.current!.focus();
        ref.current!.insertText('hi @');
      });
      expect(await screen.findByRole('listbox')).toBeInTheDocument();
    });
  });

  describe('images', () => {
    const images = (draft: CommentDraft) =>
      (docOf(draft).content as { type: string; attrs?: Record<string, unknown> }[]).filter(
        (n) => n.type === 'notecoveImage'
      );

    it('inserts images chosen with the toolbar Image button', async () => {
      mockPickAndSave.mockResolvedValue(['img-1', 'img-2']);
      const { ref, onChange } = renderEditor();
      await screen.findByRole('textbox', { name: 'Comment' });
      await act(async () => {
        ref.current!.focus();
      });
      fireEvent.click(screen.getByRole('button', { name: 'Image' }));
      await waitFor(() => expect(images(lastDraft(onChange))).toHaveLength(2));
      expect(mockPickAndSave).toHaveBeenCalledWith('sd1');
      expect(images(lastDraft(onChange))[0]!.attrs).toMatchObject({
        imageId: 'img-1',
        sdId: 'sd1',
      });
      expect(lastDraft(onChange).isEmpty).toBe(false);
    });

    it('saves a pasted image and inserts it', async () => {
      mockImageSave.mockResolvedValue({ imageId: 'pasted-1', filename: 'pasted-1.png' });
      const { onChange } = renderEditor();
      await screen.findByRole('textbox', { name: 'Comment' });
      const file = new File([new Uint8Array([1, 2, 3])], 'p.png', { type: 'image/png' });
      Object.defineProperty(file, 'arrayBuffer', {
        value: () => Promise.resolve(new Uint8Array([1, 2, 3]).buffer),
      });
      fireEvent.paste(editorEl(), {
        clipboardData: {
          items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }],
          files: [file],
          getData: () => '',
          types: ['Files'],
        },
      });
      await waitFor(() => expect(images(lastDraft(onChange))).toHaveLength(1));
      expect(mockImageSave).toHaveBeenCalledWith('sd1', expect.any(Uint8Array), 'image/png');
      expect(images(lastDraft(onChange))[0]!.attrs).toMatchObject({ imageId: 'pasted-1' });
    });

    it('saves a dropped image whose file.type is empty (Finder drag on macOS)', async () => {
      mockImageSave.mockResolvedValue({ imageId: 'dropped-1', filename: 'dropped-1.png' });
      const { onChange } = renderEditor();
      await screen.findByRole('textbox', { name: 'Comment' });
      const file = new File([new Uint8Array([1, 2, 3])], 'dropped.png', { type: '' });
      Object.defineProperty(file, 'arrayBuffer', {
        value: () => Promise.resolve(new Uint8Array([1, 2, 3]).buffer),
      });
      fireEvent.drop(editorEl(), {
        dataTransfer: {
          files: [file],
          items: [{ kind: 'file', type: '', getAsFile: () => file }],
          types: ['Files'],
          getData: () => '',
        },
      });
      await waitFor(() => expect(images(lastDraft(onChange))).toHaveLength(1));
      expect(mockImageSave).toHaveBeenCalledWith('sd1', expect.any(Uint8Array), 'image/png');
      expect(images(lastDraft(onChange))[0]!.attrs).toMatchObject({ imageId: 'dropped-1' });
    });

    it('inserts each dropped image as its own save completes, keeping earlier ones when a later save fails', async () => {
      mockImageSave
        .mockResolvedValueOnce({ imageId: 'dropped-ok', filename: 'ok.png' })
        .mockRejectedValueOnce(new Error('disk full'));
      const { onChange } = renderEditor();
      await screen.findByRole('textbox', { name: 'Comment' });
      const makeFile = (name: string) => {
        const file = new File([new Uint8Array([1, 2, 3])], name, { type: 'image/png' });
        Object.defineProperty(file, 'arrayBuffer', {
          value: () => Promise.resolve(new Uint8Array([1, 2, 3]).buffer),
        });
        return file;
      };
      const fileOk = makeFile('ok.png');
      const fileFail = makeFile('fail.png');
      fireEvent.drop(editorEl(), {
        dataTransfer: {
          files: [fileOk, fileFail],
          items: [
            { kind: 'file', type: 'image/png', getAsFile: () => fileOk },
            { kind: 'file', type: 'image/png', getAsFile: () => fileFail },
          ],
          types: ['Files'],
          getData: () => '',
        },
      });
      await waitFor(() => expect(mockImageSave).toHaveBeenCalledTimes(2));
      // The first image's save succeeded and should be inserted even though the
      // second file's save failed -- a failed save must not roll back ones that
      // already succeeded.
      await waitFor(() => expect(images(lastDraft(onChange))).toHaveLength(1));
      expect(images(lastDraft(onChange))[0]!.attrs).toMatchObject({ imageId: 'dropped-ok' });
    });

    it('issues image saves concurrently instead of waiting for each one before starting the next', async () => {
      const deferred = (): { promise: Promise<{ imageId: string }>; resolve: () => void } => {
        let resolve!: () => void;
        const promise = new Promise<{ imageId: string }>((r) => {
          resolve = () => r({ imageId: 'img-id' });
        });
        return { promise, resolve };
      };
      const first = deferred();
      const second = deferred();
      mockImageSave.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

      renderEditor();
      await screen.findByRole('textbox', { name: 'Comment' });
      const makeFile = (name: string) => {
        const file = new File([new Uint8Array([1, 2, 3])], name, { type: 'image/png' });
        Object.defineProperty(file, 'arrayBuffer', {
          value: () => Promise.resolve(new Uint8Array([1, 2, 3]).buffer),
        });
        return file;
      };
      fireEvent.drop(editorEl(), {
        dataTransfer: {
          files: [makeFile('a.png'), makeFile('b.png')],
          items: [
            { kind: 'file', type: 'image/png', getAsFile: () => makeFile('a.png') },
            { kind: 'file', type: 'image/png', getAsFile: () => makeFile('b.png') },
          ],
          types: ['Files'],
          getData: () => '',
        },
      });

      // Both saves must be in flight before either resolves -- a sequential
      // (await-in-loop) implementation would not call the second save yet.
      await waitFor(() => expect(mockImageSave).toHaveBeenCalledTimes(2));

      first.resolve();
      second.resolve();
    });

    it('routes a pasted image to the task attachment store when itemId/itemType="task" (gh#106)', async () => {
      mockSaveForTask.mockResolvedValue({ mediaRef: 'tasks_t1_0' });
      const { onChange } = renderEditor({ itemId: 't1', itemType: 'task' });
      await screen.findByRole('textbox', { name: 'Comment' });
      const file = new File([new Uint8Array([1, 2, 3])], 'p.png', { type: 'image/png' });
      Object.defineProperty(file, 'arrayBuffer', {
        value: () => Promise.resolve(new Uint8Array([1, 2, 3]).buffer),
      });
      fireEvent.paste(editorEl(), {
        clipboardData: {
          items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }],
          files: [file],
          getData: () => '',
          types: ['Files'],
        },
      });
      await waitFor(() => expect(images(lastDraft(onChange))).toHaveLength(1));
      expect(mockSaveForTask).toHaveBeenCalledWith(
        'sd1',
        't1',
        expect.any(Uint8Array),
        'image/png',
        'p.png'
      );
      expect(mockImageSave).not.toHaveBeenCalled();
      expect(images(lastDraft(onChange))[0]!.attrs).toMatchObject({ imageId: 'tasks_t1_0' });
    });

    it('routes a pasted image to the note attachment store when itemId is set and itemType defaults to "note" (gh#106)', async () => {
      mockSaveForNote.mockResolvedValue({ mediaRef: 'notes_n1_0' });
      const { onChange } = renderEditor({ itemId: 'n1' });
      await screen.findByRole('textbox', { name: 'Comment' });
      const file = new File([new Uint8Array([1, 2, 3])], 'p.png', { type: 'image/png' });
      Object.defineProperty(file, 'arrayBuffer', {
        value: () => Promise.resolve(new Uint8Array([1, 2, 3]).buffer),
      });
      fireEvent.paste(editorEl(), {
        clipboardData: {
          items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }],
          files: [file],
          getData: () => '',
          types: ['Files'],
        },
      });
      await waitFor(() => expect(images(lastDraft(onChange))).toHaveLength(1));
      expect(mockSaveForNote).toHaveBeenCalledWith(
        'sd1',
        'n1',
        expect.any(Uint8Array),
        'image/png',
        'p.png'
      );
      expect(mockImageSave).not.toHaveBeenCalled();
      expect(images(lastDraft(onChange))[0]!.attrs).toMatchObject({ imageId: 'notes_n1_0' });
    });

    it('routes the toolbar Image button to the task attachment store when itemId/itemType="task" (gh#106)', async () => {
      mockPickAndSaveForTask.mockResolvedValue(['tasks_t1_0']);
      const { ref, onChange } = renderEditor({ itemId: 't1', itemType: 'task' });
      await screen.findByRole('textbox', { name: 'Comment' });
      await act(async () => {
        ref.current!.focus();
      });
      fireEvent.click(screen.getByRole('button', { name: 'Image' }));
      await waitFor(() => expect(images(lastDraft(onChange))).toHaveLength(1));
      expect(mockPickAndSaveForTask).toHaveBeenCalledWith('sd1', 't1');
      expect(mockPickAndSave).not.toHaveBeenCalled();
      expect(images(lastDraft(onChange))[0]!.attrs).toMatchObject({ imageId: 'tasks_t1_0' });
    });
  });

  describe('file attachments (gh#106)', () => {
    const files = (draft: CommentDraft) =>
      (docOf(draft).content as { type: string; attrs?: Record<string, unknown> }[]).filter(
        (n) => n.type === 'notecoveFile'
      );

    it('inserts a file picked with the toolbar Attach file button', async () => {
      mockPickAndAddFile.mockResolvedValue({
        attachmentId: 'att-1',
        filename: 'notes.txt',
        mimeType: 'text/plain',
        size: 23,
      });
      const { ref, onChange } = renderEditor({ itemId: 't1', itemType: 'task' });
      await screen.findByRole('textbox', { name: 'Comment' });
      await act(async () => {
        ref.current!.focus();
      });
      fireEvent.click(screen.getByRole('button', { name: 'Attach file' }));
      await waitFor(() => expect(files(lastDraft(onChange))).toHaveLength(1));
      expect(mockPickAndAddFile).toHaveBeenCalledWith('task', 't1', 'sd1');
      expect(files(lastDraft(onChange))[0]!.attrs).toMatchObject({
        attachmentId: 'att-1',
        filename: 'notes.txt',
        mimeType: 'text/plain',
      });
    });

    it('does nothing when the Attach file picker is canceled', async () => {
      mockPickAndAddFile.mockResolvedValue(null);
      const { ref, onChange } = renderEditor({ itemId: 't1', itemType: 'task' });
      await screen.findByRole('textbox', { name: 'Comment' });
      await act(async () => {
        ref.current!.focus();
      });
      fireEvent.click(screen.getByRole('button', { name: 'Attach file' }));
      await waitFor(() => expect(mockPickAndAddFile).toHaveBeenCalled());
      expect(files(lastDraft(onChange))).toHaveLength(0);
    });

    it('does nothing when there is no itemId (no legacy fallback for generic files)', async () => {
      const { ref } = renderEditor();
      await screen.findByRole('textbox', { name: 'Comment' });
      await act(async () => {
        ref.current!.focus();
      });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Attach file' }));
      });
      expect(mockPickAndAddFile).not.toHaveBeenCalled();
    });

    it('saves a dropped non-image file via attachment.addFile and inserts it', async () => {
      mockAddFile.mockResolvedValue({
        attachmentId: 'att-2',
        filename: 'dropped.txt',
        mimeType: 'text/plain',
        size: 10,
      });
      const { onChange } = renderEditor({ itemId: 'n1' });
      await screen.findByRole('textbox', { name: 'Comment' });
      const file = new File([new Uint8Array([1, 2, 3])], 'dropped.txt', { type: 'text/plain' });
      fireEvent.drop(editorEl(), {
        dataTransfer: {
          files: [file],
          items: [{ kind: 'file', type: 'text/plain', getAsFile: () => file }],
          types: ['Files'],
          getData: () => '',
        },
      });
      await waitFor(() => expect(files(lastDraft(onChange))).toHaveLength(1));
      expect(mockAddFile).toHaveBeenCalledWith(
        'note',
        'n1',
        'sd1',
        '/tmp/dropped.txt',
        'text/plain'
      );
      expect(files(lastDraft(onChange))[0]!.attrs).toMatchObject({
        attachmentId: 'att-2',
        filename: 'dropped.txt',
      });
    });

    it('routes a dropped file to the task attachment store when itemId/itemType="task"', async () => {
      mockAddFile.mockResolvedValue({
        attachmentId: 'att-3',
        filename: 'dropped.txt',
        mimeType: 'text/plain',
        size: 10,
      });
      const { onChange } = renderEditor({ itemId: 't1', itemType: 'task' });
      await screen.findByRole('textbox', { name: 'Comment' });
      const file = new File([new Uint8Array([1, 2, 3])], 'dropped.txt', { type: 'text/plain' });
      fireEvent.drop(editorEl(), {
        dataTransfer: {
          files: [file],
          items: [{ kind: 'file', type: 'text/plain', getAsFile: () => file }],
          types: ['Files'],
          getData: () => '',
        },
      });
      await waitFor(() => expect(files(lastDraft(onChange))).toHaveLength(1));
      expect(mockAddFile).toHaveBeenCalledWith(
        'task',
        't1',
        'sd1',
        '/tmp/dropped.txt',
        'text/plain'
      );
    });
  });
});
