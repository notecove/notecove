/**
 * Jest mock for chokidar
 *
 * Chokidar depends on readdirp which uses util.promisify in a way
 * that breaks Jest's test environment. This mock replaces it with
 * a no-op watcher for unit tests.
 */

const mockWatcher = {
  // Real chokidar emits 'ready' once its initial scan completes. NodeFileWatcher.watch()
  // awaits that event before resolving, so callers that await setupSDWatchers() in tests
  // would hang forever without this — fire it (async, so `.on()` chaining still happens
  // in the caller's intended order) for any listener registered on 'ready'.
  on: jest.fn().mockImplementation((event: string, callback: () => void) => {
    if (event === 'ready') {
      queueMicrotask(callback);
    }
    return mockWatcher;
  }),
  close: jest.fn().mockResolvedValue(undefined),
};

const watch = jest.fn().mockReturnValue(mockWatcher);

const chokidar = { watch };

// Real chokidar exposes `watch` both as a named export and on the default export.
// `await import('chokidar')` (dynamic import, used by sync-simulator.ts) resolves to
// the whole module namespace object, so `watch` must be exported here too - a default
// export alone leaves `(await import('chokidar')).watch` undefined under this mock.
export { watch };
export default chokidar;
export type { FSWatcher } from 'chokidar';
