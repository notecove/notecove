/**
 * SDInitProgressDialog Component Tests
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider, createTheme } from '@mui/material';
import { SDInitProgressDialog } from '../SDInitProgressDialog';

const theme = createTheme();

const renderWithTheme = (component: React.ReactElement) => {
  return render(<ThemeProvider theme={theme}>{component}</ThemeProvider>);
};

describe('SDInitProgressDialog', () => {
  it('should not render content when open is false', () => {
    renderWithTheme(<SDInitProgressDialog open={false} step={0} total={6} message="" />);
    expect(screen.queryByText('Initializing Storage Directory')).not.toBeInTheDocument();
  });

  it('should render step progress when open', () => {
    renderWithTheme(
      <SDInitProgressDialog open={true} step={3} total={6} message="Doing something..." />
    );
    expect(screen.getByText('Initializing Storage Directory')).toBeInTheDocument();
    expect(screen.getByText('Doing something...')).toBeInTheDocument();
    expect(screen.getByText('Step 3 of 6')).toBeInTheDocument();
  });

  it('should show error alert when error is provided', () => {
    renderWithTheme(
      <SDInitProgressDialog
        open={true}
        step={3}
        total={6}
        message="Doing something..."
        error="Something failed"
      />
    );
    expect(screen.getByText('Something failed')).toBeInTheDocument();
  });

  it('should show per-item progress when itemCurrent and itemTotal are provided', () => {
    renderWithTheme(
      <SDInitProgressDialog
        open={true}
        step={6}
        total={6}
        message="Loading items..."
        itemCurrent={42}
        itemTotal={150}
      />
    );
    expect(screen.getByText('42 / 150 items')).toBeInTheDocument();
  });

  it('should not show per-item progress when itemTotal is 0', () => {
    renderWithTheme(
      <SDInitProgressDialog
        open={true}
        step={6}
        total={6}
        message="Loading items..."
        itemCurrent={0}
        itemTotal={0}
      />
    );
    expect(screen.queryByText(/\d+ \/ \d+ items/)).not.toBeInTheDocument();
  });

  it('should not show per-item progress when item props are not provided', () => {
    renderWithTheme(
      <SDInitProgressDialog open={true} step={3} total={6} message="Doing something..." />
    );
    expect(screen.queryByText(/items/)).not.toBeInTheDocument();
  });

  it('should show a secondary progress bar for per-item progress', () => {
    renderWithTheme(
      <SDInitProgressDialog
        open={true}
        step={6}
        total={6}
        message="Loading items..."
        itemCurrent={75}
        itemTotal={150}
      />
    );
    const progressBars = screen.getAllByRole('progressbar');
    // Should have two progress bars: step-level and item-level
    expect(progressBars).toHaveLength(2);
    // The item-level bar should show 50%
    expect(progressBars[1]).toHaveAttribute('aria-valuenow', '50');
  });
});
