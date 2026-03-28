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
      primary: {
        main: colors.primaryMain,
      },
      secondary: {
        main: '#1976D2',
      },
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
