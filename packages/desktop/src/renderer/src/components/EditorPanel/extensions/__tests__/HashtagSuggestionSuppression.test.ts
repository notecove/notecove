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

describe('Hashtag suggestion suppression on cursor navigation after typing', () => {
  let editor: Editor;

  beforeEach(() => {
    mockGetAll.mockClear();
  });

  afterEach(() => {
    if (editor) {
      editor.destroy();
    }
  });

  /**
   * Helper: simulate local typing transactions to set userHasTypedSinceLoad=true
   * without disrupting the hashtag content under test.
   * Inserts a character at the start and immediately deletes it.
   */
  function simulateTyping(ed: Editor): void {
    const tr = ed.state.tr.insertText(' ', 1);
    ed.view.dispatch(tr);
    const tr2 = ed.state.tr.delete(1, 2);
    ed.view.dispatch(tr2);
  }

  it('getAll is NOT called when cursor navigates into hashtag after user has already typed', async () => {
    // Mock a matching tag so items() returns non-empty when suggestion activates.
    // Without the fix, activating the suggestion would call getAll.
    mockGetAll.mockResolvedValue([{ id: '1', name: 'react', count: 3 }]);

    editor = new Editor({
      extensions: [StarterKit, Hashtag],
      content: 'some text #react',
    });

    // Simulate user having typed something — sets userHasTypedSinceLoad=true
    simulateTyping(editor);
    mockGetAll.mockClear(); // reset after typing simulation

    // Navigate cursor to end of #react (selection-only, no doc change)
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);

    // Allow any async items() calls to settle
    await new Promise((resolve) => setTimeout(resolve, 50));

    // getAll should NOT be called — navigating into an existing hashtag must not
    // activate autocomplete. When inactive, ArrowDown/Up pass through to default
    // ProseMirror line navigation instead of being consumed by the suggestion list.
    expect(mockGetAll).not.toHaveBeenCalled();
  });

  it('getAll IS called when user is actively typing a hashtag (no regression)', async () => {
    // Verify the fix does not break the happy path: typing a hashtag must still
    // activate suggestions (so ArrowDown/Up can navigate the dropdown).
    mockGetAll.mockResolvedValue([{ id: '1', name: 'react', count: 3 }]);

    editor = new Editor({
      extensions: [StarterKit, Hashtag],
      content: 'some text ',
    });

    // User actively types #react — this is a doc-changing transaction
    editor.commands.insertContent('#react');

    await new Promise((resolve) => setTimeout(resolve, 50));

    // getAll MUST be called — suggestion activated because user typed
    expect(mockGetAll).toHaveBeenCalled();
  });

  it('getAll IS called again as user continues typing after initial activation (no regression)', async () => {
    // Verify that isActive=true keeps the suggestion alive across multiple keystrokes
    mockGetAll.mockResolvedValue([{ id: '1', name: 'react', count: 3 }]);

    editor = new Editor({
      extensions: [StarterKit, Hashtag],
      content: 'some text ',
    });

    editor.commands.insertContent('#re');
    await new Promise((resolve) => setTimeout(resolve, 50));
    const callsAfterFirst = mockGetAll.mock.calls.length;
    expect(callsAfterFirst).toBeGreaterThan(0);

    mockGetAll.mockClear();
    editor.commands.insertContent('act');
    await new Promise((resolve) => setTimeout(resolve, 50));

    // getAll must be called again for the updated query
    expect(mockGetAll).toHaveBeenCalled();
  });
});
