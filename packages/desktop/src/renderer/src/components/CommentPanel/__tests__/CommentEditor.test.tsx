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

const mockImageSave = jest.fn();
const mockPickAndSave = jest.fn();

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
    media: { getByRef: jest.fn().mockResolvedValue(null) },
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
  });
});
