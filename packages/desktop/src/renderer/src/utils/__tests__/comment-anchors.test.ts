// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- test needs Yjs
import * as Y from 'yjs';
import {
  encodeRelativeAnchor,
  isRelativeAnchor,
  decodeAnchorPosition,
  encodeLegacyAnchor,
} from '../comment-anchors';

describe('comment-anchors', () => {
  describe('encodeLegacyAnchor', () => {
    it('encodes integer position as 4-byte Uint32 LE', () => {
      const anchor = encodeLegacyAnchor(42);
      expect(anchor.byteLength).toBe(4);
      const view = new DataView(anchor.buffer, anchor.byteOffset, anchor.byteLength);
      expect(view.getUint32(0, true)).toBe(42);
    });
  });

  describe('isRelativeAnchor', () => {
    it('returns false for legacy 4-byte anchors', () => {
      const legacy = encodeLegacyAnchor(100);
      expect(isRelativeAnchor(legacy)).toBe(false);
    });

    it('returns true for RelativePosition anchors with magic byte', () => {
      const doc = new Y.Doc();
      const text = doc.getText('test');
      text.insert(0, 'Hello World');
      const relPos = Y.createRelativePositionFromTypeIndex(text, 5);
      const anchor = encodeRelativeAnchor(relPos);
      expect(isRelativeAnchor(anchor)).toBe(true);
    });
  });

  describe('decodeAnchorPosition', () => {
    it('decodes legacy anchor to integer position', () => {
      const anchor = encodeLegacyAnchor(42);
      expect(decodeAnchorPosition(anchor)).toBe(42);
    });

    it('returns null for empty anchor', () => {
      expect(decodeAnchorPosition(new Uint8Array())).toBeNull();
    });

    it('decodes RelativePosition anchor with Y.Doc', () => {
      const doc = new Y.Doc();
      const text = doc.getText('test');
      text.insert(0, 'Hello World');

      // Create relative position at index 5
      const relPos = Y.createRelativePositionFromTypeIndex(text, 5);
      const anchor = encodeRelativeAnchor(relPos);

      // Decode - should resolve to 5
      expect(decodeAnchorPosition(anchor, doc)).toBe(5);
    });

    it('RelativePosition survives text insertion before anchor', () => {
      const doc = new Y.Doc();
      const text = doc.getText('test');
      text.insert(0, 'Hello World');

      // Create relative position at index 5 (between 'Hello' and ' World')
      const relPos = Y.createRelativePositionFromTypeIndex(text, 5);
      const anchor = encodeRelativeAnchor(relPos);

      // Insert text before the anchor position
      text.insert(0, 'PREFIX ');

      // Decode - should now be at 12 (5 + 7 chars inserted)
      const resolved = decodeAnchorPosition(anchor, doc);
      expect(resolved).toBe(12);
    });

    it('RelativePosition survives text deletion before anchor', () => {
      const doc = new Y.Doc();
      const text = doc.getText('test');
      text.insert(0, 'Hello World');

      // Create relative position at index 6 ('W' in 'World')
      const relPos = Y.createRelativePositionFromTypeIndex(text, 6);
      const anchor = encodeRelativeAnchor(relPos);

      // Delete "Hello " (6 chars at start)
      text.delete(0, 6);

      // Decode - should now be at 0 ('W' is now first char)
      const resolved = decodeAnchorPosition(anchor, doc);
      expect(resolved).toBe(0);
    });

    it('returns null for RelativePosition without Y.Doc', () => {
      const doc = new Y.Doc();
      const text = doc.getText('test');
      text.insert(0, 'Hello');
      const relPos = Y.createRelativePositionFromTypeIndex(text, 3);
      const anchor = encodeRelativeAnchor(relPos);

      // No Y.Doc provided
      expect(decodeAnchorPosition(anchor)).toBeNull();
    });
  });
});
