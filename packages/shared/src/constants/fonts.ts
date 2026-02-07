/**
 * Font family constants for the editor body text.
 *
 * These are system font stacks that work across platforms without
 * requiring web font loading.
 */

/**
 * Available body font family options
 */
export type BodyFontFamily =
  | 'system'
  | 'helvetica'
  | 'verdana'
  | 'georgia'
  | 'times'
  | 'palatino'
  | 'monospace';

/**
 * Font family configuration
 */
export interface FontFamilyConfig {
  /** Unique identifier for the font family */
  id: BodyFontFamily;
  /** Display label for UI */
  label: string;
  /** CSS font-family value */
  cssValue: string;
  /** Category for grouping in UI */
  category: 'sans-serif' | 'serif' | 'monospace';
}

/**
 * Font family options with their CSS values.
 *
 * Sans-serif:
 * - system: Default system sans-serif (current behavior)
 * - helvetica: Helvetica/Arial stack
 * - verdana: Verdana stack (wider, more readable)
 *
 * Serif:
 * - georgia: Georgia stack (screen-optimized serif)
 * - times: Times New Roman stack (classic serif)
 * - palatino: Palatino stack (elegant serif)
 *
 * Monospace:
 * - monospace: SF Mono/Consolas stack
 */
export const FONT_FAMILIES: readonly FontFamilyConfig[] = [
  // Sans-serif fonts
  {
    id: 'system',
    label: 'System Default',
    cssValue: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    category: 'sans-serif',
  },
  {
    id: 'helvetica',
    label: 'Helvetica',
    cssValue: 'Helvetica Neue, Helvetica, Arial, sans-serif',
    category: 'sans-serif',
  },
  {
    id: 'verdana',
    label: 'Verdana',
    cssValue: 'Verdana, Geneva, sans-serif',
    category: 'sans-serif',
  },
  // Serif fonts
  {
    id: 'georgia',
    label: 'Georgia',
    cssValue: "Georgia, 'Times New Roman', Times, serif",
    category: 'serif',
  },
  {
    id: 'times',
    label: 'Times New Roman',
    cssValue: "'Times New Roman', Times, Georgia, serif",
    category: 'serif',
  },
  {
    id: 'palatino',
    label: 'Palatino',
    cssValue: "'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif",
    category: 'serif',
  },
  // Monospace fonts
  {
    id: 'monospace',
    label: 'Monospace',
    cssValue: "'SF Mono', Menlo, Monaco, Consolas, 'Liberation Mono', monospace",
    category: 'monospace',
  },
] as const;

/**
 * Default font family (system sans-serif)
 */
export const DEFAULT_FONT_FAMILY: BodyFontFamily = 'system';

/**
 * Get the CSS font-family value for a given font family ID
 */
export function getFontFamilyCss(fontFamily: BodyFontFamily): string {
  const config = FONT_FAMILIES.find((f) => f.id === fontFamily);
  return config?.cssValue ?? FONT_FAMILIES[0].cssValue;
}

/**
 * Valid font family IDs
 */
const VALID_FONT_FAMILIES: readonly string[] = [
  'system',
  'helvetica',
  'verdana',
  'georgia',
  'times',
  'palatino',
  'monospace',
];

/**
 * Check if a value is a valid body font family
 */
export function isValidFontFamily(value: unknown): value is BodyFontFamily {
  return typeof value === 'string' && VALID_FONT_FAMILIES.includes(value);
}
