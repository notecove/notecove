/**
 * Tests for TicketAutolink Extension (gh#130)
 *
 * Verifies the live-typing scanner: a unique slug candidate auto-converts to
 * [[T:id|title]] syntax as its own undo-coalescable step, an ambiguous candidate opens
 * a disambiguation picker instead of touching the text, and candidates inside code
 * spans/blocks or already-existing [[T:...]] syntax are never scanned at all.
 *
 * These tests use a plain @tiptap/core Editor with no React host (matching TaskLink.
 * test.ts's existing convention), so ReactRenderer is mocked to verify TicketAutolink.
 * ts's own wiring rather than React's render output.
 */
jest.mock('@tiptap/react', () => {
  const actual = jest.requireActual('@tiptap/react');
  const MockReactRenderer = jest
    .fn()
    .mockImplementation((component: unknown, options: { props?: Record<string, unknown> }) => {
      const element = document.createElement('div');
      element.classList.add('react-renderer');
      return {
        component,
        props: options.props ?? {},
        element,
        ref: null,
        destroy: jest.fn(),
        updateProps: jest.fn(),
      };
    });
  return { ...actual, ReactRenderer: MockReactRenderer };
});

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { ReactRenderer } from '@tiptap/react';
import { TicketAutolinkExtension, resetTicketAutolinkStateForTests } from '../TicketAutolink';
import { flushPromises, waitForCondition } from '../../../../__tests__/test-utils';
import type { ProjectCache } from '../../../../types/electron/project-types';
import type { SlugMatch } from '@notecove/shared';

const TASK_ID_1 = 'abcd0000000000000000000000';
const TASK_ID_2 = 'abce0000000000000000000000';

function slugMatch(taskId: string, title: string, short: string): SlugMatch {
  const uniquePrefix = short.split('-')[1] ?? '';
  return {
    taskId,
    title,
    slug: { full: `${short}:${taskId}`, short, uniquePrefix, rest: taskId },
  };
}

const PROJECT_FOO: ProjectCache = {
  id: 'proj1',
  name: 'Foo',
  description: null,
  slugPrefix: 'foo',
  sdId: 'sd1',
  defaultFolderId: null,
  created: 0,
  modified: 0,
  deleted: false,
  order: 0,
  taskCount: 0,
  openTaskCount: 0,
  fieldVisibility: {
    slug: true,
    typeBadge: true,
    tags: true,
    folderPath: true,
    priority: true,
    modifiedTime: true,
    relationships: true,
    discussion: true,
    assignee: true,
  },
};

const mockResolveSlugPrefix = jest.fn();
const mockProjectList = jest.fn();

beforeEach(() => {
  resetTicketAutolinkStateForTests();
  mockResolveSlugPrefix.mockReset();
  mockProjectList.mockReset().mockResolvedValue([PROJECT_FOO]);

  (window as unknown as { electronAPI: unknown }).electronAPI = {
    project: {
      list: mockProjectList,
      onCreated: jest.fn(),
      onRestored: jest.fn(),
      onDeleted: jest.fn(),
      onPurged: jest.fn(),
    },
    task: { resolveSlugPrefix: mockResolveSlugPrefix },
  };
});

async function createReadyEditor(): Promise<Editor> {
  const editor = new Editor({
    extensions: [StarterKit, TicketAutolinkExtension],
    content: '<p></p>',
  });
  // Let the lazily-kicked-off project-prefix fetch resolve before typing.
  await flushPromises();
  await flushPromises();
  return editor;
}

