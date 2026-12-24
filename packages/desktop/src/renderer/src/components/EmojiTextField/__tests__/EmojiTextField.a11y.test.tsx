/**
 * EmojiTextField Accessibility Tests (D-06)
 *
 * Verifies that the EmojiTextField contenteditable component provides a
 * visible focus indicator for keyboard navigation (WCAG 2.1 AA).
 *
 * EmojiTextField uses a custom border-based focus indicator (border color +
 * width changes when isFocused=true). The outline:none on the contenteditable
 * suppresses the browser default ring, so we must ensure the custom indicator works.
 */

import * as fs from 'fs';
import * as path from 'path';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { EmojiTextField } from '../EmojiTextField';

const sourceFile = path.resolve(__dirname, '../EmojiTextField.tsx');
const source = fs.readFileSync(sourceFile, 'utf-8');

describe('EmojiTextField - D-06 focus-visible accessibility', () => {
  it('should not use outline:none without providing a custom focus indicator', () => {
    // EmojiTextField uses border color/width changes as focus indicator.
    // The outline:none is acceptable only because a custom indicator exists.
    // Verify a custom focus indicator (borderColor / isFocused) is present in source.
    expect(source).toMatch(/isFocused/);
    expect(source).toMatch(/borderColor/);
    // The component must react to focus state for the indicator to work
    expect(source).toMatch(/onFocus/);
  });

  it('should visually change border style when focused', () => {
    render(<EmojiTextField value="" onChange={jest.fn()} />);
    const textbox = screen.getByRole('textbox');

    // Capture initial border before focus
    const initialStyle = textbox.style.border;

    // Focus the element
    fireEvent.focus(textbox);

    // After focus, the border should change (thicker or different color)
    const focusedStyle = textbox.style.border;

    // The focused state should produce a different border
    expect(focusedStyle).not.toBe(initialStyle);
  });
});

describe('EmojiTextField - keyboard reachability (WCAG 2.1.1)', () => {
  it('is tabbable when enabled and not when disabled', () => {
    const { rerender } = render(<EmojiTextField value="" onChange={jest.fn()} />);
    expect(screen.getByRole('textbox')).toHaveAttribute('tabindex', '0');
    rerender(<EmojiTextField value="" onChange={jest.fn()} disabled />);
    expect(screen.getByRole('textbox')).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('textbox')).toHaveAttribute('aria-disabled', 'true');
  });
});
