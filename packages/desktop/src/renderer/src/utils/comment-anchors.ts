/**
 * Comment Anchor Utilities
 *
 * Handles encoding/decoding of comment anchor positions.
 * Supports two formats:
 * - Legacy: 4-byte Uint32Array (simple integer position)
 * - Current: Y.js RelativePosition (survives text edits)
 *
 * The format is distinguished by a magic byte prefix:
 * - Legacy anchors are exactly 4 bytes (Uint32 little-endian)
 * - RelativePosition anchors are prefixed with 0xCA (magic byte) followed by
 *   the Y.js-encoded RelativePosition
 */

// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- comment anchors need Yjs types
import * as Y from 'yjs';

/** Magic byte to distinguish RelativePosition anchors from legacy integer anchors */
const RELATIVE_POSITION_MAGIC = 0xca;

/**
 * Encode a Y.js RelativePosition as a Uint8Array with magic byte prefix.
 */
export function encodeRelativeAnchor(relPos: Y.RelativePosition): Uint8Array {
  const encoded = Y.encodeRelativePosition(relPos);
  const result = new Uint8Array(1 + encoded.length);
  result[0] = RELATIVE_POSITION_MAGIC;
  result.set(encoded, 1);
  return result;
}

/**
 * Check if an anchor is in RelativePosition format (has magic byte prefix).
 */
export function isRelativeAnchor(anchor: Uint8Array): boolean {
  return anchor.length > 4 && anchor[0] === RELATIVE_POSITION_MAGIC;
}

/**
 * Decode an anchor to an absolute ProseMirror position.
 *
 * Handles both legacy (4-byte integer) and new (RelativePosition) formats.
 * For RelativePosition, resolves against the given Y.Doc.
 * Returns null if the position cannot be resolved.
 */
export function decodeAnchorPosition(anchor: Uint8Array, yDoc?: Y.Doc): number | null {
  if (!anchor || anchor.length === 0) return null;

  if (isRelativeAnchor(anchor)) {
    // New format: RelativePosition with magic byte prefix
    if (!yDoc) return null;
    try {
      const relPosBytes = anchor.slice(1);
      const relPos = Y.decodeRelativePosition(relPosBytes);
      const absPos = Y.createAbsolutePositionFromRelativePosition(relPos, yDoc);
      return absPos?.index ?? null;
    } catch {
      return null;
    }
  }

  // Legacy format: 4-byte Uint32 little-endian
  if (anchor.byteLength >= 4) {
    try {
      const view = new DataView(anchor.buffer, anchor.byteOffset, anchor.byteLength);
      return view.getUint32(0, true);
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Encode a legacy integer position as anchor (for backwards compatibility).
 */
export function encodeLegacyAnchor(position: number): Uint8Array {
  return new Uint8Array(new Uint32Array([position]).buffer);
}
