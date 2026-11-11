/**
 * CLI Test Utilities
 *
 * Typed mock factories for CLI tests. Replaces inline `as unknown as` casts
 * for APIClient methods and readline.Interface.
 */

import type { APIClient } from '../client/api-client';
import type readline from 'readline';

// =============================================================================
// Mock APIClient Factory
// =============================================================================

/**
 * Mock APIClient type — all methods are jest.Mock.
 * Use `Partial` to only include the methods your test needs.
 */
export type MockAPIClient = {
  [K in keyof APIClient]: jest.Mock;
};

/**
 * Create a partial mock APIClient with only the methods you need.
 * Each method defaults to `jest.fn()`.
 *
 * Usage:
 *   const mockClient = createMockAPIClient({
 *     createNote: jest.fn().mockResolvedValue({ id: 'note-1' }),
 *     deleteNote: jest.fn().mockResolvedValue({ success: true }),
 *   });
 */
export function createMockAPIClient(
  overrides: Partial<MockAPIClient> = {}
): Partial<MockAPIClient> {
  return {
    ...overrides,
  };
}

// =============================================================================
// Mock readline.Interface Factory
// =============================================================================

/**
 * Create a mock readline.Interface for CLI prompt testing.
 * Replaces:
 *   { question: jest.fn() as unknown as readline.Interface['question'], close: jest.fn() }
 *     as unknown as jest.Mocked<readline.Interface>
 */
export function createMockReadlineInterface(
  overrides: Partial<{ question: jest.Mock; close: jest.Mock }> = {}
): jest.Mocked<readline.Interface> {
  return {
    question: jest.fn(),
    close: jest.fn(),
    ...overrides,
  } as unknown as jest.Mocked<readline.Interface>;
}

// =============================================================================
// flushUntilWithRealDelay
// =============================================================================

// Captured at module load — before any test body's `jest.useFakeTimers()` call can run —
// so this stays a genuine real-wall-clock timer even once fake timers are active.
const realSetTimeout = globalThis.setTimeout.bind(globalThis);

function realDelay(ms: number): Promise<void> {
  return new Promise((resolve) => realSetTimeout(resolve, ms));
}

/**
 * Polls `condition` against jest fake timers, interleaved with a tiny REAL (non-fake)
 * delay each iteration. `jest.advanceTimersByTimeAsync(0)` flushes microtasks but gives
 * no real-wall-clock guarantee that real I/O (fs, libuv threadpool) kicked off in
 * reaction to a fake-timer tick has actually completed — a fixed iteration count with no
 * real waiting flakes intermittently under full-suite parallel-test CPU/disk contention,
 * while clean in isolation. A genuine small delay each iteration gives the OS a real
 * chance to finish that I/O before the next check.
 *
 * Call this only after `jest.useFakeTimers()` is active.
 */
export async function flushUntilWithRealDelay(
  condition: () => boolean,
  maxIterations = 200
): Promise<void> {
  for (let i = 0; i < maxIterations; i++) {
    await jest.advanceTimersByTimeAsync(0);
    if (condition()) return;
    await realDelay(5);
  }
}
