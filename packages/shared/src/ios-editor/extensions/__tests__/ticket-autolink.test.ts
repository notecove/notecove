/**
 * @jest-environment jsdom
 *
 * Tests for the iOS Ticket Autolink Extension (gh#130 Phase 7)
 *
 * Verifies the live-typing scanner: a unique slug candidate auto-converts to
 * [[T:id|title]] syntax as its own undo-coalescable step, an ambiguous candidate opens a
 * hand-rolled disambiguation picker instead of touching the text, and candidates inside
 * code spans/blocks or already-existing [[T:...]] syntax are never scanned at all.
 *
 * Mirrors desktop's TicketAutolink.test.ts scenarios, minus paste handling (out of scope
 * for this phase) and minus the live project-list-invalidation scenario (iOS fetches the
 * known-prefix set once per process lifetime - see ticket-autolink.ts's file header).
 * Adds a real-Yjs undo-isolation scenario (using an actual Y.Doc + Collaboration, rather
 * than desktop's no-Yjs-host comment-composer-parity substitute) since the iOS editor is
 * always Yjs-bound.
 */
jest.mock('../../swift-bridge.js', () => ({
  swiftRequest: jest.fn(),
  postToSwift: jest.fn(),
  resolveSwiftRequest: jest.fn(),
}));

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Collaboration } from '@tiptap/extension-collaboration';
import * as Y from 'yjs';
import {
  iOSTicketAutolink,
  resetTicketAutolinkStateForTests,
  isTicketAutolinkPickerActive,
} from '../ticket-autolink.js';
import { swiftRequest } from '../../swift-bridge.js';
import type { SlugMatch, SlugResolutionResult } from '../../../utils/task-slug.js';

const mockSwiftRequest = swiftRequest as jest.MockedFunction<typeof swiftRequest>;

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

function flushPromises(): Promise<void> {
  return new Promise((resolve) => process.nextTick(resolve));
}

