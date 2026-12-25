/**
 * Parsing/formatting for the "<notes|tasks>_<itemId>_<attachmentId>" media
 * reference strings embedded in notecoveImage `imageId` attrs and used
 * throughout the media save/lookup APIs.
 *
 * This is the single parse/format pair for that format — other call sites
 * (desktop main-process media handlers, renderer markdown export) delegate
 * here instead of re-deriving the regex, so the validation rule only lives
 * once. attachmentId is restricted to `[a-zA-Z0-9]+` (base32 attachment ids
 * or legacy numeric ordinals) so a malformed/malicious segment is rejected
 * rather than silently extracted — see gh#106.
 */

export type MediaRefPrefix = 'notes' | 'tasks' | 'channels';

export interface MediaRef {
  prefix: MediaRefPrefix;
  itemId: string;
  attachmentId: string;
}

const MEDIA_REF_PATTERN = /^(notes|tasks|channels)_(.+)_([a-zA-Z0-9]+)$/;

/** Parse a media reference string, or null if it doesn't match the expected format. */
export function parseMediaRef(ref: string): MediaRef | null {
  const match = ref.match(MEDIA_REF_PATTERN);
  if (!match || !match[1] || !match[2] || !match[3]) {
    return null;
  }
  return { prefix: match[1] as MediaRefPrefix, itemId: match[2], attachmentId: match[3] };
}

/** Format a media reference string from its parts. */
export function formatMediaRef(
  prefix: MediaRefPrefix,
  itemId: string,
  attachmentId: string
): string {
  return `${prefix}_${itemId}_${attachmentId}`;
}
