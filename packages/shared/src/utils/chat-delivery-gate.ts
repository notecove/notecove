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
