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
