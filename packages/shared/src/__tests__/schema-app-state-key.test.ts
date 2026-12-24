/**
 * Tests for AppStateKey enum completeness — specifically for spell check keys.
 */

import { AppStateKey } from '../database/schema';

describe('AppStateKey — spell check', () => {
  it('should have IgnoredWords key with value ignoredWords', () => {
    expect(AppStateKey.IgnoredWords).toBe('ignoredWords');
  });
});
