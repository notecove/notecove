/**
 * Test that the Hashtag extension suppresses autocomplete suggestions
 * when the cursor is moved programmatically (e.g., cursor position restoration
 * on task detail open), rather than by user typing.
 *
 * Regression test for: hashtag autocomplete showing when task detail is opened
 * if a hashtag is the last thing in the description.
 */

import { Editor } from '@tiptap/core';
import { PluginKey } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import { Hashtag } from '../Hashtag';

// The y-prosemirror sync plugin uses this key to mark Yjs-driven transactions
const ySyncPluginKey = new PluginKey('y-sync');

// Mock window.electronAPI
const mockGetAll = jest.fn().mockResolvedValue([]);
const mockElectronAPI = {
  tag: {
    getAll: mockGetAll,
  },
};

if (!global.window) {
  // @ts-expect-error - mocking global
  global.window = {};
}
// @ts-expect-error - mocking electronAPI
global.window.electronAPI = mockElectronAPI;

describe('Hashtag suggestion suppression on load', () => {
  let editor: Editor;

  beforeEach(() => {
    mockGetAll.mockClear();
  });

  afterEach(() => {
    if (editor) {
      editor.destroy();
    }
  });

  it('userHasTypedSinceLoad starts as false', () => {
    editor = new Editor({
      extensions: [StarterKit, Hashtag],
      content: '',
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((editor.storage as any)['hashtag'].userHasTypedSinceLoad).toBe(false);
  });

  it('userHasTypedSinceLoad stays false after a selection-only transaction', () => {
    editor = new Editor({
      extensions: [StarterKit, Hashtag],
      content: 'some text #react',
    });

    // Move cursor to end (simulating cursor restoration, e.g. from useEditorStateRestoration)
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((editor.storage as any)['hashtag'].userHasTypedSinceLoad).toBe(false);
  });

  it('userHasTypedSinceLoad becomes true after a local doc-changing transaction', () => {
    editor = new Editor({
      extensions: [StarterKit, Hashtag],
      content: 'some text ',
    });

    // Simulate user typing
    editor.commands.insertContent('#');

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((editor.storage as any)['hashtag'].userHasTypedSinceLoad).toBe(true);
  });

  it('userHasTypedSinceLoad stays false after a Yjs sync transaction (isChangeOrigin: true)', () => {
    editor = new Editor({
      extensions: [StarterKit, Hashtag],
      content: '',
    });

    // Simulate a Yjs-driven document update: dispatch a transaction with isChangeOrigin meta.
    // This is what y-prosemirror does when applying remote/load updates.
    const { tr } = editor.state;
    tr.insertText('some text #react', 1);
    tr.setMeta(ySyncPluginKey, { isChangeOrigin: true });
    editor.view.dispatch(tr);

    // The flag must stay false — Yjs sync is not user typing
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((editor.storage as any)['hashtag'].userHasTypedSinceLoad).toBe(false);
  });

  it('getAll is not called when cursor is moved to hashtag position without typing', async () => {
    editor = new Editor({
      extensions: [StarterKit, Hashtag],
      content: 'some text #react',
    });

    // Move cursor to inside the #react range (simulating restoration)
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);

    // Allow any async items() calls to settle
    await new Promise((resolve) => setTimeout(resolve, 50));

    // getAll should NOT have been called because user hasn't typed yet
    expect(mockGetAll).not.toHaveBeenCalled();
  });

  it('getAll is called after user types following cursor restoration', async () => {
    editor = new Editor({
      extensions: [StarterKit, Hashtag],
      content: 'some text ',
    });

    // User types a # character
    editor.commands.insertContent('#r');

    // Allow async items() call to settle
    await new Promise((resolve) => setTimeout(resolve, 50));

    // getAll SHOULD have been called because user typed
    expect(mockGetAll).toHaveBeenCalled();
  });
});
