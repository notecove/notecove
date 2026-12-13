/**
 * @jest-environment jsdom
 *
 * Tests for the [[N:id|title]] / [[N:id#heading|title]] note-link alias in the
 * iOS editor extension. GH #114: the alias widget ignored any heading suffix
 * entirely, unlike the bare [[id#heading|title]] widget which fetches and
 * displays the heading text (or marks it broken). This covers the alias
 * reaching full parity with the bare-link widget's heading handling.
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import {
  iOSInterNoteLink,
  clearNoteTitleCache,
  setCurrentNoteId,
  setHeadingText,
  setNoteTitle,
} from '../inter-note-link.js';

const NOTE_ID = 'abcdefghijklmnopqrstuvwxyz';
const HEADING_ID = 'h_abcd1234';
const MISSING_HEADING_ID = 'h_zzzzzzzz';

function forceDecorationRefresh(editor: Editor): void {
  editor.view.dispatch(editor.state.tr.setMeta('forceDecoration', true));
}

function getWidget(editor: Editor, className: string): HTMLElement | null {
  return editor.view.dom.querySelector(`.${className}`);
}

describe('iOS inter-note-link alias heading parity (GH #114)', () => {
  let editor: Editor;

  beforeEach(() => {
    clearNoteTitleCache();
    setCurrentNoteId(null);
  });

  afterEach(() => {
    editor.destroy();
  });

  it('fetches and displays heading text for [[N:id#heading|title]]', () => {
    editor = new Editor({
      extensions: [StarterKit, iOSInterNoteLink],
      content: `<p>text [[N:${NOTE_ID}#${HEADING_ID}|Test Note]]</p>`,
    });

    expect(getWidget(editor, 'inter-note-link')?.textContent).toBe('[[Test Note]]');

    setNoteTitle(NOTE_ID, 'Test Note');
    setHeadingText(NOTE_ID, HEADING_ID, 'Section One');
    forceDecorationRefresh(editor);

    const widget = getWidget(editor, 'inter-note-link');
    expect(widget?.textContent).toBe('[[Test Note#Section One]]');
    expect(widget?.getAttribute('data-heading-id')).toBe(HEADING_ID);
    expect(widget?.getAttribute('data-note-id')).toBe(NOTE_ID);
  });

  it('marks the heading broken for [[N:id#heading|title]] when the heading is missing', () => {
    editor = new Editor({
      extensions: [StarterKit, iOSInterNoteLink],
      content: `<p>text [[N:${NOTE_ID}#${MISSING_HEADING_ID}|Test Note]]</p>`,
    });

    setNoteTitle(NOTE_ID, 'Test Note');
    setHeadingText(NOTE_ID, MISSING_HEADING_ID, null);
    forceDecorationRefresh(editor);

    const widget = getWidget(editor, 'inter-note-link-heading-broken');
    expect(widget?.textContent).toBe('[[Test Note#[heading not found]]]');
  });
});

describe('iOS inter-note-link aria-label parity with desktop', () => {
  let editor: Editor;

  beforeEach(() => {
    clearNoteTitleCache();
    setCurrentNoteId(null);
  });

  afterEach(() => {
    editor.destroy();
  });

  it('sets aria-label on the [[N:id|title]] alias widget', () => {
    editor = new Editor({
      extensions: [StarterKit, iOSInterNoteLink],
      content: `<p>text [[N:${NOTE_ID}|Test Note]]</p>`,
    });

    setNoteTitle(NOTE_ID, 'Test Note');
    forceDecorationRefresh(editor);

    expect(getWidget(editor, 'inter-note-link')?.getAttribute('aria-label')).toBe(
      'Link to Test Note'
    );
  });

  it('sets a heading-not-found aria-label on the [[N:id#heading|title]] alias widget', () => {
    editor = new Editor({
      extensions: [StarterKit, iOSInterNoteLink],
      content: `<p>text [[N:${NOTE_ID}#${MISSING_HEADING_ID}|Test Note]]</p>`,
    });

    setNoteTitle(NOTE_ID, 'Test Note');
    setHeadingText(NOTE_ID, MISSING_HEADING_ID, null);
    forceDecorationRefresh(editor);

    expect(getWidget(editor, 'inter-note-link-heading-broken')?.getAttribute('aria-label')).toBe(
      'Link to Test Note (heading not found)'
    );
  });

  it('sets a broken-link aria-label on the [[N:id|title]] alias widget for a broken note', () => {
    editor = new Editor({
      extensions: [StarterKit, iOSInterNoteLink],
      content: `<p>text [[N:${NOTE_ID}|Test Note]]</p>`,
    });

    setNoteTitle(NOTE_ID, '[Note not found]', true);
    forceDecorationRefresh(editor);

    expect(getWidget(editor, 'inter-note-link-broken')?.getAttribute('aria-label')).toBe(
      'Broken link to [Note not found]'
    );
  });

  it('sets aria-label on the bare [[id|title]] widget', () => {
    editor = new Editor({
      extensions: [StarterKit, iOSInterNoteLink],
      content: `<p>text [[${NOTE_ID}|Test Note]]</p>`,
    });

    setNoteTitle(NOTE_ID, 'Test Note');
    forceDecorationRefresh(editor);

    expect(getWidget(editor, 'inter-note-link')?.getAttribute('aria-label')).toBe(
      'Link to Test Note'
    );
  });
});
