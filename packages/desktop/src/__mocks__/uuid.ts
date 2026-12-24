/**
 * Mock for uuid module
 * Provides deterministic UUID generation for testing
 */

let counter = 0;

export function v4(): string {
  counter++;
  // Generate a unique UUID-like string using the counter
  const hex = counter.toString(16).padStart(8, '0');
  return `550e8400-e29b-41d4-a716-${hex.padStart(12, '0')}`;
}

/**
 * Reset the counter (call in beforeEach if needed)
 */
export function __resetMock(): void {
  counter = 0;
}
