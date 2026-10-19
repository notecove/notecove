/**
 * Tests for link detection in the editor context menu (GH #43).
 *
 * Right-clicking a note link (.inter-note-link) or task link (.task-link)
 * records a link target in the context menu state so the menu can offer
 * Open / Open in new tab / Open in new window. Clicks elsewhere record none.
 */

import { Editor, Mark } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { renderHook, act } from '@testing-library/react';
import type React from 'react';
import { getLinkTargetFromElement, useEditorContextMenu } from '../useEditorContextMenu';

function el(html: string): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = html;
  return host.firstElementChild as HTMLElement;
}

describe('getLinkTargetFromElement', () => {
  it('reads a note link with a heading', () => {
    const link = el(
      '<span class="inter-note-link" data-note-id="n1" data-heading-id="h1">x</span>'
    );
    expect(getLinkTargetFromElement(link)).toEqual({ kind: 'note', id: 'n1', headingId: 'h1' });
  });

  it('reads a note link without a heading', () => {
    const link = el('<span class="inter-note-link" data-note-id="n1">x</span>');
    expect(getLinkTargetFromElement(link)).toEqual({ kind: 'note', id: 'n1' });
  });

  it('reads a task link', () => {
    const link = el('<span class="task-link" data-task-id="t1">x</span>');
    expect(getLinkTargetFromElement(link)).toEqual({ kind: 'task', id: 't1' });
  });

  it('finds the link from a descendant element', () => {
    const link = el('<span class="task-link" data-task-id="t1"><b>inner</b></span>');
    expect(getLinkTargetFromElement(link.firstElementChild)).toEqual({ kind: 'task', id: 't1' });
  });

  it('reads a task link occurrence position range for unfurl toggling', () => {
    const link = el(
      '<span class="task-link" data-task-id="t1" data-link-from="5" data-link-to="20">x</span>'
    );
    expect(getLinkTargetFromElement(link)).toEqual({
      kind: 'task',
      id: 't1',
      linkRange: { from: 5, to: 20 },
    });
  });

  it('omits linkRange when the task link has no position attributes', () => {
    const link = el('<span class="task-link" data-task-id="t1">x</span>');
    expect(getLinkTargetFromElement(link)).toEqual({ kind: 'task', id: 't1' });
  });

  it('ignores near-miss widgets and plain elements', () => {
    expect(
      getLinkTargetFromElement(el('<span class="note-link-near-miss" data-note-id="n1">x</span>'))
    ).toBeNull();
    expect(getLinkTargetFromElement(el('<span>plain</span>'))).toBeNull();
    expect(getLinkTargetFromElement(null)).toBeNull();
  });
});

describe('useEditorContextMenu link target', () => {
  let editor: Editor;

  // Stand-in for the note-link decoration: a mark rendered with the same class/attrs
  const FakeNoteLink = Mark.create({
    name: 'fakeNoteLink',
    parseHTML: () => [{ tag: 'span.inter-note-link' }],
    renderHTML: () => ['span', { class: 'inter-note-link', 'data-note-id': 'n9' }, 0],
  });

  beforeAll(() => {
    (window as any).electronAPI = {
      spellcheckSettings: {
        isWordMisspelled: jest.fn().mockReturnValue(false),
        getWordSuggestions: jest.fn().mockReturnValue([]),
      },
    };
  });

  beforeEach(() => {
    editor = new Editor({
      extensions: [StarterKit, FakeNoteLink],
      content: '<p>before <span class="inter-note-link">linked</span> after</p>',
    });
    // posAtCoords needs elementFromPoint, which jsdom lacks
    jest.spyOn(editor.view, 'posAtCoords').mockReturnValue(null);
  });

  afterEach(() => {
    editor.destroy();
  });

  function mouseEvent(target: Element): React.MouseEvent {
    return {
      preventDefault: jest.fn(),
      clientX: 5,
      clientY: 6,
      target,
    } as unknown as React.MouseEvent;
  }

  it('records the link under the pointer', () => {
    const { result } = renderHook(() => useEditorContextMenu(editor));
    const link = el('<span class="task-link" data-task-id="t1">x</span>');
    act(() => {
      result.current.handleContextMenu(mouseEvent(link));
    });
    expect(result.current.contextMenu?.linkTarget).toEqual({ kind: 'task', id: 't1' });
  });

  it('records no link when the click is not on one', () => {
    const { result } = renderHook(() => useEditorContextMenu(editor));
    act(() => {
      result.current.handleContextMenu(mouseEvent(editor.view.dom));
    });
    expect(result.current.contextMenu).not.toBeNull();
    expect(result.current.contextMenu?.linkTarget).toBeNull();
  });

  it('falls back to the link at the cursor for keyboard-triggered menus', () => {
    // "before " is 7 chars; the link text starts at doc pos 8
    editor.commands.setTextSelection(10);
    const { result } = renderHook(() => useEditorContextMenu(editor));
    act(() => {
      result.current.handleContextMenu({
        ...mouseEvent(editor.view.dom),
        detail: 0,
      } as unknown as React.MouseEvent);
    });
    expect(result.current.contextMenu?.linkTarget).toEqual({ kind: 'note', id: 'n9' });
  });

  it('does not use the cursor fallback for real mouse clicks away from a link', () => {
    editor.commands.setTextSelection(10);
    const { result } = renderHook(() => useEditorContextMenu(editor));
    act(() => {
      result.current.handleContextMenu({
        ...mouseEvent(editor.view.dom),
        detail: 1,
      } as unknown as React.MouseEvent);
    });
    expect(result.current.contextMenu?.linkTarget).toBeNull();
  });
});