async function waitForCondition(
  predicate: () => boolean,
  options: { timeout?: number; interval?: number } = {}
): Promise<void> {
  const { timeout = 1000, interval = 5 } = options;
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeout) {
      throw new Error('waitForCondition: timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}

function mockSwiftResponses(
  knownPrefixes: string[],
  resolveSlugPrefix: (
    projectSlugPrefix: string,
    partialId: string
  ) => SlugResolutionResult | Promise<SlugResolutionResult>
): void {
  mockSwiftRequest.mockImplementation((action: string, params: Record<string, unknown>) => {
    if (action === 'getKnownProjectSlugPrefixes') {
      return Promise.resolve(knownPrefixes) as never;
    }
    if (action === 'resolveSlugPrefix') {
      const { projectSlugPrefix, partialId } = params as {
        projectSlugPrefix: string;
        partialId: string;
      };
      return Promise.resolve(resolveSlugPrefix(projectSlugPrefix, partialId)) as never;
    }
    throw new Error(`Unexpected swiftRequest action: ${action}`);
  });
}

beforeEach(() => {
  resetTicketAutolinkStateForTests();
  mockSwiftRequest.mockReset();
});

async function createReadyEditor(): Promise<Editor> {
  const editor = new Editor({
    extensions: [StarterKit, iOSTicketAutolink],
    content: '<p></p>',
  });
  // Let the lazily-kicked-off project-prefix fetch resolve before typing.
  await flushPromises();
  await flushPromises();
  return editor;
}

describe('iOS ticket autolink extension', () => {
  it('auto-links a unique slug candidate the moment it resolves to exactly one task', async () => {
    mockSwiftResponses(['foo'], () => ({
      type: 'exact',
      matches: [slugMatch(TASK_ID_1, 'My Task', 'foo-abc')],
    }));

    const editor = await createReadyEditor();
    editor.commands.insertContent('FOO-abc');

    await waitForCondition(() =>
      mockSwiftRequest.mock.calls.some(([action]) => action === 'resolveSlugPrefix')
    );
    await flushPromises();
    await flushPromises();

    expect(mockSwiftRequest).toHaveBeenCalledWith('resolveSlugPrefix', {
      projectSlugPrefix: 'foo',
      partialId: 'abc',
    });
    expect(editor.getText()).toBe(`[[T:${TASK_ID_1}|My Task]]`);
    editor.destroy();
  });

  it('performs the auto-link conversion as its own transaction (undo-coalescable step)', async () => {
    mockSwiftResponses(['foo'], () => ({
      type: 'exact',
      matches: [slugMatch(TASK_ID_1, 'My Task', 'foo-abc')],
    }));

    const editor = await createReadyEditor();
    const metas: unknown[] = [];
    editor.on('transaction', ({ transaction }) => {
      metas.push(transaction.getMeta('ticketAutolink'));
    });

    editor.commands.insertContent('FOO-abc');
    await waitForCondition(() =>
      mockSwiftRequest.mock.calls.some(([action]) => action === 'resolveSlugPrefix')
    );
    await flushPromises();
    await flushPromises();

    // The typing transaction itself carries no ticketAutolink meta; the conversion is a
    // later, separate dispatch that does.
    expect(metas[0]).not.toBe(true);
    expect(metas.some((meta) => meta === true)).toBe(true);
    editor.destroy();
  });

  it('opens a disambiguation picker pre-filled with every match, scoped to the typed project, and leaves the text untouched', async () => {
    mockSwiftResponses(['foo'], () => ({
      type: 'ambiguous',
      matches: [
        slugMatch(TASK_ID_1, 'Task One', 'foo-abc'),
        slugMatch(TASK_ID_2, 'Task Two', 'foo-abd'),
      ],
    }));

    const editor = await createReadyEditor();
    editor.commands.insertContent('FOO-abc');

    await waitForCondition(() =>
      mockSwiftRequest.mock.calls.some(([action]) => action === 'resolveSlugPrefix')
    );
    await flushPromises();
    await flushPromises();

    expect(mockSwiftRequest).toHaveBeenCalledWith('resolveSlugPrefix', {
      projectSlugPrefix: 'foo',
      partialId: 'abc',
    });
    expect(editor.getText()).toBe('FOO-abc');
    expect(isTicketAutolinkPickerActive()).toBe(true);

    const items = Array.from(
      document.querySelectorAll('.ticket-autolink-picker-item')
    ) as HTMLElement[];
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining('Task One'),
      expect.stringContaining('Task Two'),
    ]);
    editor.destroy();
  });

  it('applies the selected match when a picker item is clicked', async () => {
    mockSwiftResponses(['foo'], () => ({
      type: 'ambiguous',
      matches: [
        slugMatch(TASK_ID_1, 'Task One', 'foo-abc'),
        slugMatch(TASK_ID_2, 'Task Two', 'foo-abd'),
      ],
    }));

    const editor = await createReadyEditor();
    editor.commands.insertContent('FOO-abc');
    await waitForCondition(() =>
      mockSwiftRequest.mock.calls.some(([action]) => action === 'resolveSlugPrefix')
    );
    await flushPromises();
    await flushPromises();
    expect(isTicketAutolinkPickerActive()).toBe(true);

    const second = document.querySelectorAll('.ticket-autolink-picker-item')[1] as HTMLElement;
    second.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(editor.getText()).toBe(`[[T:${TASK_ID_2}|Task Two]]`);
    expect(isTicketAutolinkPickerActive()).toBe(false);
    editor.destroy();
  });

  it('closes the picker on Escape without touching the text', async () => {
    mockSwiftResponses(['foo'], () => ({
      type: 'ambiguous',
      matches: [
        slugMatch(TASK_ID_1, 'Task One', 'foo-abc'),
        slugMatch(TASK_ID_2, 'Task Two', 'foo-abd'),
      ],
    }));

    const editor = await createReadyEditor();
    editor.commands.insertContent('FOO-abc');
    await waitForCondition(() =>
      mockSwiftRequest.mock.calls.some(([action]) => action === 'resolveSlugPrefix')
    );
    await flushPromises();
    await flushPromises();
    expect(isTicketAutolinkPickerActive()).toBe(true);

    const handled = editor.view.someProp('handleKeyDown', (f) =>
      f(editor.view, new KeyboardEvent('keydown', { key: 'Escape' }))
    );

    expect(handled).toBe(true);
    expect(isTicketAutolinkPickerActive()).toBe(false);
    expect(editor.getText()).toBe('FOO-abc');
    editor.destroy();
  });

  it('never scans a candidate inside a code block', async () => {
    mockSwiftResponses(['foo'], () => ({
      type: 'exact',
      matches: [slugMatch(TASK_ID_1, 'My Task', 'foo-abc')],
    }));

    const editor = await createReadyEditor();
    editor.commands.setContent('<pre><code>FOO-ab</code></pre>');
    editor.commands.focus('end');
    editor.commands.insertContent('c'); // doc-changing, cursor stays inside the code block

    await flushPromises();
    await flushPromises();

    expect(mockSwiftRequest.mock.calls.some(([action]) => action === 'resolveSlugPrefix')).toBe(
      false
    );
    editor.destroy();
  });

  it('never re-scans a candidate-looking substring already inside existing [[T:...]] syntax', async () => {
    mockSwiftResponses(['foo'], () => ({
      type: 'exact',
      matches: [slugMatch(TASK_ID_1, 'My Task', 'foo-abc')],
    }));

    const editor = await createReadyEditor();
    editor.commands.setContent(`<p>See [[T:${TASK_ID_1}|FOO-abc]]</p>`);
    editor.commands.focus('end');
    editor.commands.insertContent(' more'); // doc-changing; text behind cursor is " more"

    await flushPromises();
    await flushPromises();

    expect(mockSwiftRequest.mock.calls.some(([action]) => action === 'resolveSlugPrefix')).toBe(
      false
    );
    editor.destroy();
  });

  it('fetches the known-prefix list exactly once per process, even across multiple editor instances', async () => {
    mockSwiftResponses(['foo'], () => ({
      type: 'exact',
      matches: [slugMatch(TASK_ID_1, 'My Task', 'foo-abc')],
    }));

    const editorOne = await createReadyEditor();
    editorOne.destroy();
    const editorTwo = await createReadyEditor();

    expect(
      mockSwiftRequest.mock.calls.filter(([action]) => action === 'getKnownProjectSlugPrefixes')
        .length
    ).toBe(1);
    editorTwo.destroy();
  });
});

