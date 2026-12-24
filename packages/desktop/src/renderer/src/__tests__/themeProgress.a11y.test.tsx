/**
 * Progress indicators need an accessible name (WCAG 4.1.2); the theme supplies a default so the
 * ~90 call sites do not each have to.
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider, CircularProgress, LinearProgress, Typography } from '@mui/material';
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

describe('theme heading levels', () => {
  it('renders variant h6 panel titles as level 2 headings, not level 6', () => {
    renderThemed(<Typography variant="h6">Folders</Typography>);
    expect(screen.getByRole('heading', { name: 'Folders', level: 2 })).toBeInTheDocument();
  });

  it('lets a call site choose another level explicitly', () => {
    renderThemed(
      <Typography variant="h6" component="h3">
        Section
      </Typography>
    );
    expect(screen.getByRole('heading', { name: 'Section', level: 3 })).toBeInTheDocument();
  });
});
