/**
 * Tests for LoopRecorder
 */

// Mock electron before importing anything that uses it
jest.mock('electron', () => ({
  app: {
    getVersion: () => '0.0.0-test',
  },
}));

// LoopRecorder is exported as a singleton; we need to reach the private class.
// Re-import to get a fresh instance per test.

describe('LoopRecorder eviction', () => {
  let spliceSpy: jest.SpyInstance;
  let shiftSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(0);
  });

  afterEach(() => {
    jest.useRealTimers();
    spliceSpy?.mockRestore();
    shiftSpy?.mockRestore();
  });

  it('evicts expired entries with a single splice call, not repeated shift calls', () => {
    // We need a fresh LoopRecorder instance — re-require after jest.resetModules
    jest.resetModules();
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { loopRecorder } = require('../loop-recorder') as {
      loopRecorder: {
        record: (source: string, level: string, message: string) => void;
        size: number;
      };
    };

    // Record 5 entries at t=0
    for (let i = 0; i < 5; i++) {
      loopRecorder.record('main', 'log', `entry ${i}`);
    }
    expect(loopRecorder.size).toBe(5);

    // Advance time past MAX_AGE_MS (5 minutes = 300000ms) — all 5 entries should expire
    jest.setSystemTime(300_001);

    // Spy on Array.prototype.splice and shift to count calls
    const buffer = (loopRecorder as unknown as { buffer: unknown[] }).buffer;
    spliceSpy = jest.spyOn(buffer, 'splice');
    shiftSpy = jest.spyOn(buffer, 'shift');

    // Trigger eviction by recording a new entry
    loopRecorder.record('main', 'log', 'new entry');

    // Should use splice exactly once to remove all 5 expired entries (not 5 individual shifts)
    expect(spliceSpy).toHaveBeenCalledTimes(1);
    expect(spliceSpy).toHaveBeenCalledWith(0, 5);
    expect(shiftSpy).not.toHaveBeenCalled();

    // Only the new entry should remain
    expect(loopRecorder.size).toBe(1);
  });
});
