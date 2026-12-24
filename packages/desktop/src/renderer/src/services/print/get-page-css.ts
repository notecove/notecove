/**
 * CSS @page rule generator for print preview.
 *
 * Generates the @page CSS rule controlling paper size, margins, and
 * optional page number footers for printed output.
 */

export type PaperSize = 'letter' | 'a4';

export interface PrintPageOptions {
  paperSize: PaperSize;
  /** Margin value in the paper's native unit: inches for letter, mm for A4 */
  margin: number;
  showPageNumbers: boolean;
}

/** Default margin for US Letter paper (1 inch) */
export const DEFAULT_MARGIN_LETTER = 1;

/** Default margin for A4 paper (25mm) */
export const DEFAULT_MARGIN_A4 = 25;

/**
 * Detects the default paper size based on the system locale.
 * US locale → letter; everything else → A4.
 */
export function getDefaultPaperSize(): PaperSize {
  const locale = Intl.DateTimeFormat().resolvedOptions().locale;
  return locale.endsWith('-US') ? 'letter' : 'a4';
}

/**
 * Returns the default margin for a given paper size.
 */
export function getDefaultMargin(paperSize: PaperSize): number {
  return paperSize === 'letter' ? DEFAULT_MARGIN_LETTER : DEFAULT_MARGIN_A4;
}

/**
 * Generates a CSS `@page` rule for the given print page options.
 *
 * The margin value is interpreted in the paper's native unit:
 * - letter → inches (e.g., `1in`)
 * - a4 → millimetres (e.g., `25mm`)
 *
 * Page numbers use CSS Paged Media Level 3 named margin boxes
 * (`@bottom-center`), which are supported in Chromium 131+ / Electron 38+.
 */
export function getPageCss(options: PrintPageOptions): string {
  const { paperSize, margin, showPageNumbers } = options;

  const cssSize = paperSize === 'letter' ? 'letter' : 'A4';
  const cssMargin = paperSize === 'letter' ? `${margin}in` : `${margin}mm`;

  const pageNumberRule = showPageNumbers
    ? `
  @bottom-center {
    content: "Page " counter(page) " of " counter(pages);
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
    font-size: 10pt;
    color: #666;
  }`
    : '';

  return `@page {
  size: ${cssSize};
  margin: ${cssMargin};${pageNumberRule}
}`;
}
