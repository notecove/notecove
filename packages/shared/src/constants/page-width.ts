/**
 * Page width (wide page mode) constants.
 *
 * The per-item choice and the default are local-only (stored in app_state),
 * not part of the note CRDT.
 */

export type PageWidth = 'normal' | 'wide';

/** Width used when neither a per-item choice nor a default setting exists */
export const DEFAULT_PAGE_WIDTH: PageWidth = 'normal';

export function isValidPageWidth(value: unknown): value is PageWidth {
  return value === 'normal' || value === 'wide';
}

/** app_state key holding the per-item override for a note or task */
export function pageWidthStateKey(itemId: string): string {
  return `pageWidth:${itemId}`;
}

/** Per-item override (if valid) wins over the default setting */
export function resolvePageWidth(override: unknown, defaultWidth: PageWidth): PageWidth {
  return isValidPageWidth(override) ? override : defaultWidth;
}
