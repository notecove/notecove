/**
 * Native hover text for text that is visually clipped (ellipsis).
 * The title is only present while the text is actually clipped.
 */

/** True when the content is wider (ellipsis) or taller (line clamp) than its box. */
export function isClipped(el: HTMLElement): boolean {
  return el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight;
}

/**
 * Set `title` to the full text if `measureEl` is clipped, otherwise remove it.
 * `titleEl` defaults to `measureEl`; pass it when the clipped span is inside the element that
 * should carry the tooltip.
 */
export function syncClippedTitle(
  measureEl: HTMLElement,
  fullText: string,
  titleEl: HTMLElement = measureEl
): void {
  if (fullText && isClipped(measureEl)) {
    titleEl.setAttribute('title', fullText);
  } else {
    titleEl.removeAttribute('title');
  }
}

/**
 * Delegated `mouseover` handler for chips drawn as editor widgets (which are recreated on every
 * decoration pass, so per-widget listeners would not survive). Uses the chip's own text as the
 * title, which is already the full untruncated string.
 */
export function syncChipTitleOnHover(event: Event, chipSelector: string): void {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const chip = target.closest<HTMLElement>(chipSelector);
  if (chip) syncClippedTitle(chip, chip.textContent ?? '');
}