describe('TicketAutolink extension', () => {
  it('auto-links a unique slug candidate the moment it resolves to exactly one task', async () => {
    mockResolveSlugPrefix.mockResolvedValue({
      type: 'exact',
      matches: [slugMatch(TASK_ID_1, 'My Task', 'foo-abc')],
    });

    const editor = await createReadyEditor();
    editor.commands.insertContent('FOO-abc');

    await waitForCondition(() => mockResolveSlugPrefix.mock.calls.length > 0);
    await flushPromises();
    await flushPromises();

    expect(mockResolveSlugPrefix).toHaveBeenCalledWith('foo', 'abc');
    expect(editor.getText()).toBe(`[[T:${TASK_ID_1}|My Task]]`);
    editor.destroy();
  });

  it('performs the auto-link conversion as its own transaction (undo-coalescable step)', async () => {
    mockResolveSlugPrefix.mockResolvedValue({
      type: 'exact',
      matches: [slugMatch(TASK_ID_1, 'My Task', 'foo-abc')],
    });

    const editor = await createReadyEditor();
    const metas: unknown[] = [];
    editor.on('transaction', ({ transaction }) => {
      metas.push(transaction.getMeta('ticketAutolink'));
    });

    editor.commands.insertContent('FOO-abc');
    await waitForCondition(() => mockResolveSlugPrefix.mock.calls.length > 0);
    await flushPromises();
    await flushPromises();

    // The typing transaction itself carries no ticketAutolink meta; the conversion is a
    // later, separate dispatch that does.
    expect(metas[0]).not.toBe(true);
    expect(metas.some((meta) => meta === true)).toBe(true);
    editor.destroy();
  });

  it('opens a disambiguation picker pre-filled with every match, scoped to the typed project, and leaves the text untouched', async () => {
    mockResolveSlugPrefix.mockResolvedValue({
      type: 'ambiguous',
      matches: [
        slugMatch(TASK_ID_1, 'Task One', 'foo-abc'),
        slugMatch(TASK_ID_2, 'Task Two', 'foo-abd'),
      ],
    });

    const editor = await createReadyEditor();
    editor.commands.insertContent('FOO-abc');

    await waitForCondition(() => mockResolveSlugPrefix.mock.calls.length > 0);
    await flushPromises();
    await flushPromises();

    expect(mockResolveSlugPrefix).toHaveBeenCalledWith('foo', 'abc');
    expect(editor.getText()).toBe('FOO-abc');

    const rendererMock = ReactRenderer as unknown as jest.Mock;
    expect(rendererMock).toHaveBeenCalled();
    const lastCallProps = rendererMock.mock.calls[rendererMock.mock.calls.length - 1][1].props as {
      items: Array<{ id: string; title: string }>;
    };
    expect(lastCallProps.items.map((item) => item.id)).toEqual([TASK_ID_1, TASK_ID_2]);
    editor.destroy();
  });

  it('never scans a candidate inside a code block', async () => {
    mockResolveSlugPrefix.mockResolvedValue({
      type: 'exact',
      matches: [slugMatch(TASK_ID_1, 'My Task', 'foo-abc')],
    });

    const editor = await createReadyEditor();
    editor.commands.setContent('<pre><code>FOO-ab</code></pre>');
    editor.commands.focus('end');
    editor.commands.insertContent('c'); // doc-changing, cursor stays inside the code block

    await flushPromises();
    await flushPromises();

    expect(mockResolveSlugPrefix).not.toHaveBeenCalled();
    editor.destroy();
  });

  it('never re-scans a candidate-looking substring already inside existing [[T:...]] syntax', async () => {
    mockResolveSlugPrefix.mockResolvedValue({
      type: 'exact',
      matches: [slugMatch(TASK_ID_1, 'My Task', 'foo-abc')],
    });

    const editor = await createReadyEditor();
    editor.commands.setContent(`<p>See [[T:${TASK_ID_1}|FOO-abc]]</p>`);
    editor.commands.focus('end');
    editor.commands.insertContent(' more'); // doc-changing; text behind cursor is " more"

    await flushPromises();
    await flushPromises();

    expect(mockResolveSlugPrefix).not.toHaveBeenCalled();
    editor.destroy();
  });

  it('recognizes a project created after the editor already fetched the known-prefix list', async () => {
    mockProjectList.mockResolvedValueOnce([]); // no projects known yet at mount time
    const onCreatedHandlers: Array<() => void> = [];
    (
      window as unknown as { electronAPI: { project: { onCreated: jest.Mock } } }
    ).electronAPI.project.onCreated = jest.fn((handler: () => void) => {
      onCreatedHandlers.push(handler);
      return () => {};
    });

    const editor = await createReadyEditor(); // mounts with zero known prefixes

    editor.commands.insertContent('FOO-abc');
    await flushPromises();
    await flushPromises();
    expect(mockResolveSlugPrefix).not.toHaveBeenCalled(); // 'foo' wasn't known yet

    // A new project is created mid-session; the renderer is notified.
    mockProjectList.mockResolvedValueOnce([PROJECT_FOO]);
    onCreatedHandlers.forEach((handler) => handler());
    await flushPromises();
    await flushPromises();

    mockResolveSlugPrefix.mockResolvedValue({
      type: 'exact',
      matches: [slugMatch(TASK_ID_1, 'My Task', 'foo-xyz')],
    });
    editor.commands.insertContent(' FOO-xyz');
    await waitForCondition(() => mockResolveSlugPrefix.mock.calls.length > 0);

    expect(mockResolveSlugPrefix).toHaveBeenCalledWith('foo', 'xyz');
    editor.destroy();
  });
});

