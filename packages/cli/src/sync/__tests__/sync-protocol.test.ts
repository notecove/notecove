import { asSyncFrameHeader, MalformedFrameError } from '../sync-protocol';
import type { VerifyRequestHeader, VerifyResponseHeader } from '../sync-protocol';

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

  it('still rejects a genuinely unknown frame type', () => {
    expect(() => asSyncFrameHeader({ type: 'not-a-real-type' })).toThrow(MalformedFrameError);
    expect(() => asSyncFrameHeader({ type: 'not-a-real-type' })).toThrow(/unknown frame type/);
  });

  it('still rejects a header with no type field', () => {
    expect(() => asSyncFrameHeader({})).toThrow(MalformedFrameError);
  });
});
