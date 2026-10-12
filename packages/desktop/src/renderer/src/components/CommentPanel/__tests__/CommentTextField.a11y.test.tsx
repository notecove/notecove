/**
 * CommentTextField Accessibility Tests (D-06)
 *
 * Verifies that the CommentTextField contenteditable component provides a
 * visible focus indicator for keyboard navigation (WCAG 2.1 AA).
 */

import * as fs from 'fs';
import * as path from 'path';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider, createTheme } from '@mui/material';
import { CommentTextField } from '../CommentTextField';

const theme = createTheme();

const sourceFile = path.resolve(__dirname, '../CommentTextField.tsx');
const source = fs.readFileSync(sourceFile, 'utf-8');

const renderWithTheme = (component: React.ReactElement) => {
  return render(<ThemeProvider theme={theme}>{component}</ThemeProvider>);
};

describe('CommentTextField - D-06 focus-visible accessibility', () => {
  it('should not use outline:none without providing a custom focus indicator', () => {
    // CommentTextField uses border color/width changes as its focus indicator.
    // outline:none is acceptable only because this custom indicator is present.
    expect(source).toMatch(/isFocused/);
    expect(source).toMatch(/borderColor/);
    expect(source).toMatch(/onFocus/);
  });

  it('should visually change border style when focused', () => {
    renderWithTheme(<CommentTextField value="" onChange={jest.fn()} placeholder="Add a comment" />);

    const textbox = screen.getByRole('textbox');

    // Capture initial border before focus
    const initialBorder = textbox.style.border;

    // Focus the element
    fireEvent.focus(textbox);

    // After focus, the border should change
    const focusedBorder = textbox.style.border;

    expect(focusedBorder).not.toBe(initialBorder);
  });
});

describe('CommentTextField - keyboard reachability (WCAG 2.1.1)', () => {
  it('is tabbable when enabled and not when disabled', () => {
    const { rerender } = renderWithTheme(<CommentTextField value="" onChange={jest.fn()} />);
    expect(screen.getByRole('textbox')).toHaveAttribute('tabindex', '0');
    rerender(
      <ThemeProvider theme={theme}>
        <CommentTextField value="" onChange={jest.fn()} disabled />
      </ThemeProvider>
    );
    expect(screen.getByRole('textbox')).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('textbox')).toHaveAttribute('aria-disabled', 'true');
  });
});

describe('CommentTextField - accessible name (WCAG 4.1.2)', () => {
  it('uses the supplied label as the textbox name', () => {
    renderWithTheme(<CommentTextField value="" onChange={jest.fn()} ariaLabel="Reply" />);
    expect(screen.getByRole('textbox', { name: 'Reply' })).toBeInTheDocument();
  });

  it('is never unnamed: falls back to "Comment"', () => {
    renderWithTheme(<CommentTextField value="" onChange={jest.fn()} placeholder="Write..." />);
    expect(screen.getByRole('textbox', { name: 'Comment' })).toBeInTheDocument();
  });
});
