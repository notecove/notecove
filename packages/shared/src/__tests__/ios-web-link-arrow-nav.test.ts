/**
 * @jest-environment jsdom
 *
 * iOS WebLink — Arrow key navigation tests
 *
 * When a link is displayed as a chip (hidden text + chip widget), arrow keys
 * should jump the cursor over the chip rather than stepping through the hidden
 * characters one by one.
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { iOSWebLink, chipPluginKey } from '../ios-editor/extensions/web-link.js';

describe('iOS WebLink chip arrow key navigation', () => {
  let editor: Editor;

  // Content: "before <chip> after" where "link" is a chip
  // "before " = 7 chars → positions 1–7
  // "link"    = 4 chars → positions 8–11
  // " after"  = 6 chars → positions 12–17
  const BEFORE_CHIP = 8;
  const AFTER_CHIP = 12;
  const INSIDE_CHIP = 10;

  beforeEach(() => {
    editor = new Editor({
      extensions: [StarterKit.configure({ undoRedo: false, link: false }), iOSWebLink],
      content:
        '<p>before <a href="https://example.com" data-display-mode="chip">link</a> after</p>',
    });
  });

  afterEach(() => {
    editor.destroy();
  });

  function pressArrow(key: 'ArrowLeft' | 'ArrowRight') {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    editor.view.someProp('handleKeyDown', (f) => f(editor.view, event));
  }

  it('chip plugin should have decorations for chip link', () => {
    const decoSet = chipPluginKey.getState(editor.state);
    expect(decoSet).not.toBeNull();
    expect(decoSet).not.toBeUndefined();

    const allDecos = decoSet!.find(0, 50);
    const hiddenDecos = decoSet!.find(0, 50, (spec) => spec['class'] === 'web-link-hidden');
    expect({
      totalDecoCount: allDecos.length,
      hiddenDecoCount: hiddenDecos.length,
      hiddenFrom: hiddenDecos[0]?.from,
      hiddenTo: hiddenDecos[0]?.to,
    }).toEqual({
      totalDecoCount: 2, // inline hidden + widget
      hiddenDecoCount: 1,
      hiddenFrom: BEFORE_CHIP,
      hiddenTo: AFTER_CHIP,
    });
  });

  it('ArrowRight from before chip jumps cursor to after chip', () => {
    editor.commands.setTextSelection(BEFORE_CHIP);
    pressArrow('ArrowRight');
    expect(editor.state.selection.from).toBe(AFTER_CHIP);
  });

  it('ArrowLeft from after chip jumps cursor to before chip', () => {
    editor.commands.setTextSelection(AFTER_CHIP);
    pressArrow('ArrowLeft');
    expect(editor.state.selection.from).toBe(BEFORE_CHIP);
  });

  it('ArrowLeft from inside chip jumps cursor to before chip', () => {
    editor.commands.setTextSelection(INSIDE_CHIP);
    pressArrow('ArrowLeft');
    expect(editor.state.selection.from).toBe(BEFORE_CHIP);
  });

  it('ArrowRight from inside chip jumps cursor to after chip', () => {
    editor.commands.setTextSelection(INSIDE_CHIP);
    pressArrow('ArrowRight');
    expect(editor.state.selection.from).toBe(AFTER_CHIP);
  });

  it('ArrowLeft before chip does not intercept', () => {
    editor.commands.setTextSelection(BEFORE_CHIP);
    pressArrow('ArrowLeft');
    // Should NOT jump — cursor stays before chip (handler returns false)
    expect(editor.state.selection.from).toBe(BEFORE_CHIP);
  });

  it('ArrowRight after chip does not intercept', () => {
    editor.commands.setTextSelection(AFTER_CHIP);
    pressArrow('ArrowRight');
    // Should NOT jump — cursor stays after chip (handler returns false)
    expect(editor.state.selection.from).toBe(AFTER_CHIP);
  });

  // --- isPositionInChipLink endpoint fix (fails before pos < deco.to fix) ---

  it('ArrowRight at AFTER_CHIP is not intercepted by chip handler', () => {
    editor.commands.setTextSelection(AFTER_CHIP);
    const event = new KeyboardEvent('keydown', {
      key: 'ArrowRight',
      bubbles: true,
      cancelable: true,
    });
    // Without the fix, isPositionInChipLink returns true at deco.to (AFTER_CHIP),
    // so the inside-chip fallback in ArrowRight fires and returns true.
    const handled = editor.view.someProp('handleKeyDown', (f) => f(editor.view, event)) as
      | boolean
      | undefined;
    expect(handled).toBeFalsy();
  });
});
