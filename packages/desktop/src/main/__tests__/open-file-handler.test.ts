/**
 * Open File Handler Tests
 *
 * Tests for the open-file path queuing logic that handles macOS Finder "Open With".
 */

import { createOpenFileHandler } from '../open-file-handler';

describe('createOpenFileHandler', () => {
  it('returns null when no file has been queued', () => {
    const handler = createOpenFileHandler();
    expect(handler.getQueuedPath()).toBeNull();
  });

  it('queues a file path when queuePath is called', () => {
    const handler = createOpenFileHandler();
    handler.queuePath('/Users/drew/notes/todo.md');
    expect(handler.getQueuedPath()).toBe('/Users/drew/notes/todo.md');
  });

  it('replaces existing queued path with newer one', () => {
    const handler = createOpenFileHandler();
    handler.queuePath('/Users/drew/notes/first.md');
    handler.queuePath('/Users/drew/notes/second.md');
    expect(handler.getQueuedPath()).toBe('/Users/drew/notes/second.md');
  });

  it('clears the queued path after consume', () => {
    const handler = createOpenFileHandler();
    handler.queuePath('/Users/drew/notes/todo.md');
    handler.consumePath();
    expect(handler.getQueuedPath()).toBeNull();
  });

  it('consumePath returns the queued path', () => {
    const handler = createOpenFileHandler();
    handler.queuePath('/Users/drew/notes/todo.md');
    const consumed = handler.consumePath();
    expect(consumed).toBe('/Users/drew/notes/todo.md');
  });

  it('consumePath returns null when nothing is queued', () => {
    const handler = createOpenFileHandler();
    const consumed = handler.consumePath();
    expect(consumed).toBeNull();
  });

  it('accepts a filePath from cli args on construction', () => {
    const handler = createOpenFileHandler({ initialFilePath: '/Users/drew/notes/from-argv.md' });
    expect(handler.getQueuedPath()).toBe('/Users/drew/notes/from-argv.md');
  });

  it('ignores null initialFilePath', () => {
    const handler = createOpenFileHandler({ initialFilePath: null });
    expect(handler.getQueuedPath()).toBeNull();
  });

  it('open-file event queue overwrites argv-supplied path', () => {
    const handler = createOpenFileHandler({ initialFilePath: '/Users/drew/notes/from-argv.md' });
    handler.queuePath('/Users/drew/notes/from-finder.md');
    expect(handler.getQueuedPath()).toBe('/Users/drew/notes/from-finder.md');
  });
});
