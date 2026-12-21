/**
 * @jest-environment jsdom
 *
 * Regression test (found while implementing gh#130 Phase 7): StarterKit's `history`
 * option does not exist in Tiptap v3 - the key that disables its bundled
 * prosemirror-history extension is `undoRedo`. Passing `history: false` is silently
 * ignored, so the "undoRedo" extension stays registered alongside Collaboration's own
 * yUndoManager-based undo/redo. Both extensions register `undo`/`redo` commands, and
 * Tiptap's command-merge order means the lower-priority extension's command wins -
 * "undoRedo" (default priority) overrides "collaboration" (priority 1000) - so every
 * undo/redo on the real iOS editor was silently going through prosemirror-history
 * instead of the Yjs-aware undo manager.
 */
import { NoteCoveEditor, getExtensionNamesForTests } from '../editor.js';

describe('NoteCoveEditor history configuration', () => {
  beforeEach(() => {
    const container = document.createElement('div');
    container.id = 'editor';
    document.body.appendChild(container);
    NoteCoveEditor.init('editor');
    NoteCoveEditor.newDocument('test-note', 'note');
  });

  afterEach(() => {
    NoteCoveEditor.destroy();
    const container = document.getElementById('editor');
    if (container) container.remove();
  });

  it('does not register prosemirror-history\'s "undoRedo" extension alongside Collaboration', () => {
    expect(getExtensionNamesForTests()).not.toContain('undoRedo');
  });
});
