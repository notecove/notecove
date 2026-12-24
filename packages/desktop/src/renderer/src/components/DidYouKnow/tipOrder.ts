/**
 * Tip cycling logic — shuffled order, persisted across restarts.
 *
 * Generates a Fisher-Yates shuffle of tip indices so every tip is shown
 * exactly once before the deck is reshuffled. The shuffle state serializes
 * to JSON for storage in AppState.
 */

export interface TipOrder {
  /** Index into TIPS array for the current tip to display. */
  getCurrentIndex(): number;
  /** Advance to the next tip (reshuffles if the current cycle is exhausted). */
  advance(): void;
  /** Serialize state to a JSON string suitable for AppState storage. */
  serialize(): string;
}

interface TipOrderState {
  /** Shuffled array of tip indices covering one full cycle. */
  shuffleOrder: number[];
  /** Position within shuffleOrder. */
  position: number;
}

function fisherYatesShuffle(count: number): number[] {
  const arr: number[] = Array.from({ length: count }, (_, i) => i);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i] as number;
    arr[i] = arr[j] as number;
    arr[j] = tmp;
  }
  return arr;
}

function makeInitialState(tipCount: number): TipOrderState {
  return { shuffleOrder: fisherYatesShuffle(tipCount), position: 0 };
}

/**
 * Create a TipOrder, optionally restoring from a serialized JSON string.
 * If the serialized data is missing, corrupt, or from a different tip count,
 * a fresh shuffle is generated automatically.
 */
export function createTipOrder(tipCount: number, serialized: string | null): TipOrder {
  // Use a wrapper object so closures capture the same mutable reference
  const ctx = {
    state: tryDeserialize(tipCount, serialized) ?? makeInitialState(tipCount),
  };

  return {
    getCurrentIndex(): number {
      return ctx.state.shuffleOrder[ctx.state.position] as number;
    },

    advance(): void {
      ctx.state.position += 1;
      if (ctx.state.position >= ctx.state.shuffleOrder.length) {
        ctx.state = makeInitialState(tipCount);
      }
    },

    serialize(): string {
      return JSON.stringify(ctx.state);
    },
  };
}

function tryDeserialize(tipCount: number, serialized: string | null): TipOrderState | null {
  if (!serialized) return null;
  try {
    const parsed: unknown = JSON.parse(serialized);
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      !Array.isArray((parsed as TipOrderState).shuffleOrder) ||
      typeof (parsed as TipOrderState).position !== 'number'
    ) {
      return null;
    }
    const candidate = parsed as TipOrderState;
    // Reject if the shuffle was built for a different number of tips
    if (candidate.shuffleOrder.length !== tipCount) return null;
    // Bounds-check position
    if (candidate.position < 0 || candidate.position >= tipCount) return null;
    return candidate;
  } catch {
    return null;
  }
}
