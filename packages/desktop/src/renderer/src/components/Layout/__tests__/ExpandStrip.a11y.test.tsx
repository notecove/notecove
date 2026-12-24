/**
 * ExpandStrip Accessibility Tests (D-06)
 *
 * Verifies that the ExpandStrip component provides a proper focus-visible
 * indicator for keyboard navigation (WCAG 2.1 AA).
 */

import * as fs from 'fs';
import * as path from 'path';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider, createTheme } from '@mui/material';
import { ExpandStrip } from '../ExpandStrip';

const theme = createTheme();

const renderWithTheme = (component: React.ReactElement) => {
  return render(<ThemeProvider theme={theme}>{component}</ThemeProvider>);
};

const sourceFile = path.resolve(__dirname, '../ExpandStrip.tsx');
const source = fs.readFileSync(sourceFile, 'utf-8');

describe('ExpandStrip - D-06 focus-visible accessibility', () => {
  it('should use &:focus-visible for keyboard focus indicator', () => {
    // The component must declare a :focus-visible selector
    expect(source).toMatch(/['"]&:focus-visible['"]/);
  });

  it('should not use the &:focus:not(:focus-visible) workaround pattern', () => {
    // The old pattern sets outline in :focus, then clears it in :focus:not(:focus-visible).
    // This is fragile; we replaced it with a direct :focus-visible rule.
    expect(source).not.toMatch(/&:focus:not\(:focus-visible\)/);
  });

  it('should be keyboard accessible with tab index', () => {
    renderWithTheme(<ExpandStrip onClick={jest.fn()} ariaLabel="Expand panel" />);
    const strip = screen.getByRole('button');
    expect(strip).toHaveAttribute('tabIndex', '0');
  });
});
