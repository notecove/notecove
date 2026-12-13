/**
 * Shared note-link display-state helpers.
 *
 * Both the desktop (TipTap) and iOS (shared WebView) editor extensions render
 * `[[id|title]]` / `[[N:id|title]]` note-link widgets, and both need to derive
 * the same broken/className/ariaLabel/heading-suffix state from the same
 * underlying caches. Centralizing it here keeps the two platforms' widgets
 * from silently drifting apart (e.g. one adding an aria-label and the other not).
 */

/**
 * The result of looking up a heading's text in a platform's heading cache.
 * `undefined` = not yet fetched (loading); `null` = fetched, heading not found;
 * a string = fetched and found.
 */
export type HeadingTextLookup = string | null | undefined;

export interface HeadingSuffixResult {
  /** "" when there's no heading, "#Heading Text" when found, "#[heading not found]" when confirmed missing. */
  suffix: string;
  isHeadingBroken: boolean;
}

/**
 * Resolve the `#heading` suffix to append after a note's title, and whether
 * the heading should be treated as broken, from a heading-text cache lookup.
 */
export function resolveHeadingSuffix(
  headingId: string | null | undefined,
  headingText: HeadingTextLookup
): HeadingSuffixResult {
  if (!headingId) {
    return { suffix: '', isHeadingBroken: false };
  }
  if (headingText === null) {
    return { suffix: '#[heading not found]', isHeadingBroken: true };
  }
  if (headingText) {
    return { suffix: `#${headingText}`, isHeadingBroken: false };
  }
  // undefined: still loading, don't show anything yet
  return { suffix: '', isHeadingBroken: false };
}

/**
 * Resolve the CSS class for a note-link widget span.
 */
export function resolveNoteLinkClassName(options: {
  isNoteBroken: boolean;
  isHeadingBroken: boolean;
}): string {
  if (options.isNoteBroken) {
    return 'inter-note-link-broken';
  }
  if (options.isHeadingBroken) {
    return 'inter-note-link-heading-broken';
  }
  return 'inter-note-link';
}

/**
 * Resolve the accessible label for a note-link widget span.
 */
export function resolveNoteLinkAriaLabel(options: {
  title: string;
  isNoteBroken: boolean;
  isHeadingBroken: boolean;
  isSameNoteLink?: boolean;
  /** Only consulted for a same-note link that isn't broken, to distinguish "loading" from a resolved heading. */
  sameNoteHeadingText?: HeadingTextLookup;
}): string {
  const {
    title,
    isNoteBroken,
    isHeadingBroken,
    isSameNoteLink = false,
    sameNoteHeadingText,
  } = options;

  if (isNoteBroken) {
    return `Broken link to ${title}`;
  }
  if (isHeadingBroken) {
    const headingLabel = isSameNoteLink ? 'this note' : title;
    return `Link to ${headingLabel} (heading not found)`;
  }
  if (isSameNoteLink) {
    return `Link to heading ${sameNoteHeadingText ?? 'loading...'}`;
  }
  return `Link to ${title}`;
}
