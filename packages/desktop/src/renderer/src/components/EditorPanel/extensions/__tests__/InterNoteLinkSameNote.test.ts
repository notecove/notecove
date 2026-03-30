/**
 * Tests for same-note heading link click behavior
 *
 * Bug: clicking a [[#h_someId|text]] same-note heading link scrolled to the
 * link widget span itself (because querySelector('[data-heading-id]') found
 * the span before the heading element). Repeated clicks didn't scroll at all
 * because the click routed through React's pendingHeadingId state, which
 * wouldn't re-fire if the value hadn't changed.
 *
 * Fix: same-note link clicks are handled directly in the InterNoteLink click
 * handler using scrollToHeadingById(view.dom, headingId), bypassing state.
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { InterNoteLink, clearNoteTitleCache } from '../InterNoteLink';
import { CollapsibleHeading } from '../CollapsibleHeading';
import { waitForCondition } from '../../../../__tests__/test-utils';

// Heading ID matching the HEADING_PATTERN: h_[A-Za-z0-9_-]{8}
const SAME_NOTE_HEADING_ID = 'h_test1234';
const CURRENT_NOTE_ID = 'testnote01noteabc1234567890';

const mockElectronAPI = {
  link: {
    searchNotesForAutocomplete: jest.fn().mockResolvedValue([]),
    getHeadingsForNote: jest
      .fn()
      .mockResolvedValue([{ id: SAME_NOTE_HEADING_ID, text: 'Section', level: 2 }]),
  },
  note: {
    getMetadata: jest.fn().mockResolvedValue({
      noteId: CURRENT_NOTE_ID,
      sdId: 'test-sd',
      title: 'Current Note',
      folderId: '',
      createdAt: Date.now(),
      modifiedAt: Date.now(),
      deleted: false,
    }),
    findByIdPrefix: jest.fn().mockResolvedValue([]),
  },
};

if (!global.window) {
  // @ts-expect-error - mocking global
  global.window = {};
}
// @ts-expect-error - mocking electronAPI
global.window.electronAPI = mockElectronAPI;

describe('InterNoteLink same-note heading link click', () => {
  let editor: Editor;
  let onLinkClick: jest.Mock;
  let scrollSpy: jest.Mock;
  let originalScrollIntoView: typeof Element.prototype.scrollIntoView;

  beforeEach(() => {
    clearNoteTitleCache();
    jest.clearAllMocks();
    onLinkClick = jest.fn();
    scrollSpy = jest.fn();
    originalScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollSpy;
  });

  afterEach(() => {
    Element.prototype.scrollIntoView = originalScrollIntoView;
    if (editor) {
      editor.destroy();
    }
  });

  function createEditor() {
    return new Editor({
      extensions: [
        StarterKit.configure({ heading: false }),
        CollapsibleHeading,
        InterNoteLink.configure({
          suggestion: { items: async () => [] },
          onLinkClick,
          getCurrentNoteId: () => CURRENT_NOTE_ID,
        }),
      ],
      // Same-note link followed by the actual heading it targets
      content: `<p>[[#${SAME_NOTE_HEADING_ID}|Go to Section]]</p><h2 data-heading-id="${SAME_NOTE_HEADING_ID}">Section</h2>`,
    });
  }

  it('scrolls to the heading directly when clicking a same-note link (not via onLinkClick)', async () => {
    editor = createEditor();

    // Wait for the link widget to be decorated
    await waitForCondition(
      () => editor.view.dom.querySelectorAll('[data-same-note="true"]').length > 0
    );

    const linkWidget = editor.view.dom.querySelector<HTMLElement>('[data-same-note="true"]');
    expect(linkWidget).not.toBeNull();

    // Click the same-note link widget
    linkWidget!.click();

    // scrollIntoView should be called immediately (direct scroll, no timer)
    expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });

    // onLinkClick should NOT be called — same-note links are handled directly
    // Advance past the 300ms click timeout to confirm it's never scheduled
    await new Promise((r) => setTimeout(r, 350));
    expect(onLinkClick).not.toHaveBeenCalled();
  });

  it('scrolls again on a second click (no React state dependency)', async () => {
    editor = createEditor();

    await waitForCondition(
      () => editor.view.dom.querySelectorAll('[data-same-note="true"]').length > 0
    );

    const linkWidget = editor.view.dom.querySelector<HTMLElement>('[data-same-note="true"]');
    expect(linkWidget).not.toBeNull();

    // First click
    linkWidget!.click();
    expect(scrollSpy).toHaveBeenCalledTimes(1);

    scrollSpy.mockClear();

    // Second click on the same link — must scroll again
    linkWidget!.click();
    expect(scrollSpy).toHaveBeenCalledTimes(1);
  });
});
