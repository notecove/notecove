/**
 * @jest-environment jsdom
 *
 * Tests for the NotecoveFile node in the iOS editor.
 * Verifies that notecoveFile nodes loaded from Yjs state are preserved
 * (not stripped) and render correctly in the editor DOM.
 */

import * as Y from 'yjs';
import { NoteCoveEditor } from '../editor.js';
import { prosemirrorJsonToYXmlFragment } from '../../markdown/prosemirror-to-yjs.js';
import { uint8ArrayToBase64 } from '../utils.js';

function buildYjsStateWithFileNode(attrs: Record<string, unknown>): string {
  const doc = new Y.Doc();
  const fragment = doc.getXmlFragment('content');
  prosemirrorJsonToYXmlFragment(
    {
      type: 'doc',
      content: [
        {
          type: 'notecoveFile',
          attrs,
        },
      ],
    },
    fragment
  );
  const state = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  return uint8ArrayToBase64(state);
}

const FILE_ATTRS = {
  attachmentId: 'abc123def456ghi789jkl012mn',
  sdId: 'test-sd-id',
  filename: 'document.md',
  mimeType: 'text/markdown',
  size: 1024,
};

describe('iOS editor notecoveFile node', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'webkit', {
      value: {
        messageHandlers: {
          noteCove: { postMessage: jest.fn() },
        },
      },
      writable: true,
      configurable: true,
    });
    Object.defineProperty(window, '__notecoveItemType', {
      value: 'note',
      writable: true,
      configurable: true,
    });
    Object.defineProperty(window, '__notecoveItemId', {
      value: 'note-id-test',
      writable: true,
      configurable: true,
    });

    const container = document.createElement('div');
    container.id = 'editor';
    document.body.appendChild(container);
    NoteCoveEditor.init('editor');
  });

  afterEach(() => {
    NoteCoveEditor.destroy();
    const container = document.getElementById('editor');
    if (container) container.remove();
  });

  it('notecoveFile node is not stripped when loaded from Yjs state', () => {
    const stateBase64 = buildYjsStateWithFileNode(FILE_ATTRS);
    NoteCoveEditor.loadFromYjs('test-note', stateBase64, false, 'note');

    const fileEl = document.querySelector('.ProseMirror .notecove-file');
    expect(fileEl).not.toBeNull();
  });

  it('notecoveFile node preserves all attributes in editor JSON', () => {
    const stateBase64 = buildYjsStateWithFileNode(FILE_ATTRS);
    NoteCoveEditor.loadFromYjs('test-note', stateBase64, false, 'note');

    const json = NoteCoveEditor.getJSON() as {
      content?: Array<{ type: string; attrs?: Record<string, unknown> }>;
    };

    const fileNode = json.content?.find((n) => n.type === 'notecoveFile');
    expect(fileNode).toBeDefined();
    expect(fileNode!.attrs?.attachmentId).toBe(FILE_ATTRS.attachmentId);
    expect(fileNode!.attrs?.sdId).toBe(FILE_ATTRS.sdId);
    expect(fileNode!.attrs?.filename).toBe(FILE_ATTRS.filename);
    expect(fileNode!.attrs?.mimeType).toBe(FILE_ATTRS.mimeType);
    expect(fileNode!.attrs?.size).toBe(FILE_ATTRS.size);
  });

  it('notecoveFile DOM element has correct data-* attributes', () => {
    const stateBase64 = buildYjsStateWithFileNode(FILE_ATTRS);
    NoteCoveEditor.loadFromYjs('test-note', stateBase64, false, 'note');

    const fileEl = document.querySelector('.ProseMirror .notecove-file');
    expect(fileEl).not.toBeNull();
    expect(fileEl!.getAttribute('data-attachment-id')).toBe(FILE_ATTRS.attachmentId);
    expect(fileEl!.getAttribute('data-sd-id')).toBe(FILE_ATTRS.sdId);
    expect(fileEl!.getAttribute('data-filename')).toBe(FILE_ATTRS.filename);
    expect(fileEl!.getAttribute('data-mime-type')).toBe(FILE_ATTRS.mimeType);
    expect(fileEl!.getAttribute('data-size')).toBe(String(FILE_ATTRS.size));
  });

  it('notecoveFile DOM element displays filename', () => {
    const stateBase64 = buildYjsStateWithFileNode(FILE_ATTRS);
    NoteCoveEditor.loadFromYjs('test-note', stateBase64, false, 'note');

    const filenameEl = document.querySelector('.ProseMirror .notecove-file-filename');
    expect(filenameEl).not.toBeNull();
    expect(filenameEl!.textContent).toBe('document.md');
  });

  it('insertNotecoveFile inserts a notecoveFile node at cursor', () => {
    NoteCoveEditor.loadFromYjs('test-note', '', false, 'note');

    NoteCoveEditor.insertNotecoveFile(
      FILE_ATTRS.attachmentId,
      FILE_ATTRS.sdId,
      FILE_ATTRS.filename,
      FILE_ATTRS.mimeType,
      FILE_ATTRS.size
    );

    const fileEl = document.querySelector('.ProseMirror .notecove-file');
    expect(fileEl).not.toBeNull();

    const json = NoteCoveEditor.getJSON() as {
      content?: Array<{ type: string; attrs?: Record<string, unknown> }>;
    };
    const fileNode = json.content?.find((n) => n.type === 'notecoveFile');
    expect(fileNode).toBeDefined();
    expect(fileNode!.attrs?.filename).toBe(FILE_ATTRS.filename);
  });
});
