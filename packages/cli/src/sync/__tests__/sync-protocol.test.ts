import { asSyncFrameHeader, MalformedFrameError } from '../sync-protocol';
import type {
  VerifyRequestHeader,
  VerifyResponseHeader,
  DiagnosticRequestHeader,
  DiagnosticResponseHeader,
} from '../sync-protocol';

describe('asSyncFrameHeader', () => {
  describe('verify-request / verify-response (gh#111 Phase 3)', () => {
    it('accepts a verify-request header', () => {
      const header: VerifyRequestHeader = { type: 'verify-request', sdId: 'sd-a' };
      expect(asSyncFrameHeader(header)).toEqual(header);
    });

    it('accepts a verify-request header with includeHashes set', () => {
      const header: VerifyRequestHeader = {
        type: 'verify-request',
        sdId: 'sd-a',
        includeHashes: true,
      };
      expect(asSyncFrameHeader(header)).toEqual(header);
    });

    it('accepts a verify-response header carrying a manifest', () => {
      const header: VerifyResponseHeader = {
        type: 'verify-response',
        sdId: 'sd-a',
        files: [
          { path: 'activity/profile1_instance1.log', size: 14 },
          { path: 'notes/a/b/note1/logs/1.log', size: 28, hash: 'abc123' },
        ],
        dirs: ['notes/a/b/note2/snapshots'],
      };
      expect(asSyncFrameHeader(header)).toEqual(header);
    });
  });

  describe('diagnostic-request / diagnostic-response (gh#111 Phase 5)', () => {
    it('accepts a diagnostic-request header', () => {
      const header: DiagnosticRequestHeader = {
        type: 'diagnostic-request',
        sdId: 'sd-a',
        paths: ['notes/a.json', 'notes/b.json'],
      };
      expect(asSyncFrameHeader(header)).toEqual(header);
    });

    it('accepts a diagnostic-response header carrying watermarks, crdt health and file refs', () => {
      const header: DiagnosticResponseHeader = {
        type: 'diagnostic-response',
        sdId: 'sd-a',
        watermarks: {
          sdId: 'sd-a',
          key: { state: 'unencrypted' },
          destinations: [
            { peerInstanceId: 'peer-1', activitySeq: 1, deletionSeq: 0, updatedAt: 0 },
          ],
        },
        crdtHealth: JSON.stringify({ ok: true }),
        files: [{ path: 'notes/a.json', len: 10 }],
      };
      expect(asSyncFrameHeader(header)).toEqual(header);
    });
  });

  it('still rejects a genuinely unknown frame type', () => {
    expect(() => asSyncFrameHeader({ type: 'not-a-real-type' })).toThrow(MalformedFrameError);
    expect(() => asSyncFrameHeader({ type: 'not-a-real-type' })).toThrow(/unknown frame type/);
  });

  it('still rejects a header with no type field', () => {
    expect(() => asSyncFrameHeader({})).toThrow(MalformedFrameError);
  });

  describe('array-shape validation (gh#111 code review, Test Coverage finding #3)', () => {
    it('rejects a sync-batch header whose "files" field is not an array', () => {
      const header = { type: 'sync-batch', sdId: 'sd-a', files: 'not-an-array' };
      expect(() => asSyncFrameHeader(header)).toThrow(MalformedFrameError);
      expect(() => asSyncFrameHeader(header)).toThrow(
        /"sync-batch" header's "files" field is not an array/
      );
    });

    it('rejects a sync-batch header whose "dirs" field is not an array', () => {
      const header = { type: 'sync-batch', sdId: 'sd-a', files: [], dirs: 'not-an-array' };
      expect(() => asSyncFrameHeader(header)).toThrow(
        /"sync-batch" header's "dirs" field is not an array/
      );
    });

    it('accepts a sync-batch header with "dirs" entirely absent (optional field)', () => {
      const header = { type: 'sync-batch', sdId: 'sd-a', files: [] };
      expect(() => asSyncFrameHeader(header)).not.toThrow();
    });

    it('rejects a verify-response header whose "files" field is not an array', () => {
      const header = { type: 'verify-response', sdId: 'sd-a', files: 'not-an-array', dirs: [] };
      expect(() => asSyncFrameHeader(header)).toThrow(
        /"verify-response" header's "files" field is not an array/
      );
    });

    it('rejects a verify-response header whose "dirs" field is not an array', () => {
      const header = { type: 'verify-response', sdId: 'sd-a', files: [], dirs: 'not-an-array' };
      expect(() => asSyncFrameHeader(header)).toThrow(
        /"verify-response" header's "dirs" field is not an array/
      );
    });

    it('rejects a diagnostic-request header whose "paths" field is not an array', () => {
      const header = { type: 'diagnostic-request', sdId: 'sd-a', paths: 'not-an-array' };
      expect(() => asSyncFrameHeader(header)).toThrow(
        /"diagnostic-request" header's "paths" field is not an array/
      );
    });

    it('rejects a diagnostic-response header whose "files" field is not an array', () => {
      const header = {
        type: 'diagnostic-response',
        sdId: 'sd-a',
        watermarks: {},
        crdtHealth: '{}',
        files: 'not-an-array',
      };
      expect(() => asSyncFrameHeader(header)).toThrow(
        /"diagnostic-response" header's "files" field is not an array/
      );
    });

    it('does not run the array-shape check at all for types that have no array fields (e.g. handshake)', () => {
      const header = {
        type: 'handshake',
        instanceId: 'i1',
        sdIds: [],
        watermarks: {},
      };
      expect(() => asSyncFrameHeader(header)).not.toThrow();
    });
  });
});
