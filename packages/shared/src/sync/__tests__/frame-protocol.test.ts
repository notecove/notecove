/**
 * Frame Protocol Tests
 *
 * Tests for the binary length-prefixed frame format used by the `notecove link`
 * <-> `notecove sync-agent` wire protocol (ssh-frame Transport) and, for interface
 * symmetry, the local-fs Transport.
 *
 * Frame layout (big-endian throughout):
 *   4 bytes   total frame length (everything after this field)
 *   4 bytes   header length (bytes of UTF-8 JSON that follow)
 *   N bytes   header (compact JSON, no whitespace)
 *   M bytes   payload (raw binary, no base64)
 *
 * @see ADR/architecture/headless-disconnected-mode.md, "Component: `notecove link`
 *   — Wire Protocol (`ssh-frame` Transport)" for the message-level framing diagram.
 */

import {
  encodeFrame,
  tryDecodeFrame,
  FRAME_LENGTH_PREFIX_SIZE,
  FRAME_HEADER_LENGTH_SIZE,
  MAX_FRAME_SIZE,
} from '../frame-protocol.js';

describe('encodeFrame / tryDecodeFrame', () => {
  describe('round-trip', () => {
    it('round-trips a header with a binary payload', () => {
      const header = { type: 'sync-batch', sdId: 'sd-123', files: [{ path: 'a', offset: 0 }] };
      const payload = new Uint8Array([1, 2, 3, 4, 250, 251, 252]);

      const encoded = encodeFrame(header, payload);
      const result = tryDecodeFrame(encoded, 0);

      expect(result).not.toBeNull();
      expect(result!.frame.header).toEqual(header);
      expect(result!.frame.payload).toEqual(payload);
      expect(result!.bytesRead).toBe(encoded.length);
    });

    it('round-trips a header with no payload (e.g. ping/pong)', () => {
      const header = { type: 'ping' };

      const encoded = encodeFrame(header);
      const result = tryDecodeFrame(encoded, 0);

      expect(result).not.toBeNull();
      expect(result!.frame.header).toEqual(header);
      expect(result!.frame.payload).toEqual(new Uint8Array(0));
    });

    it('round-trips an explicitly empty payload the same as an omitted one', () => {
      const header = { type: 'pong' };

      const encoded = encodeFrame(header, new Uint8Array(0));
      const result = tryDecodeFrame(encoded, 0);

      expect(result!.frame.payload.length).toBe(0);
    });

    it('preserves exact payload bytes, including 0x00 and 0xff', () => {
      const header = { type: 'sync-batch' };
      const payload = new Uint8Array([0x00, 0xff, 0x00, 0xff, 0x7f, 0x80]);

      const encoded = encodeFrame(header, payload);
      const result = tryDecodeFrame(encoded, 0);

      expect(result!.frame.payload).toEqual(payload);
    });

    it('round-trips nested/array header fields (e.g. sync-batch files[])', () => {
      const header = {
        type: 'sync-batch',
        sdId: 'sd-abc',
        files: [
          { path: 'notes/n/0/abc.crdtlog', offset: 0, len: 128 },
          { path: 'attachments/xyz.bin', offset: 512, len: 4096 },
        ],
        watermarks: { activitySeq: 5, deletionSeq: 2 },
      };

      const encoded = encodeFrame(header, new Uint8Array([9, 9, 9]));
      const result = tryDecodeFrame(encoded, 0);

      expect(result!.frame.header).toEqual(header);
    });

    it('decodes correctly when starting at a non-zero buffer offset', () => {
      const header = { type: 'ack', watermarks: { activitySeq: 1 } };
      const payload = new Uint8Array([7, 8, 9]);
      const frame = encodeFrame(header, payload);

      // Simulate a frame arriving after some unrelated leading bytes already
      // consumed from a stream buffer (e.g. the tail of a previous frame).
      const padded = new Uint8Array(5 + frame.length);
      padded.set([1, 2, 3, 4, 5], 0);
      padded.set(frame, 5);

      const result = tryDecodeFrame(padded, 5);

      expect(result).not.toBeNull();
      expect(result!.frame.header).toEqual(header);
      expect(result!.frame.payload).toEqual(payload);
      expect(result!.bytesRead).toBe(frame.length);
    });

    it('decodes two consecutive frames packed into a single buffer', () => {
      const frame1 = encodeFrame({ type: 'ping' });
      const frame2 = encodeFrame({ type: 'sync-batch', sdId: 'x' }, new Uint8Array([42]));

      const combined = new Uint8Array(frame1.length + frame2.length);
      combined.set(frame1, 0);
      combined.set(frame2, frame1.length);

      const first = tryDecodeFrame(combined, 0);
      expect(first).not.toBeNull();
      expect(first!.frame.header).toEqual({ type: 'ping' });

      const second = tryDecodeFrame(combined, first!.bytesRead);
      expect(second).not.toBeNull();
      expect(second!.frame.header).toEqual({ type: 'sync-batch', sdId: 'x' });
      expect(second!.frame.payload).toEqual(new Uint8Array([42]));
      expect(first!.bytesRead + second!.bytesRead).toBe(combined.length);
    });
  });

  describe('compact JSON header (no whitespace, no base64 payload)', () => {
    it('writes the header as JSON.stringify output verbatim (no pretty-printing)', () => {
      const header = { type: 'handshake', instanceId: 'inst-1', sdIds: ['a', 'b'] };
      const encoded = encodeFrame(header);

      const headerLen = new DataView(encoded.buffer, encoded.byteOffset).getUint32(
        FRAME_LENGTH_PREFIX_SIZE,
        false
      );
      const headerBytes = encoded.slice(
        FRAME_LENGTH_PREFIX_SIZE + FRAME_HEADER_LENGTH_SIZE,
        FRAME_LENGTH_PREFIX_SIZE + FRAME_HEADER_LENGTH_SIZE + headerLen
      );
      const headerText = new TextDecoder('utf-8').decode(headerBytes);

      expect(headerText).toBe(JSON.stringify(header));
      expect(headerText).not.toMatch(/\n|  /); // no pretty-printed indentation/newlines
    });

    it('does not base64-encode the payload (raw bytes appear directly after the header)', () => {
      const header = { type: 'sync-batch' };
      const payload = new Uint8Array([65, 66, 67]); // "ABC" — would look identical either way,
      // so assert via length: base64 of 3 bytes is 4 chars; raw is 3 bytes.
      const encoded = encodeFrame(header, payload);
      const result = tryDecodeFrame(encoded, 0);

      expect(result!.frame.payload.length).toBe(payload.length);
      expect(result!.frame.payload).toEqual(payload);
    });
  });

  describe('truncated frame (incomplete data — must signal "need more", not throw)', () => {
    it('returns null when fewer than 4 bytes are available (incomplete length prefix)', () => {
      const encoded = encodeFrame({ type: 'ping' });
      const partial = encoded.slice(0, 2);

      expect(tryDecodeFrame(partial, 0)).toBeNull();
    });

    it('returns null when the length prefix is complete but the body is not', () => {
      const encoded = encodeFrame({ type: 'sync-batch', sdId: 'x' }, new Uint8Array(100));
      // Keep the 4-byte length prefix plus a few body bytes, but well short of the full frame.
      const partial = encoded.slice(0, FRAME_LENGTH_PREFIX_SIZE + 3);

      expect(tryDecodeFrame(partial, 0)).toBeNull();
    });

    it('returns null when the header length prefix is readable but the header bytes are not', () => {
      const encoded = encodeFrame({ type: 'handshake', instanceId: 'abc' });
      const partial = encoded.slice(
        0,
        FRAME_LENGTH_PREFIX_SIZE + FRAME_HEADER_LENGTH_SIZE + 1
      );

      expect(tryDecodeFrame(partial, 0)).toBeNull();
    });

    it('returns null (not throws) for a zero-length buffer', () => {
      expect(tryDecodeFrame(new Uint8Array(0), 0)).toBeNull();
    });

    it('returns null when offset itself leaves fewer than 4 bytes remaining', () => {
      const encoded = encodeFrame({ type: 'ping' });
      expect(tryDecodeFrame(encoded, encoded.length - 2)).toBeNull();
    });
  });

  describe('oversized frame (must fail fast, never attempt to allocate/read unbounded data)', () => {
    it('throws if the declared total frame length exceeds MAX_FRAME_SIZE', () => {
      const bogus = new Uint8Array(FRAME_LENGTH_PREFIX_SIZE + 8);
      new DataView(bogus.buffer).setUint32(0, MAX_FRAME_SIZE + 1, false);

      expect(() => tryDecodeFrame(bogus, 0)).toThrow(/frame.*(too large|exceeds|oversized)/i);
    });

    it('rejects an oversized frame immediately, without waiting for the rest of the body', () => {
      // Only the 4-byte length prefix is present (body deliberately absent) — if the
      // implementation waited for "more data" before checking the size, this would
      // incorrectly return null instead of throwing.
      const bogus = new Uint8Array(FRAME_LENGTH_PREFIX_SIZE);
      new DataView(bogus.buffer).setUint32(0, MAX_FRAME_SIZE * 2, false);

      expect(() => tryDecodeFrame(bogus, 0)).toThrow();
    });

    it('throws when encoding a header+payload combination that would exceed MAX_FRAME_SIZE', () => {
      const hugePayload = new Uint8Array(MAX_FRAME_SIZE + 1);
      expect(() => encodeFrame({ type: 'sync-batch' }, hugePayload)).toThrow();
    });
  });

  describe('malformed frame (structurally present but corrupt)', () => {
    it('throws when the header length exceeds the remaining frame body', () => {
      const totalLength = FRAME_HEADER_LENGTH_SIZE + 4; // header length field + 4 header bytes claimed
      const buf = new Uint8Array(FRAME_LENGTH_PREFIX_SIZE + totalLength);
      const view = new DataView(buf.buffer);
      view.setUint32(0, totalLength, false);
      // Claim a header length far larger than the actual remaining body.
      view.setUint32(FRAME_LENGTH_PREFIX_SIZE, 9999, false);

      expect(() => tryDecodeFrame(buf, 0)).toThrow();
    });

    it('throws a descriptive error when header bytes are not valid JSON', () => {
      const badHeaderBytes = new TextEncoder().encode('not-json{');
      const totalLength = FRAME_HEADER_LENGTH_SIZE + badHeaderBytes.length;
      const buf = new Uint8Array(FRAME_LENGTH_PREFIX_SIZE + totalLength);
      const view = new DataView(buf.buffer);
      view.setUint32(0, totalLength, false);
      view.setUint32(FRAME_LENGTH_PREFIX_SIZE, badHeaderBytes.length, false);
      buf.set(badHeaderBytes, FRAME_LENGTH_PREFIX_SIZE + FRAME_HEADER_LENGTH_SIZE);

      expect(() => tryDecodeFrame(buf, 0)).toThrow(/json/i);
    });
  });
});