/**
 * Real-Yjs undo isolation (gh#130 Phase 7): unlike desktop's comment-composer-parity
 * substitute (which has no Yjs binding at all), the iOS editor is always Yjs-bound via
 * Collaboration, so this exercises the actual yUndoPluginKey/ySyncPluginKey guards
 * ticket-autolink.ts relies on, with a real Y.Doc and Y.UndoManager rather than
 * prosemirror-history.
 */
describe('iOS ticket autolink extension - real Yjs undo isolation', () => {
  it('does not immediately re-convert an auto-linked slug when Undo restores the bare text', async () => {
    mockSwiftResponses(['foo'], () => ({
      type: 'exact',
      matches: [slugMatch(TASK_ID_1, 'My Task', 'foo-abc')],
    }));

    const ydoc = new Y.Doc();
    const editor = new Editor({
      extensions: [
        StarterKit.configure({ undoRedo: false }),
        Collaboration.configure({ document: ydoc, field: 'content' }),
        iOSTicketAutolink,
      ],
      content: '<p></p>',
    });
    await flushPromises();
    await flushPromises();

    editor.commands.insertContent('FOO-abc');
    await waitForCondition(() =>
      mockSwiftRequest.mock.calls.some(([action]) => action === 'resolveSlugPrefix')
    );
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
    mockSwiftResponses(['foo'], () => ({
      type: 'exact',
      matches: [slugMatch(TASK_ID_1, 'My Task', 'foo-abc')],
    }));

    const ydoc = new Y.Doc();
    const editor = new Editor({
      extensions: [
        StarterKit.configure({ undoRedo: false }),
        Collaboration.configure({ document: ydoc, field: 'content' }),
        iOSTicketAutolink,
      ],
      content: '<p></p>',
    });
    await flushPromises();
    await flushPromises();

    editor.commands.insertContent('FOO-abc');
    await waitForCondition(() =>
      mockSwiftRequest.mock.calls.some(([action]) => action === 'resolveSlugPrefix')
    );
    await flushPromises();
    await flushPromises();
    expect(editor.getText()).toBe(`[[T:${TASK_ID_1}|My Task]]`);

    // Unrelated edit elsewhere, then retype the same slug fresh - this must still convert
    // (the Undo fix must be scoped to the specific restored span, not the candidate value).
    editor.commands.insertContent(' and also ');
    editor.commands.insertContent('FOO-abc');
    await waitForCondition(() => editor.getText().endsWith(`[[T:${TASK_ID_1}|My Task]]`));
    await flushPromises();
    await flushPromises();

    expect(editor.getText()).toBe(`[[T:${TASK_ID_1}|My Task]] and also [[T:${TASK_ID_1}|My Task]]`);
    editor.destroy();
  });
});
