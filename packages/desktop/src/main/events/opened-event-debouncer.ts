const DEBOUNCE_MS = 5 * 60 * 1000;

/**
 * Suppresses repeated `opened` events for the same item within a 5-minute
 * window. Keyed by `itemType:itemId`. State resets on process restart
 * (in-memory only — acceptable per design).
 */
export class OpenedEventDebouncer {
  private readonly lastEmit = new Map<string, number>();
  private readonly now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  /**
   * Returns true if an `opened` event should be emitted for this item.
   * Updates the last-emit timestamp when returning true.
   */
  shouldEmit(itemType: string, itemId: string): boolean {
    const key = `${itemType}:${itemId}`;
    const last = this.lastEmit.get(key);
    const current = this.now();
    if (last !== undefined && current - last < DEBOUNCE_MS) return false;
    this.lastEmit.set(key, current);
    return true;
  }

  clear(): void {
    this.lastEmit.clear();
  }
}
