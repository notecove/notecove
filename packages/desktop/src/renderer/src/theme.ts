/**
 * Material-UI Theme Configuration
 */

import { createTheme } from '@mui/material/styles';
import type { ThemePreset } from './themePresets';
import { getPresetById } from './themePresets';

export const createAppTheme = (preset: ThemePreset, _systemTheme?: 'dark' | 'light') => {
  const { mode, colors } = preset;

  return createTheme({
    palette: {
      mode,
      // Pick light or dark text for filled buttons/chips so it meets 4.5:1 (MUI's default is 3:1)
      contrastThreshold: 4.5,
      primary: {
        main: colors.primaryMain,
      },
      // The status colors below are MUI defaults darkened/lightened so they are readable as text
      // (4.5:1) on this mode's backgrounds; see themeContrast.test.ts
      secondary: {
        main: mode === 'dark' ? '#90CAF9' : '#1565C0',
      },
      error: { main: mode === 'dark' ? '#F28B82' : '#C62828' },
      warning: { main: mode === 'dark' ? '#FFB74D' : '#A84300' },
      info: { main: mode === 'dark' ? '#4FC3F7' : '#01579B' },
      ...((colors.textPrimary ?? colors.textSecondary) && {
        text: {
          ...(colors.textPrimary && { primary: colors.textPrimary }),
          ...(colors.textSecondary && { secondary: colors.textSecondary }),
        },
      }),
      background: {
        default: colors.backgroundDefault,
        paper: colors.backgroundPaper,
      },
    },
    typography: {
      fontFamily: [
        '-apple-system',
        'BlinkMacSystemFont',
        '"Segoe UI"',
        'Roboto',
        '"Helvetica Neue"',
        'Arial',
        'sans-serif',
      ].join(','),
    },
    components: {
      // Default accessible names (WCAG 4.1.2); call sites can pass a more specific aria-label
      MuiCircularProgress: { defaultProps: { 'aria-label': 'Loading' } },
      MuiLinearProgress: { defaultProps: { 'aria-label': 'Progress' } },
      // Panel and section titles use variant h6 for size; expose them as level 2 headings so the
      // app has a real outline instead of a run of level 6 headings (WCAG 1.3.1)
      MuiTypography: { defaultProps: { variantMapping: { h6: 'h2' } } },
      MuiCssBaseline: {
        styleOverrides: {
          body: {
            margin: 0,
            padding: 0,
            overflow: 'hidden',
          },
          // Global scrollbar styles - always visible, native macOS-like appearance
          '::-webkit-scrollbar': {
            width: 8,
            height: 8,
          },
          '::-webkit-scrollbar-track': {
            backgroundColor: mode === 'dark' ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.05)',
            borderRadius: 4,
          },
          '::-webkit-scrollbar-thumb': {
            backgroundColor: mode === 'dark' ? 'rgba(255, 255, 255, 0.3)' : 'rgba(0, 0, 0, 0.3)',
            borderRadius: 4,
            '&:hover': {
              backgroundColor: mode === 'dark' ? 'rgba(255, 255, 255, 0.5)' : 'rgba(0, 0, 0, 0.5)',
            },
          },
          '::-webkit-scrollbar-corner': {
            backgroundColor: 'transparent',
          },
          // Respect OS-level reduced motion preference (WCAG 2.1 AA — D-09)
          '@media (prefers-reduced-motion: reduce)': {
            '*, *::before, *::after': {
              animationDuration: '0.01ms !important',
              animationIterationCount: '1 !important',
              transitionDuration: '0.01ms !important',
              scrollBehavior: 'auto !important',
            },
          },
          // Respect OS-level high contrast preference (WCAG 2.1 AA — D-09)
          '@media (prefers-contrast: more)': {
            // Boost scrollbar visibility under high-contrast mode
            '::-webkit-scrollbar-track': {
              backgroundColor:
                mode === 'dark' ? 'rgba(255, 255, 255, 0.15)' : 'rgba(0, 0, 0, 0.15)',
            },
            '::-webkit-scrollbar-thumb': {
              backgroundColor: mode === 'dark' ? 'rgba(255, 255, 255, 0.8)' : 'rgba(0, 0, 0, 0.8)',
            },
          },
        },
      },
    },
  });
};

// Default light theme for backward compatibility
export const theme = createAppTheme(getPresetById('light'));
