/**
 * CitekeyDecoration Extension Tests
 *
 * Tests for the display formatting helpers exposed by the citekey decoration extension.
 * The ProseMirror plugin itself requires a real DOM environment to test end-to-end;
 * these tests cover the pure helper logic that can be verified in isolation.
 */

import { formatCitekeyDisplay, type CitekeyDisplayData } from '../CitekeyDecoration';

describe('formatCitekeyDisplay', () => {
  it('shows family name and year for single author', () => {
    const data: CitekeyDisplayData = {
      title: 'Some Paper',
      authors: ['John Smith'],
      year: 2024,
    };
    expect(formatCitekeyDisplay(data)).toBe('Smith (2024)');
  });

  it('adds "et al." for multiple authors', () => {
    const data: CitekeyDisplayData = {
      title: 'Multi-author Paper',
      authors: ['John Smith', 'Jane Doe', 'Bob Jones'],
      year: 2019,
    };
    expect(formatCitekeyDisplay(data)).toBe('Smith et al. (2019)');
  });

  it('omits year when null', () => {
    const data: CitekeyDisplayData = {
      title: 'No Year Paper',
      authors: ['Alice Brown'],
      year: null,
    };
    expect(formatCitekeyDisplay(data)).toBe('Brown');
  });

  it('falls back to title when no authors', () => {
    const data: CitekeyDisplayData = {
      title: 'My Title',
      authors: [],
      year: 2020,
    };
    expect(formatCitekeyDisplay(data)).toBe('My Title');
  });

  it('falls back to "Reference" when no authors and no title', () => {
    const data: CitekeyDisplayData = {
      title: '',
      authors: [],
      year: 2020,
    };
    expect(formatCitekeyDisplay(data)).toBe('Reference');
  });

  it('uses last word of multi-word given+family name as family name', () => {
    const data: CitekeyDisplayData = {
      title: 'Test',
      authors: ['Jean-Paul van der Berg'],
      year: 2021,
    };
    expect(formatCitekeyDisplay(data)).toBe('Berg (2021)');
  });

  it('handles two authors with "et al."', () => {
    const data: CitekeyDisplayData = {
      title: 'Two Authors',
      authors: ['Alice A', 'Bob B'],
      year: 2022,
    };
    expect(formatCitekeyDisplay(data)).toBe('A et al. (2022)');
  });
});
