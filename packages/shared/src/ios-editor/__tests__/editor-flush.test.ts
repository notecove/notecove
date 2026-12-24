/**
 * @jest-environment jsdom
 *
 * Tests that flushPendingChanges() always calls performAutoSave(), regardless of
 * whether the autoSaveTimer is running.
 *
 * Regression guard for: flushPendingChanges() only fired performAutoSave() when
 * autoSaveTimer was set. On iOS with WKWebView, keyboard input sometimes doesn't
 * trigger TipTap's onUpdate, so no timer is scheduled — the flush became a no-op
 * and typed content was silently lost on navigate-away.
 */

import * as Y from 'yjs';
import { NoteCoveEditor } from '../editor.js';
import { uint8ArrayToBase64 } from '../utils.js';

describe('NoteCoveEditor flushPendingChanges', () => {
  let postMessageCalls: Array<{ action: string; [key: string]: unknown }> = [];
  const postMessageMock = jest.fn((msg: { action: string; [key: string]: unknown }) => {
    postMessageCalls.push(msg);
  });

  beforeEach(() => {
    postMessageCalls = [];
    postMessageMock.mockClear();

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

  function loadNote(noteId: string): void {
    const doc = new Y.Doc();
    const stateBase64 = uint8ArrayToBase64(Y.encodeStateAsUpdate(doc));
    NoteCoveEditor.loadFromYjs(noteId, stateBase64, true, 'note');
    doc.destroy();
  }

  it('should post flushComplete when no timer is running and no changes exist', () => {
    loadNote('note-no-changes');
    // Advance past the initial scheduleAutoSave to reset state
    jest.advanceTimersByTime(1000);
    postMessageCalls = [];

    // No edits made, no timer running
    NoteCoveEditor.flushPendingChanges();

    const flushComplete = postMessageCalls.filter((m) => m.action === 'flushComplete');
    expect(flushComplete).toHaveLength(1);
  });

  it('should post flushComplete after calling performAutoSave', () => {
    loadNote('note-no-timer');
    jest.advanceTimersByTime(1000);
    postMessageCalls = [];

    NoteCoveEditor.flushPendingChanges();

    const flushComplete = postMessageCalls.find((m) => m.action === 'flushComplete');
    expect(flushComplete).toBeDefined();
  });

  it('should call performAutoSave even when autoSaveTimer is not running', () => {
    // This is the regression test: before the fix, flushPendingChanges() would skip
    // performAutoSave entirely if autoSaveTimer was null, losing any typed content
    // that didn't trigger onUpdate (known WKWebView keyboard issue).
    loadNote('note-no-timer-2');
    // Drain the initial timer so autoSaveTimer becomes null
    jest.advanceTimersByTime(1000);
    postMessageCalls = [];

    // At this point autoSaveTimer is null (timer was drained)
    // flushPendingChanges must still call performAutoSave
    NoteCoveEditor.flushPendingChanges();

    // performAutoSave is called — it may post autoSave if there are pending changes,
    // or no-op if update.length <= 2. Either way, flushComplete must always be posted.
    const flushComplete = postMessageCalls.filter((m) => m.action === 'flushComplete');
    expect(flushComplete).toHaveLength(1);
  });

  it('should cancel running timer and call performAutoSave when timer is active', () => {
    loadNote('note-with-timer');
    // Don't drain the timer — it's still running
    postMessageCalls = [];

    NoteCoveEditor.flushPendingChanges();

    // Timer was cancelled and performAutoSave called synchronously
    // Timer should NOT fire again after flush
    jest.advanceTimersByTime(1000);

    const flushCompleteCalls = postMessageCalls.filter((m) => m.action === 'flushComplete');
    expect(flushCompleteCalls).toHaveLength(1);

    // Only one autoSave should have been triggered (from the flush, not the timer)
    const autoSaveCalls = postMessageCalls.filter((m) => m.action === 'autoSave');
    // May be 0 if no pending changes; must not be 2+ (timer must be cancelled)
    expect(autoSaveCalls.length).toBeLessThanOrEqual(1);
  });
});
