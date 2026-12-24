/**
 * BottomStatusbar Component Tests
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider, createTheme } from '@mui/material';
import { BottomStatusbar } from '../BottomStatusbar';

// Mock SyncStatusIndicator to simplify testing
jest.mock('../../SyncStatusIndicator', () => ({
  SyncStatusIndicator: () => <div data-testid="sync-status-indicator">Sync Status</div>,
}));

const theme = createTheme();

const renderWithTheme = (component: React.ReactElement) => {
  return render(<ThemeProvider theme={theme}>{component}</ThemeProvider>);
};

describe('BottomStatusbar', () => {
  it('should render at bottom of window', () => {
    const { container } = renderWithTheme(<BottomStatusbar />);

    // Check that the statusbar element exists
    const statusbar = container.firstChild as HTMLElement;
    expect(statusbar).toBeTruthy();
  });

  it('should contain SyncStatusIndicator', () => {
    renderWithTheme(<BottomStatusbar />);

    expect(screen.getByTestId('sync-status-indicator')).toBeInTheDocument();
  });

  it('should have proper styling with border-top', () => {
    const { container } = renderWithTheme(<BottomStatusbar />);

    const statusbar = container.firstChild as HTMLElement;
    // The MUI Box should have the border-top style
    expect(statusbar).toHaveStyle({ borderTop: expect.any(String) });
  });

  it('should have flexbox layout for future items', () => {
    const { container } = renderWithTheme(<BottomStatusbar />);

    const statusbar = container.firstChild as HTMLElement;
    expect(statusbar).toHaveStyle({ display: 'flex' });
  });

  it('should render left section for sync indicator', () => {
    renderWithTheme(<BottomStatusbar />);

    // Sync indicator should be on the left side
    const syncIndicator = screen.getByTestId('sync-status-indicator');
    expect(syncIndicator).toBeInTheDocument();
  });

  it('should have data-testid for integration testing', () => {
    renderWithTheme(<BottomStatusbar />);

    expect(screen.getByTestId('bottom-statusbar')).toBeInTheDocument();
  });

  it('should have consistent minimum height', () => {
    const { container } = renderWithTheme(<BottomStatusbar />);

    const statusbar = container.firstChild as HTMLElement;
    // Status bar should have minHeight of 24px to prevent layout shifts
    expect(statusbar).toHaveStyle({ minHeight: '24px' });
  });

  it('should have border-top to separate from content above', () => {
    const { container } = renderWithTheme(<BottomStatusbar />);

    const statusbar = container.firstChild as HTMLElement;
    // Container should have border-top (not its children)
    const computedStyle = window.getComputedStyle(statusbar);
    expect(computedStyle.borderTopWidth).not.toBe('0px');
  });
});
