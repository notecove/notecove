/**
 * Unsaved comment state registry
 *
 * Tracks whether any mounted comment component (CommentPanel or
 * TaskCommentsSection) has text that has been typed but not yet submitted.
 * Used by the window beforeunload handler to decide whether to block close.
 *
 * Components register themselves with a stable instance ID and call
 * notifyUnsavedComment whenever their unsaved-content state changes.
 * They must unregister (call with false) on unmount.
 */

const registry = new Map<string, boolean>();

/**
 * Report whether a specific comment component instance has unsaved content.
 *
 * @param instanceId - Stable ID for the component instance (use React useId())
 * @param hasContent - true if the instance has unsaved typed text
 */
export function notifyUnsavedComment(instanceId: string, hasContent: boolean): void {
  if (hasContent) {
    registry.set(instanceId, true);
  } else {
    registry.delete(instanceId);
  }
}

/**
 * Returns true if any comment component currently has unsaved typed text.
 */
export function hasUnsavedComments(): boolean {
  return registry.size > 0;
}
