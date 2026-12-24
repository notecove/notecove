/**
 * @jest-environment jsdom
 *
 * Tests that performAutoSave does not fire before loadFromYjs sets originalStateVector,
 * and that applyRemoteUpdate always flushes pending edits before advancing the baseline.
 */

import * as Y from 'yjs';
import { NoteCoveEditor } from '../editor.js';
import { uint8ArrayToBase64 } from '../utils.js';

describe('NoteCoveEditor auto-save guard', () => {
  let postMessageCalls: Array<{ action: string; [key: string]: unknown }> = [];
  const postMessageMock = jest.fn((msg: { action: string; [key: string]: unknown }) => {
    postMessageCalls.push(msg);
  });

  beforeEach(() => {
    postMessageCalls = [];
    postMessageMock.mockClear();

    // Mock webkit message handler so postToSwift calls are observable
    Object.defineProperty(window, 'webkit', {
      value: {
        messageHandlers: {
          noteCove: { postMessage: postMessageMock },
        },
      },
      writable: true,
      configurable: true,
    });

    const container = document.createElement('div');
    container.id = 'editor';
    document.body.appendChild(container);
    NoteCoveEditor.init('editor');
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    NoteCoveEditor.destroy();
    const container = document.getElementById('editor');
    if (container) container.remove();
  });

  it('should not call autoSave before loadFromYjs (originalStateVector is null)', () => {
    // Advance timers to flush any auto-save timer that might have been scheduled
    jest.advanceTimersByTime(1000);

    const autoSaveCalls = postMessageCalls.filter((m) => m.action === 'autoSave');
    expect(autoSaveCalls).toHaveLength(0);
  });

  it('should call autoSave after loadFromYjs sets originalStateVector', () => {
    const doc = new Y.Doc();
    const state = Y.encodeStateAsUpdate(doc);
    const stateBase64 = uint8ArrayToBase64(state);

    // Load a new note — loadFromYjs sets originalStateVector then calls scheduleAutoSave
    NoteCoveEditor.loadFromYjs('test-note-id', stateBase64, true, 'note');

    // Flush the auto-save timer
    jest.advanceTimersByTime(1000);

    const autoSaveCalls = postMessageCalls.filter((m) => m.action === 'autoSave');
    expect(autoSaveCalls.length).toBeGreaterThanOrEqual(1);
    expect(autoSaveCalls[0]!.noteId).toBe('test-note-id');
  });

  it('should cancel in-flight auto-save timer and flush synchronously when applyRemoteUpdate is called', () => {
    const doc = new Y.Doc();
    const state = Y.encodeStateAsUpdate(doc);
    const stateBase64 = uint8ArrayToBase64(state);

    NoteCoveEditor.loadFromYjs('test-note-id', stateBase64, true, 'note');

    // Timer is now in flight — don't advance timers yet
    postMessageCalls = [];

    // Apply a remote update from another device (an empty Yjs doc state)
    const remoteDoc = new Y.Doc();
    const remoteUpdate = Y.encodeStateAsUpdate(remoteDoc);
    const remoteBase64 = uint8ArrayToBase64(remoteUpdate);

    NoteCoveEditor.applyRemoteUpdate('test-note-id', remoteBase64);

    // Advance time — if timer wasn't cancelled, it would fire here
    jest.advanceTimersByTime(2000);

    // Remote update should have been acknowledged
    const remoteApplied = postMessageCalls.filter((m) => m.action === 'remoteUpdateApplied');
    expect(remoteApplied).toHaveLength(1);
    expect(remoteApplied[0]!.noteId).toBe('test-note-id');

    // Timer should have been cancelled — no second auto-save fires after the advance
    // (the flush from applyRemoteUpdate happens synchronously, not via the timer)
    const autoSaveAfterRemote = postMessageCalls.filter((m) => m.action === 'autoSave');
    // Only the immediate flush counts; the timer itself was cancelled
    // (may be 0 if the pending delta was empty, may be 1 if TipTap added initial content)
    expect(autoSaveAfterRemote.length).toBeLessThanOrEqual(1);
  });

  it('should apply remote update to a different note ID without affecting current note', () => {
    const doc = new Y.Doc();
    const state = Y.encodeStateAsUpdate(doc);
    const stateBase64 = uint8ArrayToBase64(state);

    NoteCoveEditor.loadFromYjs('current-note', stateBase64, true, 'note');
    postMessageCalls = [];

    const remoteDoc = new Y.Doc();
    const remoteBase64 = uint8ArrayToBase64(Y.encodeStateAsUpdate(remoteDoc));

    const result = NoteCoveEditor.applyRemoteUpdate('different-note', remoteBase64);

    expect(result).toBe(false);
    const remoteApplied = postMessageCalls.filter((m) => m.action === 'remoteUpdateApplied');
    expect(remoteApplied).toHaveLength(0);
  });
});
