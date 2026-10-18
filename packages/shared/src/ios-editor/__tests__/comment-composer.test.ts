/**
 * @jest-environment jsdom
 *
 * iOS rich-text comment composer (GH #53): a standalone TipTap editor (no Yjs) that
 * Swift drives via NoteCoveCommentComposer and reads back as sanitized ProseMirror JSON.
 */

import { NoteCoveCommentComposer } from '../comment-composer.js';

type Msg = { action: string; [key: string]: unknown };

describe('NoteCoveCommentComposer', () => {
  let messages: Msg[] = [];

  beforeEach(() => {
    messages = [];
    Object.defineProperty(window, 'webkit', {
      value: { messageHandlers: { noteCove: { postMessage: (m: Msg) => messages.push(m) } } },
      writable: true,
      configurable: true,
    });
    const el = document.createElement('div');
    el.id = 'composer';
    document.body.appendChild(el);
  });

  afterEach(() => {
    NoteCoveCommentComposer.destroy();
    document.getElementById('composer')?.remove();
  });

  const doc = (...content: unknown[]): string => JSON.stringify({ type: 'doc', content });
  const para = (text: string, marks?: unknown[]) => ({
    type: 'paragraph',
    content: [marks ? { type: 'text', text, marks } : { type: 'text', text }],
  });

  it('starts empty and reports isEmpty', () => {
    NoteCoveCommentComposer.init('composer');
    expect(NoteCoveCommentComposer.isEmpty()).toBe(true);
    expect(NoteCoveCommentComposer.getContentJson()).toBe('');
  });

  it('round-trips initial content as JSON', () => {
    NoteCoveCommentComposer.init('composer', { contentJson: doc(para('hello')) });
    expect(NoteCoveCommentComposer.isEmpty()).toBe(false);
    const parsed = JSON.parse(NoteCoveCommentComposer.getContentJson()) as {
      content: Array<{ content: Array<{ text: string }> }>;
    };
    expect(parsed.content[0]?.content[0]?.text).toBe('hello');
  });

  it('applies toolbar commands to the selection', () => {
    NoteCoveCommentComposer.init('composer', { contentJson: doc(para('bold me')) });
    NoteCoveCommentComposer.run('selectAll');
    NoteCoveCommentComposer.run('bold');
    expect(NoteCoveCommentComposer.getContentJson()).toContain('"type":"bold"');
    NoteCoveCommentComposer.run('bold');
    expect(NoteCoveCommentComposer.getContentJson()).not.toContain('"type":"bold"');
  });

  it('wraps in lists and quotes', () => {
    NoteCoveCommentComposer.init('composer', { contentJson: doc(para('item')) });
    NoteCoveCommentComposer.run('bulletList');
    expect(NoteCoveCommentComposer.getContentJson()).toContain('"type":"bulletList"');
    NoteCoveCommentComposer.run('bulletList');
    NoteCoveCommentComposer.run('taskList');
    expect(NoteCoveCommentComposer.getContentJson()).toContain('"type":"taskList"');
  });

  it('strips unsafe link protocols when serializing', () => {
    const bad = doc(para('x', [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }]));
    NoteCoveCommentComposer.init('composer', { contentJson: bad });
    expect(NoteCoveCommentComposer.getContentJson()).not.toContain('javascript:');
  });

  it('sets and unsets a safe link via run("link")', () => {
    NoteCoveCommentComposer.init('composer', { contentJson: doc(para('go')) });
    NoteCoveCommentComposer.run('selectAll');
    NoteCoveCommentComposer.run('link', 'https://example.com');
    expect(NoteCoveCommentComposer.getContentJson()).toContain('https://example.com');
    NoteCoveCommentComposer.run('link', '');
    expect(NoteCoveCommentComposer.getContentJson()).not.toContain('https://example.com');
  });

  it('notifies Swift of changes with emptiness and active formats', () => {
    NoteCoveCommentComposer.init('composer', { contentJson: doc(para('hi')) });
    NoteCoveCommentComposer.run('selectAll');
    NoteCoveCommentComposer.run('italic');
    const last = [...messages].reverse().find((m) => m.action === 'commentComposerState');
    expect(last).toBeDefined();
    expect(last?.['isEmpty']).toBe(false);
    expect(last?.['active']).toContain('italic');
  });

  it('treats whitespace-only content as empty', () => {
    NoteCoveCommentComposer.init('composer', { contentJson: doc(para('   ')) });
    expect(NoteCoveCommentComposer.isEmpty()).toBe(true);
    expect(NoteCoveCommentComposer.getContentJson()).toBe('');
    const last = [...messages].reverse().find((m) => m.action === 'commentComposerState');
    expect(last?.['isEmpty']).toBe(true);
  });

  it('an image alone is not empty', () => {
    const img = { type: 'notecoveImage', attrs: { imageId: 'notes_n_a', sdId: 'sd' } };
    NoteCoveCommentComposer.init('composer', { contentJson: doc({ type: 'paragraph' }, img) });
    expect(NoteCoveCommentComposer.isEmpty()).toBe(false);
    expect(NoteCoveCommentComposer.getContentJson()).toContain('notecoveImage');
  });

  it('clear() empties the composer', () => {
    NoteCoveCommentComposer.init('composer', { contentJson: doc(para('x')) });
    NoteCoveCommentComposer.clear();
    expect(NoteCoveCommentComposer.isEmpty()).toBe(true);
  });

  it('exposes an accessible label on the editable region', () => {
    NoteCoveCommentComposer.init('composer', { ariaLabel: 'Write a comment' });
    const editable = document.querySelector('.ProseMirror');
    expect(editable?.getAttribute('aria-label')).toBe('Write a comment');
    expect(editable?.getAttribute('role')).toBe('textbox');
    expect(editable?.getAttribute('aria-placeholder')).toBe('Write a comment…');
  });

  describe('completed :shortcode: conversion', () => {
    const emojis = { smile: '😄', 'thumbs-up': '👍' };

    it('converts a just-completed known shortcode to its emoji', () => {
      NoteCoveCommentComposer.init('composer', { emojis });
      NoteCoveCommentComposer.run('focusEnd');
      NoteCoveCommentComposer.insertText('nice :smile:');
      expect(NoteCoveCommentComposer.getContentJson()).toContain('nice 😄 ');
      expect(NoteCoveCommentComposer.getContentJson()).not.toContain(':smile:');
    });

    it('leaves unknown shortcodes and times alone', () => {
      NoteCoveCommentComposer.init('composer', { emojis });
      NoteCoveCommentComposer.run('focusEnd');
      NoteCoveCommentComposer.insertText('at :nope: or 10:30:');
      expect(NoteCoveCommentComposer.getContentJson()).toContain(':nope:');
      expect(NoteCoveCommentComposer.getContentJson()).toContain('10:30:');
    });

    it('does nothing without an emoji map', () => {
      NoteCoveCommentComposer.init('composer');
      NoteCoveCommentComposer.run('focusEnd');
      NoteCoveCommentComposer.insertText('x :smile:');
      expect(NoteCoveCommentComposer.getContentJson()).toContain(':smile:');
    });
  });

  describe('autocomplete triggers', () => {
    const lastTrigger = (): unknown => {
      const states = messages.filter((m) => m.action === 'commentComposerState');
      return states[states.length - 1]?.['trigger'];
    };
    const typeAtEnd = (text: string): void => {
      NoteCoveCommentComposer.init('composer', { contentJson: doc(para(text)) });
      NoteCoveCommentComposer.run('focusEnd');
    };

    it.each([
      ['hello @ali', { kind: 'mention', query: 'ali' }],
      ['see [[proj', { kind: 'note', query: 'proj' }],
      ['see [[T:fix bug', { kind: 'task', query: 'fix bug' }],
      ['nice :smi', { kind: 'emoji', query: 'smi' }],
    ])('detects %s', (text, expected) => {
      typeAtEnd(text);
      expect(lastTrigger()).toEqual(expected);
    });

    it('reports no trigger for plain text, bare colon and email-like text', () => {
      typeAtEnd('just words');
      expect(lastTrigger()).toBeNull();
      typeAtEnd('time 10:30');
      expect(lastTrigger()).toBeNull();
    });

    it('replaceTrigger swaps the typed trigger for the chosen token', () => {
      typeAtEnd('hi @ali');
      NoteCoveCommentComposer.replaceTrigger('@alice ');
      expect(NoteCoveCommentComposer.getContentJson()).toContain('hi @alice ');
      expect(lastTrigger()).toBeNull();
    });

    it('replaceTrigger replaces an emoji query, keeping the leading space', () => {
      typeAtEnd('nice :smi');
      NoteCoveCommentComposer.replaceTrigger('😄 ');
      expect(NoteCoveCommentComposer.getContentJson()).toContain('nice 😄 ');
    });

    it('replaceTrigger is a no-op when no trigger is active', () => {
      typeAtEnd('plain');
      NoteCoveCommentComposer.replaceTrigger('x');
      expect(NoteCoveCommentComposer.getContentJson()).toContain('plain');
      expect(NoteCoveCommentComposer.getContentJson()).not.toContain('plainx');
    });
  });
});
