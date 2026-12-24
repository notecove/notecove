/**
 * getTaskUnfurlBodyExtensions Tests (GH #57, Step 6)
 *
 * Verifies the trimmed extension set used by the read-only embedded task-body editor:
 * editing-only extensions are excluded, the node/mark types needed to render rich content
 * are present, and nested task links are configured to never unfurl.
 */

import { Editor } from '@tiptap/core';
import * as Y from 'yjs';
import { getTaskUnfurlBodyExtensions } from '../getTaskUnfurlBodyExtensions';

function extensionNames(editor: Editor): string[] {
  return editor.extensionManager.extensions.map((e) => e.name);
}

describe('getTaskUnfurlBodyExtensions', () => {
  it('excludes editing-only extensions', () => {
    const yDoc = new Y.Doc();
    const editor = new Editor({ extensions: getTaskUnfurlBodyExtensions(yDoc, 'task-1') });
    const names = extensionNames(editor);

    for (const excluded of [
      'history',
      'emojiAutoreplace',
      'searchAndReplace',
      'moveBlock',
      'cutLine',
      'tabIndent',
      'collapsedHeadingClipboard',
      'citekeyDecoration',
    ]) {
      expect(names).not.toContain(excluded);
    }

    editor.destroy();
  });

  it('includes the node/mark extensions needed to render rich content and task-link chips', () => {
    const yDoc = new Y.Doc();
    const editor = new Editor({ extensions: getTaskUnfurlBodyExtensions(yDoc, 'task-1') });
    const names = extensionNames(editor);

    for (const included of [
      'taskLink',
      'collaboration',
      'taskItem',
      'heading',
      'listItem',
      'codeBlock',
      'table',
      'notecoveImage',
      'Mathematics',
    ]) {
      expect(names).toContain(included);
    }

    editor.destroy();
  });

  it('configures TaskLinkExtension with allowUnfurl: false so nested links never unfurl', () => {
    const yDoc = new Y.Doc();
    const editor = new Editor({ extensions: getTaskUnfurlBodyExtensions(yDoc, 'task-1') });
    const taskLinkExt = editor.extensionManager.extensions.find((e) => e.name === 'taskLink');

    expect(taskLinkExt?.options['allowUnfurl']).toBe(false);

    editor.destroy();
  });

  it('scopes attachment extensions to the given task id', () => {
    const yDoc = new Y.Doc();
    const editor = new Editor({ extensions: getTaskUnfurlBodyExtensions(yDoc, 'task-42') });
    const imageExt = editor.extensionManager.extensions.find((e) => e.name === 'notecoveImage');

    expect((imageExt?.options['getNoteId'] as (() => string | null) | undefined)?.()).toBe(
      'task-42'
    );

    editor.destroy();
  });
});
