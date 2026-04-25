/**
 * @jest-environment jsdom
 *
 * Tests for LaTeX math rendering in the iOS editor.
 * Verifies that inlineMath and blockMath nodes loaded from Yjs state
 * are rendered as KaTeX output in the editor DOM.
 */

import * as Y from 'yjs';
import { NoteCoveEditor } from '../editor.js';
import { prosemirrorJsonToYXmlFragment } from '../../markdown/prosemirror-to-yjs.js';
import { uint8ArrayToBase64 } from '../utils.js';

function buildYjsStateWithMath(mathNode: object): string {
  const doc = new Y.Doc();
  const fragment = doc.getXmlFragment('content');
  prosemirrorJsonToYXmlFragment(
    {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [mathNode],
        },
      ],
    },
    fragment
  );
  const state = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  return uint8ArrayToBase64(state);
}

describe('iOS editor math rendering', () => {
  beforeEach(() => {
    // Mock webkit message handler
    Object.defineProperty(window, 'webkit', {
      value: {
        messageHandlers: {
          noteCove: { postMessage: jest.fn() },
        },
      },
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

  it('renders inline math node as KaTeX output', () => {
    const stateBase64 = buildYjsStateWithMath({
      type: 'inlineMath',
      attrs: { latex: '1+1' },
    });

    NoteCoveEditor.loadFromYjs('test-note', stateBase64, false, 'note');

    // The inlineMath node view renders KaTeX — .katex should appear in the editor DOM
    const katexEl = document.querySelector('.ProseMirror .katex');
    expect(katexEl).not.toBeNull();
  });

  it('renders block math node as KaTeX display output', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(
      {
        type: 'doc',
        content: [
          {
            type: 'blockMath',
            attrs: { latex: 'x^2' },
          },
        ],
      },
      fragment
    );
    const stateBase64 = uint8ArrayToBase64(Y.encodeStateAsUpdate(doc));
    doc.destroy();

    NoteCoveEditor.loadFromYjs('test-note', stateBase64, false, 'note');

    const katexEl = document.querySelector('.ProseMirror .katex');
    expect(katexEl).not.toBeNull();
  });

  it('inline math node has the correct latex attribute preserved', () => {
    const latex = '\\frac{a}{b}';
    const stateBase64 = buildYjsStateWithMath({
      type: 'inlineMath',
      attrs: { latex },
    });

    NoteCoveEditor.loadFromYjs('test-note', stateBase64, false, 'note');

    const json = NoteCoveEditor.getJSON() as {
      content?: Array<{
        type: string;
        content?: Array<{ type: string; attrs?: Record<string, unknown> }>;
      }>;
    };

    const para = json.content?.find((n) => n.type === 'paragraph');
    const mathNode = para?.content?.find((n) => n.type === 'inlineMath');
    expect(mathNode).toBeDefined();
    expect(mathNode!.attrs?.latex).toBe(latex);
  });
});
