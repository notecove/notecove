/**
 * Progress indicators need an accessible name (WCAG 4.1.2); the theme supplies a default so the
 * ~90 call sites do not each have to.
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider, CircularProgress, LinearProgress } from '@mui/material';
import { createAppTheme } from '../theme';
import { getPresetById } from '../themePresets';

const renderThemed = (ui: React.ReactElement) =>
  render(<ThemeProvider theme={createAppTheme(getPresetById('light'))}>{ui}</ThemeProvider>);

describe('theme progress indicators', () => {
  it('names a CircularProgress by default', () => {
    renderThemed(<CircularProgress />);
    expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeInTheDocument();
  });

  it('names a LinearProgress by default', () => {
    renderThemed(<LinearProgress variant="determinate" value={40} />);
    expect(screen.getByRole('progressbar', { name: 'Progress' })).toBeInTheDocument();
  });

  it('lets a call site provide a more specific name', () => {
    renderThemed(<CircularProgress aria-label="Syncing" />);
    expect(screen.getByRole('progressbar', { name: 'Syncing' })).toBeInTheDocument();
  });
});
