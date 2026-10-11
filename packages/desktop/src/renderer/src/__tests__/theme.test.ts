/**
 * Tests for Material-UI Theme Configuration
 */

import { createAppTheme, theme } from '../theme';
import { THEME_PRESETS, getPresetById } from '../themePresets';

describe('Theme', () => {
  describe('createAppTheme with presets', () => {
    it('should create a light theme from light preset', () => {
      const preset = getPresetById('light');
      const lightTheme = createAppTheme(preset);

      expect(lightTheme.palette.mode).toBe('light');
      expect(lightTheme.palette.primary.main).toBe('#1565C0');
      expect(lightTheme.palette.background.default).toBe('#FAFAFA');
      expect(lightTheme.palette.background.paper).toBe('#FFFFFF');
    });

    it('should create VS Code Dark theme with correct text color', () => {
      const preset = getPresetById('vs-code-dark');
      const darkTheme = createAppTheme(preset);

      expect(darkTheme.palette.mode).toBe('dark');
      expect(darkTheme.palette.text.primary).toBe('#D4D4D4');
      expect(darkTheme.palette.text.secondary).toBe('#A8A8A8');
      expect(darkTheme.palette.background.default).toBe('#1E1E1E');
      expect(darkTheme.palette.background.paper).toBe('#252526');
      expect(darkTheme.palette.primary.main).toBe('#2196F3');
    });

    it('should create GitHub Dark theme with correct colors', () => {
      const preset = getPresetById('github-dark');
      const darkTheme = createAppTheme(preset);

      expect(darkTheme.palette.mode).toBe('dark');
      expect(darkTheme.palette.text.primary).toBe('#C9D1D9');
      expect(darkTheme.palette.text.secondary).toBe('#9BA5B0');
      expect(darkTheme.palette.background.default).toBe('#0D1117');
      expect(darkTheme.palette.background.paper).toBe('#161B22');
      expect(darkTheme.palette.primary.main).toBe('#58A6FF');
    });

    it('should create Warm Dark theme with correct colors', () => {
      const preset = getPresetById('warm-dark');
      const darkTheme = createAppTheme(preset);

      expect(darkTheme.palette.mode).toBe('dark');
      expect(darkTheme.palette.text.primary).toBe('#D6C9A8');
      expect(darkTheme.palette.text.secondary).toBe('#A8A098');
      expect(darkTheme.palette.background.default).toBe('#1C1814');
      expect(darkTheme.palette.background.paper).toBe('#241E18');
      expect(darkTheme.palette.primary.main).toBe('#E09B50');
    });

    it('should have 5 presets defined', () => {
      expect(THEME_PRESETS).toHaveLength(5);
      const ids = THEME_PRESETS.map((p) => p.id);
      expect(ids).toContain('light');
      expect(ids).toContain('vs-code-dark');
      expect(ids).toContain('github-dark');
      expect(ids).toContain('warm-dark');
      expect(ids).toContain('high-contrast');
    });

    it('should have custom font family', () => {
      const preset = getPresetById('light');
      const appTheme = createAppTheme(preset);

      expect(appTheme.typography.fontFamily).toContain('-apple-system');
      expect(appTheme.typography.fontFamily).toContain('Roboto');
    });

    it('should have body style overrides', () => {
      const preset = getPresetById('light');
      const appTheme = createAppTheme(preset);

      const cssBaseline = appTheme.components?.MuiCssBaseline;
      expect(cssBaseline).toBeDefined();

      const styleOverrides = cssBaseline?.styleOverrides as Record<string, Record<string, unknown>>;
      expect(styleOverrides['body']?.['margin']).toBe(0);
      expect(styleOverrides['body']?.['padding']).toBe(0);
      expect(styleOverrides['body']?.['overflow']).toBe('hidden');
    });
  });

  describe('default theme export', () => {
    it('should export a default light theme', () => {
      expect(theme.palette.mode).toBe('light');
    });
  });

  describe('scrollbar styling', () => {
    it('should define scrollbar styles in light mode', () => {
      const preset = getPresetById('light');
      const lightTheme = createAppTheme(preset);
      const styleOverrides = lightTheme.components?.MuiCssBaseline?.styleOverrides as Record<
        string,
        unknown
      >;

      expect(styleOverrides).toBeDefined();
      expect(styleOverrides['::-webkit-scrollbar']).toBeDefined();
      expect(styleOverrides['::-webkit-scrollbar-track']).toBeDefined();
      expect(styleOverrides['::-webkit-scrollbar-thumb']).toBeDefined();
    });

    it('should define scrollbar styles in dark mode', () => {
      const preset = getPresetById('vs-code-dark');
      const darkTheme = createAppTheme(preset);
      const styleOverrides = darkTheme.components?.MuiCssBaseline?.styleOverrides as Record<
        string,
        unknown
      >;

      expect(styleOverrides).toBeDefined();
      expect(styleOverrides['::-webkit-scrollbar']).toBeDefined();
      expect(styleOverrides['::-webkit-scrollbar-track']).toBeDefined();
      expect(styleOverrides['::-webkit-scrollbar-thumb']).toBeDefined();
    });

    it('should have different thumb colors for light and dark modes', () => {
      const lightPreset = getPresetById('light');
      const darkPreset = getPresetById('vs-code-dark');
      const lightTheme = createAppTheme(lightPreset);
      const darkTheme = createAppTheme(darkPreset);

      const lightOverrides = lightTheme.components?.MuiCssBaseline?.styleOverrides as Record<
        string,
        Record<string, unknown>
      >;
      const darkOverrides = darkTheme.components?.MuiCssBaseline?.styleOverrides as Record<
        string,
        Record<string, unknown>
      >;

      const lightThumbColor = lightOverrides['::-webkit-scrollbar-thumb']?.['backgroundColor'];
      const darkThumbColor = darkOverrides['::-webkit-scrollbar-thumb']?.['backgroundColor'];

      expect(lightThumbColor).toBeDefined();
      expect(darkThumbColor).toBeDefined();
      expect(lightThumbColor).not.toBe(darkThumbColor);
    });

    it('should set scrollbar width', () => {
      const preset = getPresetById('light');
      const lightTheme = createAppTheme(preset);
      const styleOverrides = lightTheme.components?.MuiCssBaseline?.styleOverrides as Record<
        string,
        Record<string, unknown>
      >;

      const scrollbarWidth = styleOverrides['::-webkit-scrollbar']?.['width'];
      expect(scrollbarWidth).toBeDefined();
    });
  });
});
