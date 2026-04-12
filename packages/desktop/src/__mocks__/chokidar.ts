/**
 * Jest mock for chokidar
 *
 * Chokidar depends on readdirp which uses util.promisify in a way
 * that breaks Jest's test environment. This mock replaces it with
 * a no-op watcher for unit tests.
 */

const mockWatcher = {
  on: jest.fn().mockReturnThis(),
  close: jest.fn().mockResolvedValue(undefined),
};

const chokidar = {
  watch: jest.fn().mockReturnValue(mockWatcher),
};

export default chokidar;
export type { FSWatcher } from 'chokidar';