/**
 * Dispatches a fake clipboard paste directly through the view's `handlePaste` prop
 * chain, bypassing jsdom's limited ClipboardEvent support - mirrors how ProseMirror
 * itself invokes handlePaste(view, event, slice) internally.
 */
function pastePlainText(editor: Editor, text: string): boolean {
  const fakeEvent = {
    clipboardData: { getData: (type: string) => (type === 'text/plain' ? text : '') },
    preventDefault: jest.fn(),
  } as unknown as ClipboardEvent;
  return (
    editor.view.someProp(
      'handlePaste',
      (f) => f(editor.view, fakeEvent, editor.state.schema.nodes['text'] as never) as boolean
    ) ?? false
  );
}

describe('TicketAutolink extension - paste (gh#130 Phase 3)', () => {
  it('auto-links a unique slug candidate found anywhere in pasted plain text', async () => {
    mockResolveSlugPrefix.mockResolvedValue({
      type: 'exact',
      matches: [slugMatch(TASK_ID_1, 'My Task', 'foo-abc')],
    });

    const editor = await createReadyEditor();
    const handled = pastePlainText(editor, 'Please see FOO-abc for details');

    expect(handled).toBe(true);
    await waitForCondition(() => mockResolveSlugPrefix.mock.calls.length > 0);
    await flushPromises();
    await flushPromises();

    expect(mockResolveSlugPrefix).toHaveBeenCalledWith('foo', 'abc');
    expect(editor.getText()).toBe(`Please see [[T:${TASK_ID_1}|My Task]] for details`);
    editor.destroy();
  });

  it('opens a disambiguation picker for an ambiguous slug pasted mid-sentence, leaving the text untouched', async () => {
    mockResolveSlugPrefix.mockResolvedValue({
      type: 'ambiguous',
      matches: [
        slugMatch(TASK_ID_1, 'Task One', 'foo-abc'),
        slugMatch(TASK_ID_2, 'Task Two', 'foo-abd'),
      ],
    });

    const editor = await createReadyEditor();
    const handled = pastePlainText(editor, 'Please see FOO-abc for details');

    expect(handled).toBe(true);
    await waitForCondition(() => mockResolveSlugPrefix.mock.calls.length > 0);
    await flushPromises();
    await flushPromises();

    expect(editor.getText()).toBe('Please see FOO-abc for details');
    const rendererMock = ReactRenderer as unknown as jest.Mock;
    expect(rendererMock).toHaveBeenCalled();
    const lastCallProps = rendererMock.mock.calls[rendererMock.mock.calls.length - 1][1].props as {
      items: Array<{ id: string; title: string }>;
    };
    expect(lastCallProps.items.map((item) => item.id)).toEqual([TASK_ID_1, TASK_ID_2]);
    editor.destroy();
  });

  it('auto-links multiple unique slug candidates in the same paste', async () => {
    mockResolveSlugPrefix.mockImplementation((_prefix: string, partialId: string) => {
      if (partialId === 'abc') {
        return Promise.resolve({
          type: 'exact',
          matches: [slugMatch(TASK_ID_1, 'Task One', 'foo-abc')],
        });
      }
      return Promise.resolve({
        type: 'exact',
        matches: [slugMatch(TASK_ID_2, 'Task Two', 'foo-abd')],
      });
    });

    const editor = await createReadyEditor();
    const handled = pastePlainText(editor, 'See FOO-abc and FOO-abd');

    expect(handled).toBe(true);
    await waitForCondition(() => mockResolveSlugPrefix.mock.calls.length >= 2);
    await flushPromises();
    await flushPromises();

    expect(editor.getText()).toBe(
      `See [[T:${TASK_ID_1}|Task One]] and [[T:${TASK_ID_2}|Task Two]]`
    );
    editor.destroy();
  });

  it('never intercepts a paste whose plain text has no slug candidate', async () => {
    const editor = await createReadyEditor();
    const handled = pastePlainText(editor, 'Just some ordinary text');

    expect(handled).toBe(false);
    expect(mockResolveSlugPrefix).not.toHaveBeenCalled();
    editor.destroy();
  });
});

