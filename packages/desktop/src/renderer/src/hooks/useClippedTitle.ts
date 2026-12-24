/**
 * Hook giving a clipped element a native `title` tooltip with its full text.
 * Spread the result onto the element: `<Typography noWrap {...useClippedTitle(text)}>`.
 * Clipping is measured on hover, so resizes need no bookkeeping.
 */

import { useCallback, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { isClipped } from '../utils/clipped-title';

export function useClippedTitle<T extends HTMLElement>(
  fullText: string
): {
  ref: RefObject<T | null>;
  onMouseEnter: () => void;
  title: string | undefined;
} {
  const ref = useRef<T | null>(null);
  const [clipped, setClipped] = useState(false);
  const onMouseEnter = useCallback(() => {
    setClipped(ref.current ? isClipped(ref.current) : false);
  }, []);
  return { ref, onMouseEnter, title: clipped && fullText ? fullText : undefined };
}
