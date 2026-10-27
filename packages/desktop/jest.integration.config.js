/**
 * Integration test tier: spawns the real compiled headless daemon as a child process and
 * drives it with real CLI command objects over its real Unix socket. Requires `pnpm build`
 * (dist-electron/main/index.js) to exist — see the `pretest:integration` script. Deliberately
 * NOT part of the default `pnpm test` (see `testMatch` below) or mandatory CI, same as
 * `test:e2e`, since it spawns real OS processes and is comparatively slow.
 */
/** @type {import('jest').Config} */
module.exports = {
  ...require('./jest.config.js'),
  testEnvironment: 'node',
  testMatch: ['**/__integration__/**/*.test.ts'],
  // Spawning a real Electron child process and running it through the full real migration
  // chain (cold better-sqlite3 database) is slower than unit tests, though measured well
  // under 2s per test once correctly isolated from the real machine's HOME — this is just
  // headroom for a loaded CI box.
  testTimeout: 30000,
  // These tests don't touch React/the DOM; running them serially avoids socket/port contention.
  maxWorkers: 1,
};
