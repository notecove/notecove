/**
 * Pure gating-evaluation helper for chat embedded links (ADR: yjs-sync-architecture.md,
 * chat delivery gating). Given the vector clock embedded in a message at send time and
 * the receiver's current local vector clock for the same item, decides whether the
 * receiver has caught up enough to resolve the embedded link.
 *
 * Conservative by design: a concurrent/divergent clock relationship is gated, not
 * delivered, even though `isNewerOrConcurrent` in vector-clock.ts treats concurrent as
 * "newer" for resurrection detection — that's a different question (don't delete) from
 * this one (has the receiver actually seen what the sender saw).
 */

import { compareVectorClocks, type VectorClock } from './vector-clock.js';
import { makeItemKey, type EmbeddedLink } from '../chat/embedded-links.js';

export type ChatDeliveryGateResult = 'delivered' | 'gated';

/**
 * @param receiverVectorClock - the receiver's current local vector clock for the item
 * @param embeddedVectorClock - the vector clock embedded in the message at send time
 */
export function evaluateChatDeliveryGate(
  receiverVectorClock: VectorClock,
  embeddedVectorClock: VectorClock
): ChatDeliveryGateResult {
  const comparison = compareVectorClocks(receiverVectorClock, embeddedVectorClock);
  return comparison === 'after' || comparison === 'equal' ? 'delivered' : 'gated';
}

export type MessageDeliveryStatus =
  { status: 'delivered' } | { status: 'catching-up'; pending: EmbeddedLink[] };

/**
 * Evaluates a message's full set of embedded links against the receiver's
 * current cached vector clock for each linked item, producing a single
 * per-message status. A message with no embedded links is always delivered.
 *
 * @param embeddedLinks - the links stamped onto the message at send time
 * @param receiverVectorClocks - the receiver's current cached vector clock for
 *   each linked item, keyed by `makeItemKey(itemType, itemId)`; a missing
 *   entry is treated as an empty clock (nothing seen yet).
 */
export function evaluateMessageDeliveryStatus(
  embeddedLinks: EmbeddedLink[],
  receiverVectorClocks: Record<string, VectorClock>
): MessageDeliveryStatus {
  const pending = embeddedLinks.filter((link) => {
    const key = makeItemKey(link.itemType, link.itemId);
    const receiverVectorClock = receiverVectorClocks[key] ?? {};
    return evaluateChatDeliveryGate(receiverVectorClock, link.vectorClock) === 'gated';
  });

  return pending.length === 0 ? { status: 'delivered' } : { status: 'catching-up', pending };
}