/**
 * Comment-composer parity (gh#130 Phase 4): CommentEditor.tsx is a standalone TipTap
 * editor with no Yjs/Collaboration binding (its own file header: "no Yjs - the result is
 * a serialized ProseMirror doc sent over IPC at submit time"). createReadyEditor()'s
 * [StarterKit, TicketAutolinkExtension] setup is already architecturally identical in
 * that respect - no ySyncPlugin/yUndoPlugin is registered - so it doubles as a faithful
 * stand-in for the comment composer's editing context without needing to duplicate
 * CommentEditor's full extension list.
 *
 * isUndoRedoTransaction() (TicketAutolink.ts) detects undo/redo only via y-tiptap's
 * ySyncPluginKey state, which is undefined with no Yjs plugin registered, so that guard
 * is silently a permanent no-op here - exactly the gap gh#130 Phase 4's research flagged.
 * Without a Yjs-independent fix, undoing an auto-conversion puts the bare slug back,
 * which the live-typing scanner (already primed via resolutionCache) re-detects and
 * re-converts in the very same synchronous view.update() - making Undo appear to do
 * nothing, exactly as Phase 2 found and fixed for the Yjs-bound main editor, but left
 * unguarded here.
 */
describe('TicketAutolink extension - comment composer parity, no Yjs (gh#130 Phase 4)', () => {
  it('does not immediately re-convert an auto-linked slug when Undo restores the bare text', async () => {
    mockResolveSlugPrefix.mockResolvedValue({
      type: 'exact',
      matches: [slugMatch(TASK_ID_1, 'My Task', 'foo-abc')],
    });

    const editor = await createReadyEditor();
    editor.commands.insertContent('FOO-abc');
    await waitForCondition(() => mockResolveSlugPrefix.mock.calls.length > 0);
    await flushPromises();
    await flushPromises();
    expect(editor.getText()).toBe(`[[T:${TASK_ID_1}|My Task]]`);

    editor.commands.undo();
    await flushPromises();
    await flushPromises();

    expect(editor.getText()).toBe('FOO-abc');
    editor.destroy();
  });

  it('still converts a freshly re-typed identical slug elsewhere in the document', async () => {
    mockResolveSlugPrefix.mockResolvedValue({
      type: 'exact',
      matches: [slugMatch(TASK_ID_1, 'My Task', 'foo-abc')],
    });

    const editor = await createReadyEditor();
    editor.commands.insertContent('FOO-abc');
    await waitForCondition(() => mockResolveSlugPrefix.mock.calls.length > 0);
    await flushPromises();
    await flushPromises();
    expect(editor.getText()).toBe(`[[T:${TASK_ID_1}|My Task]]`);

    // Unrelated edit elsewhere, then retype the same slug fresh - this must still convert
    // (the Undo fix must be scoped to the specific restored span, not the candidate value).
    // The result is already cached from the first conversion above, so this resolves
    // synchronously via the cache-hit path rather than calling resolveSlugPrefix again.
    editor.commands.insertContent(' and also ');
    editor.commands.insertContent('FOO-abc');
    await waitForCondition(() => editor.getText().endsWith(`[[T:${TASK_ID_1}|My Task]]`));
    await flushPromises();
    await flushPromises();

    expect(editor.getText()).toBe(`[[T:${TASK_ID_1}|My Task]] and also [[T:${TASK_ID_1}|My Task]]`);
    editor.destroy();
  });
});
