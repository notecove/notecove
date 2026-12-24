import type { FileStats, FileSystemAdapter } from '@notecove/shared';
import Database from 'better-sqlite3';
import { LinkWatermarkRepository } from '../link-watermark-repository';
import { LinkSentOffsetRepository } from '../link-sent-offset-repository';
import type { SyncLinkEvent } from '../sync-link-event';
import {
  SyncAgentBridge,
  ProtocolError,
  UnknownSdError,
  SyncBatchOffsetMismatchError,
  DiagnosticUnsupportedError,
  type SyncAgentBridgeOptions,
} from '../sync-agent-bridge';
import type {
  HandshakeHeader,
  SyncBatchHeader,
  AckHeader,
  SyncRequestHeader,
  SyncResponseHeader,
  DiagnosticRequestHeader,
  DiagnosticResponseHeader,
} from '../sync-protocol';

class MemoryFs implements FileSystemAdapter {
  readonly files = new Map<string, Uint8Array>();
  readonly dirs = new Set<string>();
  private readonly mtimes = new Map<string, number>();
  private clock = 0;

  exists(path: string): Promise<boolean> {
    return Promise.resolve(this.files.has(path) || this.dirs.has(path));
  }

  mkdir(path: string): Promise<void> {
    this.dirs.add(path);
    return Promise.resolve();
  }

  readFile(path: string): Promise<Uint8Array> {
    const data = this.files.get(path);
    if (!data) return Promise.reject(enoent(path));
    return Promise.resolve(data.slice());
  }

  writeFile(path: string, data: Uint8Array): Promise<void> {
    this.files.set(path, data.slice());
    this.mtimes.set(path, ++this.clock);
    return Promise.resolve();
  }

  appendFile(path: string, data: Uint8Array): Promise<void> {
    const old = this.files.get(path) ?? new Uint8Array(0);
    const next = new Uint8Array(old.length + data.length);
    next.set(old, 0);
    next.set(data, old.length);
    this.files.set(path, next);
    this.mtimes.set(path, ++this.clock);
    return Promise.resolve();
  }

  deleteFile(path: string): Promise<void> {
    if (!this.files.has(path)) return Promise.reject(enoent(path));
    this.files.delete(path);
    return Promise.resolve();
  }

  listFiles(path: string): Promise<string[]> {
    // Models real-filesystem readdir semantics: returns the immediate child segment
    // under `path` for every file nested beneath it, not just exact direct children, so
    // `collectFiles`'s recursive directory walk can descend through sharded item paths
    // (e.g. notes/{first}/{second}/{itemId}/logs/...) the way it does against a real
    // FileSystemAdapter where every intermediate directory genuinely exists. Also
    // surfaces explicitly-`mkdir`'d (possibly empty) directories the same way real
    // `fs.readdir` would list an empty subdirectory, so empty-leaf-directory scenarios
    // (gh#111) are representable without a file underneath them.
    const prefix = path.endsWith('/') ? path : path + '/';
    const names = new Set<string>();
    let dirExists = path === '' || this.dirs.has(path);
    for (const p of this.files.keys()) {
      if (!p.startsWith(prefix)) continue;
      dirExists = true;
      const rest = p.slice(prefix.length);
      const slash = rest.indexOf('/');
      names.add(slash === -1 ? rest : rest.slice(0, slash));
    }
    for (const d of this.dirs) {
      if (!d.startsWith(prefix)) continue;
      dirExists = true;
      const rest = d.slice(prefix.length);
      if (rest.length === 0) continue;
      const slash = rest.indexOf('/');
      names.add(slash === -1 ? rest : rest.slice(0, slash));
    }
    // A directory that was never explicitly `mkdir`'d and has no file or sub-directory
    // nested under it does not exist at all -- unlike real `fs.readdir`, which throws
    // ENOENT for that case, returning `[]` here would be indistinguishable from an
    // existing-but-empty directory, which `collectFiles` (gh#111) treats as something to
    // sync.
    if (!dirExists) return Promise.reject(enoent(path));
    return Promise.resolve([...names]);
  }

  joinPath(...segments: string[]): string {
    return segments
      .filter((s) => s.length > 0)
      .join('/')
      .replace(/\/+/g, '/');
  }

  basename(path: string): string {
    return path.slice(path.lastIndexOf('/') + 1);
  }

  stat(path: string): Promise<FileStats> {
    const data = this.files.get(path);
    if (data) {
      return Promise.resolve({
        size: data.length,
        mtimeMs: this.mtimes.get(path) ?? 0,
        ctimeMs: 0,
        isDirectory: false,
      });
    }
    // An explicitly-mkdir'd directory (possibly empty) stats as a directory too, not
    // just one implied by a nested writeFile — matching real `fs.stat` on an empty dir.
    if (this.dirs.has(path)) {
      return Promise.resolve({ size: 0, mtimeMs: 0, ctimeMs: 0, isDirectory: true });
    }
    // No file at this exact path, but if some file is nested under it, treat it as an
    // (implicit) directory, matching real-filesystem stat semantics for a directory that
    // was never explicitly mkdir'd here, only implied by a nested writeFile.
    const prefix = path.endsWith('/') ? path : path + '/';
    for (const p of this.files.keys()) {
      if (p.startsWith(prefix)) {
        return Promise.resolve({ size: 0, mtimeMs: 0, ctimeMs: 0, isDirectory: true });
      }
    }
    for (const d of this.dirs) {
      if (d !== path && d.startsWith(prefix)) {
        return Promise.resolve({ size: 0, mtimeMs: 0, ctimeMs: 0, isDirectory: true });
      }
    }
    return Promise.reject(enoent(path));
  }

  rename(oldPath: string, newPath: string): Promise<void> {
    const data = this.files.get(oldPath);
    if (!data) return Promise.reject(enoent(oldPath));
    this.files.delete(oldPath);
    this.files.set(newPath, data);
    return Promise.resolve();
  }
}

function enoent(path: string): NodeJS.ErrnoException {
  const err: NodeJS.ErrnoException = new Error(`ENOENT: ${path}`);
  err.code = 'ENOENT';
  return err;
}

function makeRepo(): LinkWatermarkRepository {
  return new LinkWatermarkRepository(new Database(':memory:'));
}

function makeSentOffsets(): LinkSentOffsetRepository {
  return new LinkSentOffsetRepository(new Database(':memory:'));
}

function handshakeFrom(
  instanceId: string,
  sdIds: string[]
): { header: HandshakeHeader; payload: Uint8Array } {
  return {
    header: { type: 'handshake', instanceId, sdIds, watermarks: {} },
    payload: new Uint8Array(0),
  };
}

const textEncoder = new TextEncoder();

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

describe('SyncAgentBridge', () => {
  describe('ping/pong', () => {
    it('replies to ping with pong', async () => {
      const bridge = new SyncAgentBridge({
        instanceId: 'local-1',
        sds: new Map(),
        watermarks: makeRepo(),
        sentOffsets: makeSentOffsets(),
      });
      const result = await bridge.handleFrame({
        header: { type: 'ping' },
        payload: new Uint8Array(0),
      });
      expect(result).toEqual([{ header: { type: 'pong' }, payload: new Uint8Array(0) }]);
    });

    it('does not reply to pong', async () => {
      const bridge = new SyncAgentBridge({
        instanceId: 'local-1',
        sds: new Map(),
        watermarks: makeRepo(),
        sentOffsets: makeSentOffsets(),
      });
      const result = await bridge.handleFrame({
        header: { type: 'pong' },
        payload: new Uint8Array(0),
      });
      expect(result).toEqual([]);
    });
  });

  describe('handshake', () => {
    it('replies with own instanceId, configured sdIds, and stored watermarks', async () => {
      const repo = makeRepo();
      repo.upsertWatermark('peer-1', 'sd-a', { activitySeq: 7, deletionSeq: 2 });
      const sds = new Map([
        ['sd-a', { root: '', physicalFs: new MemoryFs(), logicalFs: new MemoryFs() }],
        ['sd-b', { root: '', physicalFs: new MemoryFs(), logicalFs: new MemoryFs() }],
      ]);
      const bridge = new SyncAgentBridge({
        instanceId: 'local-1',
        sds,
        watermarks: repo,
        sentOffsets: makeSentOffsets(),
      });

      const result = await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a', 'sd-b']));

      expect(result).toHaveLength(1);
      const header = result[0].header as HandshakeHeader;
      expect(header.type).toBe('handshake');
      expect(header.instanceId).toBe('local-1');
      expect(new Set(header.sdIds)).toEqual(new Set(['sd-a', 'sd-b']));
      expect(header.watermarks['sd-a']).toEqual({ activitySeq: 7, deletionSeq: 2 });
      expect(header.watermarks['sd-b']).toEqual({ activitySeq: 0, deletionSeq: 0 });
    });

    it('omits SDs the peer asked about that are not configured locally', async () => {
      const bridge = new SyncAgentBridge({
        instanceId: 'local-1',
        sds: new Map([
          ['sd-a', { root: '', physicalFs: new MemoryFs(), logicalFs: new MemoryFs() }],
        ]),
        watermarks: makeRepo(),
        sentOffsets: makeSentOffsets(),
      });

      const result = await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a', 'sd-missing']));
      const header = result[0].header as HandshakeHeader;
      expect(header.watermarks['sd-missing']).toBeUndefined();
    });
  });

  describe('sync-batch', () => {
    function setup(onEvent?: (event: SyncLinkEvent) => void) {
      const repo = makeRepo();
      const physicalFs = new MemoryFs();
      const logicalFs = physicalFs;
      const sentOffsets = makeSentOffsets();
      const sds = new Map([['sd-a', { root: '', physicalFs, logicalFs }]]);
      const bridge = new SyncAgentBridge({
        instanceId: 'local-1',
        sds,
        watermarks: repo,
        sentOffsets,
        onEvent,
      });
      return { repo, physicalFs, bridge, sentOffsets };
    }

    it('throws ProtocolError if sent before a handshake', async () => {
      const { bridge } = setup();
      const header: SyncBatchHeader = {
        type: 'sync-batch',
        sdId: 'sd-a',
        files: [{ path: 'notes/n1.crdtlog', offset: 0, len: 0 }],
        dirs: [],
      };
      await expect(bridge.handleFrame({ header, payload: new Uint8Array(0) })).rejects.toThrow(
        ProtocolError
      );
    });

    it('throws UnknownSdError for an unconfigured SD', async () => {
      const { bridge } = setup();
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));
      const header: SyncBatchHeader = {
        type: 'sync-batch',
        sdId: 'sd-nope',
        files: [],
        dirs: [],
      };
      await expect(bridge.handleFrame({ header, payload: new Uint8Array(0) })).rejects.toThrow(
        UnknownSdError
      );
    });

    it('rejects a payload whose length does not match the declared files total', async () => {
      const { bridge } = setup();
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));
      const header: SyncBatchHeader = {
        type: 'sync-batch',
        sdId: 'sd-a',
        files: [{ path: 'notes/n1.crdtlog', offset: 0, len: 10 }],
        dirs: [],
      };
      await expect(
        bridge.handleFrame({ header, payload: textEncoder.encode('short') })
      ).rejects.toThrow();
    });

    it('writes a brand-new file at offset 0 and acks with unchanged watermark', async () => {
      const { bridge, physicalFs } = setup();
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));
      const data = textEncoder.encode('hello crdt log');
      const header: SyncBatchHeader = {
        type: 'sync-batch',
        sdId: 'sd-a',
        files: [{ path: 'notes/n1.crdtlog', offset: 0, len: data.length }],
        dirs: [],
      };

      const result = await bridge.handleFrame({ header, payload: data });

      expect(physicalFs.files.get('notes/n1.crdtlog')).toEqual(data);
      expect(result).toHaveLength(1);
      const ack = result[0].header as AckHeader;
      expect(ack).toEqual({
        type: 'ack',
        sdId: 'sd-a',
        watermark: { activitySeq: 0, deletionSeq: 0 },
      });
    });

    it('appends to an existing file at the matching offset', async () => {
      const { bridge, physicalFs } = setup();
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));
      physicalFs.files.set('notes/n1.crdtlog', textEncoder.encode('AAAA'));

      const more = textEncoder.encode('BBBB');
      const header: SyncBatchHeader = {
        type: 'sync-batch',
        sdId: 'sd-a',
        files: [{ path: 'notes/n1.crdtlog', offset: 4, len: more.length }],
        dirs: [],
      };
      await bridge.handleFrame({ header, payload: more });

      expect(new TextDecoder().decode(physicalFs.files.get('notes/n1.crdtlog'))).toBe('AAAABBBB');
    });

    it('throws SyncBatchOffsetMismatchError without writing when offset is beyond current size (a true gap)', async () => {
      const { bridge, physicalFs } = setup();
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));
      physicalFs.files.set('notes/n1.crdtlog', textEncoder.encode('AAAA'));

      const more = textEncoder.encode('BBBB');
      const header: SyncBatchHeader = {
        type: 'sync-batch',
        sdId: 'sd-a',
        files: [{ path: 'notes/n1.crdtlog', offset: 999, len: more.length }],
        dirs: [],
      };

      await expect(bridge.handleFrame({ header, payload: more })).rejects.toThrow(
        SyncBatchOffsetMismatchError
      );
      expect(new TextDecoder().decode(physicalFs.files.get('notes/n1.crdtlog'))).toBe('AAAA');
    });

    it('trims an overlapping resend to just its new tail instead of throwing', async () => {
      const { bridge, physicalFs } = setup();
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));
      physicalFs.files.set('notes/n1.crdtlog', textEncoder.encode('AAAABBBB'));

      // Resend starting at offset 4 (already applied) with payload "BBBBCCCC" — only
      // "CCCC" is genuinely new.
      const resent = textEncoder.encode('BBBBCCCC');
      const header: SyncBatchHeader = {
        type: 'sync-batch',
        sdId: 'sd-a',
        files: [{ path: 'notes/n1.crdtlog', offset: 4, len: resent.length }],
        dirs: [],
      };
      await bridge.handleFrame({ header, payload: resent });

      expect(new TextDecoder().decode(physicalFs.files.get('notes/n1.crdtlog'))).toBe(
        'AAAABBBBCCCC'
      );
    });

    it('no-ops a fully redundant resend', async () => {
      const { bridge, physicalFs } = setup();
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));
      physicalFs.files.set('notes/n1.crdtlog', textEncoder.encode('AAAABBBB'));

      const resent = textEncoder.encode('BBBB');
      const header: SyncBatchHeader = {
        type: 'sync-batch',
        sdId: 'sd-a',
        files: [{ path: 'notes/n1.crdtlog', offset: 4, len: resent.length }],
        dirs: [],
      };
      await bridge.handleFrame({ header, payload: resent });

      expect(new TextDecoder().decode(physicalFs.files.get('notes/n1.crdtlog'))).toBe('AAAABBBB');
    });

    it('re-derives and persists activitySeq when an activity-log file is touched', async () => {
      const { bridge, physicalFs, repo } = setup();
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));

      const activityPath = 'activity/profile1_instance1_1700000000000.log';
      const line1 = 'note|item-1|1\n';
      const line2 = 'note|item-2|5\n';
      const content = textEncoder.encode(line1 + line2);
      const header: SyncBatchHeader = {
        type: 'sync-batch',
        sdId: 'sd-a',
        files: [{ path: activityPath, offset: 0, len: content.length }],
        dirs: [],
      };

      const result = await bridge.handleFrame({ header, payload: content });

      expect(physicalFs.files.get(activityPath)).toEqual(content);
      const ack = result[0].header as AckHeader;
      expect(ack.watermark.activitySeq).toBe(5);
      expect(repo.getWatermark('peer-1', 'sd-a')?.activitySeq).toBe(5);
    });

    it("traces a path-traversal attempt in a sync-batch file via onEvent and skips just that file, instead of letting it fall into the generic frame-error catch with no distinct signal and the whole batch silently dropped (gh#111 code review: error handling/security -- findings #1 and #5 share the same root cause, but #5 is sync-batch specifically, which WRITES, unlike diagnostic-request's read-only paths)", async () => {
      const events: SyncLinkEvent[] = [];
      const { bridge, physicalFs } = setup((event) => events.push(event));
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));
      events.length = 0;

      const goodData = textEncoder.encode('hello');
      const badData = textEncoder.encode('pwned');
      const header: SyncBatchHeader = {
        type: 'sync-batch',
        sdId: 'sd-a',
        files: [
          { path: '../../etc/passwd', offset: 0, len: badData.length },
          { path: 'notes/n1.crdtlog', offset: 0, len: goodData.length },
        ],
        dirs: [],
      };

      const result = await bridge.handleFrame({
        header,
        payload: new Uint8Array([...badData, ...goodData]),
      });

      expect(physicalFs.files.get('notes/n1.crdtlog')).toEqual(goodData);
      expect(physicalFs.files.has('../../etc/passwd')).toBe(false);
      expect(events.filter((e) => e.type === 'unsafe-path-rejected')).toEqual([
        {
          type: 'unsafe-path-rejected',
          direction: 'received',
          sdId: 'sd-a',
          path: '../../etc/passwd',
        },
      ]);
      const ack = result[0].header as AckHeader;
      expect(ack).toEqual({
        type: 'ack',
        sdId: 'sd-a',
        watermark: { activitySeq: 0, deletionSeq: 0 },
      });
    });

    it('traces a path-traversal attempt in a sync-batch dir via onEvent and skips just that dir', async () => {
      const events: SyncLinkEvent[] = [];
      const { bridge, physicalFs } = setup((event) => events.push(event));
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));
      events.length = 0;

      const header: SyncBatchHeader = {
        type: 'sync-batch',
        sdId: 'sd-a',
        files: [],
        dirs: ['../../etc', 'notes/n/attachments'],
      };

      const result = await bridge.handleFrame({ header, payload: new Uint8Array(0) });

      expect(physicalFs.dirs.has('notes/n/attachments')).toBe(true);
      expect(physicalFs.dirs.has('../../etc')).toBe(false);
      expect(events.filter((e) => e.type === 'unsafe-path-rejected')).toEqual([
        { type: 'unsafe-path-rejected', direction: 'received', sdId: 'sd-a', path: '../../etc' },
      ]);
      expect(result).toHaveLength(1);
    });
  });

  describe('ack', () => {
    it('throws ProtocolError if received before a handshake', async () => {
      const bridge = new SyncAgentBridge({
        instanceId: 'local-1',
        sds: new Map(),
        watermarks: makeRepo(),
        sentOffsets: makeSentOffsets(),
      });
      const header: AckHeader = {
        type: 'ack',
        sdId: 'sd-a',
        watermark: { activitySeq: 1, deletionSeq: 0 },
      };
      await expect(bridge.handleFrame({ header, payload: new Uint8Array(0) })).rejects.toThrow(
        ProtocolError
      );
    });

    it('records the ack in-memory and returns no reply frames', async () => {
      const bridge = new SyncAgentBridge({
        instanceId: 'local-1',
        sds: new Map(),
        watermarks: makeRepo(),
        sentOffsets: makeSentOffsets(),
      });
      await bridge.handleFrame(handshakeFrom('peer-1', []));
      const header: AckHeader = {
        type: 'ack',
        sdId: 'sd-a',
        watermark: { activitySeq: 3, deletionSeq: 1 },
      };

      const result = await bridge.handleFrame({ header, payload: new Uint8Array(0) });

      expect(result).toEqual([]);
      expect(bridge.getLastAck('sd-a')).toEqual({ activitySeq: 3, deletionSeq: 1 });
    });
  });

  describe('sync-request / sync-response', () => {
    function setup() {
      const physicalFs = new MemoryFs();
      const logicalFs = physicalFs;
      const sentOffsets = makeSentOffsets();
      const sds = new Map([['sd-a', { root: '', physicalFs, logicalFs }]]);
      const bridge = new SyncAgentBridge({
        instanceId: 'local-1',
        sds,
        watermarks: makeRepo(),
        sentOffsets,
      });
      return { physicalFs, logicalFs, sentOffsets, bridge };
    }

    it('throws ProtocolError if sent before a handshake', async () => {
      const { bridge } = setup();
      const header: SyncRequestHeader = { type: 'sync-request', sdId: 'sd-a' };
      await expect(bridge.handleFrame({ header, payload: new Uint8Array(0) })).rejects.toThrow(
        ProtocolError
      );
    });

    it('replies to sync-request with sync-response for a configured SD with nothing new to send', async () => {
      const { bridge } = setup();
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));
      const header: SyncRequestHeader = { type: 'sync-request', sdId: 'sd-a' };

      const result = await bridge.handleFrame({ header, payload: new Uint8Array(0) });

      expect(result).toEqual([
        { header: { type: 'sync-response', sdId: 'sd-a' }, payload: new Uint8Array(0) },
      ]);
    });

    it('throws UnknownSdError for sync-request on an unconfigured SD', async () => {
      const { bridge } = setup();
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));
      const header: SyncRequestHeader = { type: 'sync-request', sdId: 'sd-nope' };
      await expect(bridge.handleFrame({ header, payload: new Uint8Array(0) })).rejects.toThrow(
        UnknownSdError
      );
    });

    it('treats an inbound sync-response as a no-op', async () => {
      const { bridge } = setup();
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));
      const header: SyncResponseHeader = { type: 'sync-response', sdId: 'sd-a' };
      const result = await bridge.handleFrame({ header, payload: new Uint8Array(0) });
      expect(result).toEqual([]);
    });

    it('assembles a sync-batch of new activity-log bytes alongside the sync-response', async () => {
      const { physicalFs, bridge } = setup();
      const path = 'activity/profile1_instance1_1700000000000.log';
      await physicalFs.writeFile(path, textEncoder.encode('note|note-1|1\n'));
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));

      const header: SyncRequestHeader = { type: 'sync-request', sdId: 'sd-a' };
      const result = await bridge.handleFrame({ header, payload: new Uint8Array(0) });

      expect(result).toEqual([
        {
          header: {
            type: 'sync-batch',
            sdId: 'sd-a',
            files: [{ path, offset: 0, len: 14 }],
            dirs: [],
          },
          payload: textEncoder.encode('note|note-1|1\n'),
        },
        { header: { type: 'sync-response', sdId: 'sd-a' }, payload: new Uint8Array(0) },
      ]);
    });

    it('does not persist sent-offsets until the peer acks the batch', async () => {
      const { physicalFs, sentOffsets, bridge } = setup();
      const path = 'activity/profile1_instance1_1700000000000.log';
      await physicalFs.writeFile(path, textEncoder.encode('note|note-1|1\n'));
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));
      await bridge.handleFrame({
        header: { type: 'sync-request', sdId: 'sd-a' },
        payload: new Uint8Array(0),
      });

      expect(sentOffsets.getAllSentOffsets('peer-1', 'sd-a').size).toBe(0);

      const ackHeader: AckHeader = {
        type: 'ack',
        sdId: 'sd-a',
        watermark: { activitySeq: 1, deletionSeq: 0 },
      };
      await bridge.handleFrame({ header: ackHeader, payload: new Uint8Array(0) });

      expect(sentOffsets.getSentOffset('peer-1', 'sd-a', path)).toBe(14);
    });

    it('resends the same pending offer instead of rescanning when sync-request arrives again before an ack', async () => {
      const { physicalFs, bridge } = setup();
      const path = 'activity/profile1_instance1_1700000000000.log';
      await physicalFs.writeFile(path, textEncoder.encode('note|note-1|1\n'));
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));
      const header: SyncRequestHeader = { type: 'sync-request', sdId: 'sd-a' };

      const first = await bridge.handleFrame({ header, payload: new Uint8Array(0) });

      // More bytes arrive locally, but since the first offer is still unacked, a
      // second sync-request must resend the exact same offer, not a rescanned one.
      await physicalFs.appendFile(path, textEncoder.encode('note|note-1|2\n'));
      const second = await bridge.handleFrame({ header, payload: new Uint8Array(0) });

      expect(second).toEqual(first);
    });

    it('offers only the new tail once a prior batch has already been acked', async () => {
      const { physicalFs, bridge } = setup();
      const path = 'activity/profile1_instance1_1700000000000.log';
      await physicalFs.writeFile(path, textEncoder.encode('note|note-1|1\n'));
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));
      const header: SyncRequestHeader = { type: 'sync-request', sdId: 'sd-a' };

      await bridge.handleFrame({ header, payload: new Uint8Array(0) });
      await bridge.handleFrame({
        header: { type: 'ack', sdId: 'sd-a', watermark: { activitySeq: 1, deletionSeq: 0 } },
        payload: new Uint8Array(0),
      });

      await physicalFs.appendFile(path, textEncoder.encode('note|note-1|2\n'));
      const result = await bridge.handleFrame({ header, payload: new Uint8Array(0) });

      expect(result).toEqual([
        {
          header: {
            type: 'sync-batch',
            sdId: 'sd-a',
            files: [{ path, offset: 14, len: 14 }],
            dirs: [],
          },
          payload: textEncoder.encode('note|note-1|2\n'),
        },
        { header: { type: 'sync-response', sdId: 'sd-a' }, payload: new Uint8Array(0) },
      ]);
    });

    it('resolves a media-note activity entry to its attachment files and includes them in the sync-batch', async () => {
      const { physicalFs, bridge } = setup();
      const logPath = 'activity/profile1_instance1_1700000000000.log';
      const logBytes = textEncoder.encode('media-note|note-1|attach123\n');
      await physicalFs.writeFile(logPath, logBytes);

      const metaPath = 'notes/n/o/note-1/attachments/attach123.meta.json';
      const metaBytes = textEncoder.encode('{"filename":"photo.png"}');
      await physicalFs.writeFile(metaPath, metaBytes);

      const imagePath = 'notes/n/o/note-1/attachments/attach123.png';
      const imageBytes = textEncoder.encode('fake-png-bytes');
      await physicalFs.writeFile(imagePath, imageBytes);

      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));
      const header: SyncRequestHeader = { type: 'sync-request', sdId: 'sd-a' };
      const result = await bridge.handleFrame({ header, payload: new Uint8Array(0) });

      expect(result).toEqual([
        {
          header: {
            type: 'sync-batch',
            sdId: 'sd-a',
            files: [
              { path: logPath, offset: 0, len: logBytes.length },
              { path: metaPath, offset: 0, len: metaBytes.length },
              { path: imagePath, offset: 0, len: imageBytes.length },
            ],
            dirs: [],
          },
          payload: concatBytes(logBytes, metaBytes, imageBytes),
        },
        { header: { type: 'sync-response', sdId: 'sd-a' }, payload: new Uint8Array(0) },
      ]);
    });

    it('does not re-offer an attachment file already sent and acked', async () => {
      const { physicalFs, bridge } = setup();
      const logPath = 'activity/profile1_instance1_1700000000000.log';
      await physicalFs.writeFile(logPath, textEncoder.encode('media-note|note-1|attach123\n'));
      const metaPath = 'notes/n/o/note-1/attachments/attach123.meta.json';
      await physicalFs.writeFile(metaPath, textEncoder.encode('{"filename":"photo.png"}'));
      const imagePath = 'notes/n/o/note-1/attachments/attach123.png';
      await physicalFs.writeFile(imagePath, textEncoder.encode('fake-png-bytes'));

      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));
      const header: SyncRequestHeader = { type: 'sync-request', sdId: 'sd-a' };
      await bridge.handleFrame({ header, payload: new Uint8Array(0) });
      await bridge.handleFrame({
        header: { type: 'ack', sdId: 'sd-a', watermark: { activitySeq: 0, deletionSeq: 0 } },
        payload: new Uint8Array(0),
      });

      const result = await bridge.handleFrame({ header, payload: new Uint8Array(0) });

      expect(result).toEqual([
        { header: { type: 'sync-response', sdId: 'sd-a' }, payload: new Uint8Array(0) },
      ]);
    });
  });

  describe('diagnostic-request / diagnostic-response (gh#111 Phase 5)', () => {
    function setup(
      onDiagnosticRequest?: SyncAgentBridgeOptions['onDiagnosticRequest'],
      onEvent?: SyncAgentBridgeOptions['onEvent']
    ) {
      const physicalFs = new MemoryFs();
      const logicalFs = physicalFs;
      const sds = new Map([['sd-a', { root: '', physicalFs, logicalFs }]]);
      const bridge = new SyncAgentBridge({
        instanceId: 'local-1',
        sds,
        watermarks: makeRepo(),
        sentOffsets: makeSentOffsets(),
        onDiagnosticRequest,
        onEvent,
      });
      return { physicalFs, bridge };
    }

    it('throws ProtocolError if sent before a handshake', async () => {
      const { bridge } = setup();
      const header: DiagnosticRequestHeader = {
        type: 'diagnostic-request',
        sdId: 'sd-a',
        paths: [],
      };
      await expect(bridge.handleFrame({ header, payload: new Uint8Array(0) })).rejects.toThrow(
        ProtocolError
      );
    });

    it('throws UnknownSdError for an unconfigured SD', async () => {
      const { bridge } = setup();
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));
      const header: DiagnosticRequestHeader = {
        type: 'diagnostic-request',
        sdId: 'sd-nope',
        paths: [],
      };
      await expect(bridge.handleFrame({ header, payload: new Uint8Array(0) })).rejects.toThrow(
        UnknownSdError
      );
    });

    it('throws DiagnosticUnsupportedError when no onDiagnosticRequest callback is configured', async () => {
      const { bridge } = setup();
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));
      const header: DiagnosticRequestHeader = {
        type: 'diagnostic-request',
        sdId: 'sd-a',
        paths: [],
      };
      await expect(bridge.handleFrame({ header, payload: new Uint8Array(0) })).rejects.toThrow(
        DiagnosticUnsupportedError
      );
    });

    it("replies with the callback-supplied watermarks/crdtHealth and this side's physical bytes for every requested path it has", async () => {
      const { physicalFs, bridge } = setup((sdId) => {
        expect(sdId).toBe('sd-a');
        return Promise.resolve({
          watermarks: {
            sdId: 'sd-a',
            key: { state: 'unencrypted' },
            destinations: [
              { peerInstanceId: 'peer-1', activitySeq: 5, deletionSeq: 1, updatedAt: 9 },
            ],
          },
          crdtHealth: JSON.stringify({ ok: true }),
        });
      });
      await physicalFs.writeFile('notes/a.json', textEncoder.encode('content-a'));
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));

      const header: DiagnosticRequestHeader = {
        type: 'diagnostic-request',
        sdId: 'sd-a',
        // notes/missing.json isn't on this side at all -- must be silently skipped,
        // not errored, since the requester's own manifest already told it so.
        paths: ['notes/a.json', 'notes/missing.json'],
      };
      const result = await bridge.handleFrame({ header, payload: new Uint8Array(0) });

      expect(result).toHaveLength(1);
      const response = result[0].header as DiagnosticResponseHeader;
      expect(response.type).toBe('diagnostic-response');
      expect(response.sdId).toBe('sd-a');
      expect(response.crdtHealth).toBe(JSON.stringify({ ok: true }));
      expect(response.watermarks.destinations).toEqual([
        { peerInstanceId: 'peer-1', activitySeq: 5, deletionSeq: 1, updatedAt: 9 },
      ]);
      expect(response.files).toEqual([{ path: 'notes/a.json', len: 'content-a'.length }]);
      expect(result[0].payload).toEqual(textEncoder.encode('content-a'));
    });

    it('traces a path-traversal attempt via onEvent instead of silently dropping it like a merely-missing path (gh#111 code review: error handling -- an UnsafePathError must not fall into the same catch as "not found")', async () => {
      const events: SyncLinkEvent[] = [];
      const { physicalFs, bridge } = setup(
        () =>
          Promise.resolve({
            watermarks: { sdId: 'sd-a', key: { state: 'unencrypted' }, destinations: [] },
            crdtHealth: JSON.stringify({ ok: true }),
          }),
        (event) => events.push(event)
      );
      await physicalFs.writeFile('notes/a.json', textEncoder.encode('content-a'));
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));
      events.length = 0;

      const header: DiagnosticRequestHeader = {
        type: 'diagnostic-request',
        sdId: 'sd-a',
        paths: ['notes/a.json', '../../etc/passwd'],
      };
      const result = await bridge.handleFrame({ header, payload: new Uint8Array(0) });

      // The traversal attempt leaves a trace...
      expect(events).toEqual([
        {
          type: 'unsafe-path-rejected',
          direction: 'received',
          sdId: 'sd-a',
          path: '../../etc/passwd',
        },
      ]);
      // ...while the legitimate path alongside it is still served, matching this
      // handler's existing best-effort/skip-what's-wrong design for the rest of the list.
      const response = result[0].header as DiagnosticResponseHeader;
      expect(response.files).toEqual([{ path: 'notes/a.json', len: 'content-a'.length }]);
    });
  });

  describe('onEvent observability (C9)', () => {
    function setup(): {
      physicalFs: MemoryFs;
      bridge: SyncAgentBridge;
      events: SyncLinkEvent[];
    } {
      const physicalFs = new MemoryFs();
      const logicalFs = physicalFs;
      const sds = new Map([['sd-a', { root: '', physicalFs, logicalFs }]]);
      const events: SyncLinkEvent[] = [];
      const bridge = new SyncAgentBridge({
        instanceId: 'local-1',
        sds,
        watermarks: makeRepo(),
        sentOffsets: makeSentOffsets(),
        onEvent: (event) => events.push(event),
      });
      return { physicalFs, bridge, events };
    }

    it('emits a received-then-sent handshake pair, never the secret material (there is none to leak)', async () => {
      const { bridge, events } = setup();
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));

      expect(events).toEqual([
        { type: 'handshake', direction: 'received', sdIds: ['sd-a'], peerInstanceId: 'peer-1' },
        { type: 'handshake', direction: 'sent', sdIds: ['sd-a'] },
      ]);
    });

    it('emits a received sync-batch event with file/byte counts, then a sent ack event', async () => {
      const { bridge, events } = setup();
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));
      events.length = 0;

      const data = textEncoder.encode('hello crdt log');
      const header: SyncBatchHeader = {
        type: 'sync-batch',
        sdId: 'sd-a',
        files: [{ path: 'notes/n1.crdtlog', offset: 0, len: data.length }],
        dirs: [],
      };
      await bridge.handleFrame({ header, payload: data });

      expect(events).toEqual([
        { type: 'sync-batch', direction: 'received', sdId: 'sd-a', fileCount: 1, totalBytes: 14 },
        { type: 'ack', direction: 'sent', sdId: 'sd-a', activitySeq: 0, deletionSeq: 0 },
      ]);
    });

    it('emits a received ack event', async () => {
      const { bridge, events } = setup();
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));
      events.length = 0;

      await bridge.handleFrame({
        header: { type: 'ack', sdId: 'sd-a', watermark: { activitySeq: 3, deletionSeq: 1 } },
        payload: new Uint8Array(0),
      });

      expect(events).toEqual([
        { type: 'ack', direction: 'received', sdId: 'sd-a', activitySeq: 3, deletionSeq: 1 },
      ]);
    });

    it('emits a sent sync-batch event when a sync-request produces a fresh outbound batch', async () => {
      const { physicalFs, bridge, events } = setup();
      const path = 'activity/profile1_instance1_1700000000000.log';
      await physicalFs.writeFile(path, textEncoder.encode('note|note-1|1\n'));
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));
      events.length = 0;

      await bridge.handleFrame({
        header: { type: 'sync-request', sdId: 'sd-a' },
        payload: new Uint8Array(0),
      });

      expect(events).toEqual([
        { type: 'sync-batch', direction: 'sent', sdId: 'sd-a', fileCount: 1, totalBytes: 14 },
      ]);
    });

    it('emits a sent sync-batch event again on a resend of the same pending offer', async () => {
      const { physicalFs, bridge, events } = setup();
      const path = 'activity/profile1_instance1_1700000000000.log';
      await physicalFs.writeFile(path, textEncoder.encode('note|note-1|1\n'));
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));
      const header: SyncRequestHeader = { type: 'sync-request', sdId: 'sd-a' };
      await bridge.handleFrame({ header, payload: new Uint8Array(0) });
      events.length = 0;

      await bridge.handleFrame({ header, payload: new Uint8Array(0) });

      expect(events).toEqual([
        { type: 'sync-batch', direction: 'sent', sdId: 'sd-a', fileCount: 1, totalBytes: 14 },
      ]);
    });
  });

  describe('wholesale item-tree discovery (compaction-evicted or never-logged items)', () => {
    // A note/task/folder/project/virtual-folder's CRDT files are, today, only discovered
    // via a *currently live* activity-log entry naming that item. Activity-log compaction
    // (see `activity-logger.ts`'s `compactActivityLogContent`) evicts entries for items not
    // touched recently once a log exceeds its threshold, keeping only the most-recent
    // unique items — so an item's sole activity-log trace can be permanently gone while its
    // actual CRDT files still sit on disk untouched. These tests model exactly that
    // end state (files present, zero activity-log entries anywhere) to prove such items are
    // still discoverable and synced, not silently skipped.
    function setup() {
      const physicalFs = new MemoryFs();
      const logicalFs = physicalFs;
      const sentOffsets = makeSentOffsets();
      const sds = new Map([['sd-a', { root: '', physicalFs, logicalFs }]]);
      const bridge = new SyncAgentBridge({
        instanceId: 'local-1',
        sds,
        watermarks: makeRepo(),
        sentOffsets,
      });
      return { physicalFs, bridge };
    }

    it('offers a note CRDT log file with no activity-log entry anywhere (sharded item type)', async () => {
      const { physicalFs, bridge } = setup();
      const logPath = 'notes/a/b/abcdef0123456789/logs/profile1.instance1.1700000000000.crdtlog';
      await physicalFs.writeFile(logPath, textEncoder.encode('note crdt bytes'));
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));

      const result = await bridge.handleFrame({
        header: { type: 'sync-request', sdId: 'sd-a' },
        payload: new Uint8Array(0),
      });

      const batch = result.find((f) => (f.header as SyncBatchHeader).type === 'sync-batch');
      expect(batch).toBeDefined();
      const header = batch!.header as SyncBatchHeader;
      expect(header.files.map((f) => f.path)).toContain(logPath);
    });

    it('offers a virtual-folder CRDT log file with no activity-log entry anywhere (singleton item type)', async () => {
      const { physicalFs, bridge } = setup();
      const logPath = 'virtual-folders/logs/profile1.instance1.1700000000000.crdtlog';
      await physicalFs.writeFile(logPath, textEncoder.encode('vf crdt bytes'));
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));

      const result = await bridge.handleFrame({
        header: { type: 'sync-request', sdId: 'sd-a' },
        payload: new Uint8Array(0),
      });

      const batch = result.find((f) => (f.header as SyncBatchHeader).type === 'sync-batch');
      expect(batch).toBeDefined();
      const header = batch!.header as SyncBatchHeader;
      expect(header.files.map((f) => f.path)).toContain(logPath);
    });

    it('offers key-slot material (keys/KEYINFO + keys/{slotId}.slot) for an encrypted SD', async () => {
      // Per ADR/security/encryption-at-rest.md's Key Model: `keys/KEYINFO` and
      // `keys/{slotId}.slot` are plaintext (NCE1-exempt) and are how a peer learns of a
      // newly added/rotated unlock slot it didn't create itself. They are unrelated to
      // *this* peer's own ability to decrypt — `setupSyncAgent` always resolves this
      // side's content key out-of-band before a bridge/`sds` entry exists at all — so
      // this is a pure replication-completeness gap, not a decrypt-ordering one.
      const { physicalFs, bridge } = setup();
      await physicalFs.writeFile('keys/KEYINFO', textEncoder.encode('keyinfo bytes'));
      await physicalFs.writeFile(
        'keys/01ARZ3NDEKTSV4RRFFQ69G5FAV.slot',
        textEncoder.encode('wrapped key bytes')
      );
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));

      const result = await bridge.handleFrame({
        header: { type: 'sync-request', sdId: 'sd-a' },
        payload: new Uint8Array(0),
      });

      const batch = result.find((f) => (f.header as SyncBatchHeader).type === 'sync-batch');
      expect(batch).toBeDefined();
      const header = batch!.header as SyncBatchHeader;
      expect(header.files.map((f) => f.path)).toContain('keys/KEYINFO');
      expect(header.files.map((f) => f.path)).toContain('keys/01ARZ3NDEKTSV4RRFFQ69G5FAV.slot');
    });

    it('offers the SD root marker files (SD_ID, SD-TYPE, SD_VERSION)', async () => {
      // These live directly at the SD root, not under any of the scanned subdirectories
      // (notes/, tasks/, activity/, keys/, ...) — a fresh `--local` sync target that
      // never had them written locally needs them replicated too, or it is left without
      // a usable SD root (e.g. `link.ts`'s own `--root`-less `--sd-id` resolution reads
      // SD_ID from disk).
      const { physicalFs, bridge } = setup();
      await physicalFs.writeFile(
        'SD_ID',
        textEncoder.encode('11111111-1111-1111-1111-111111111111')
      );
      await physicalFs.writeFile('SD-TYPE', textEncoder.encode('dev'));
      await physicalFs.writeFile('SD_VERSION', textEncoder.encode('1'));
      await bridge.handleFrame(handshakeFrom('peer-1', ['sd-a']));

      const result = await bridge.handleFrame({
        header: { type: 'sync-request', sdId: 'sd-a' },
        payload: new Uint8Array(0),
      });

      const batch = result.find((f) => (f.header as SyncBatchHeader).type === 'sync-batch');
      expect(batch).toBeDefined();
      const header = batch!.header as SyncBatchHeader;
      expect(header.files.map((f) => f.path)).toContain('SD_ID');
      expect(header.files.map((f) => f.path)).toContain('SD-TYPE');
      expect(header.files.map((f) => f.path)).toContain('SD_VERSION');
    });
  });

  describe('empty leaf directory replication (gh#111)', () => {
    // `sd-structure.ts` eagerly creates empty `snapshots/`/`attachments/` directories for
    // every new note/task/project. The wire protocol has so far only ever discovered and
    // transferred *files* (`collectFiles` only records file paths; `assembleOutboundBatch`
    // bails out with `null` when `fileRefs` is empty), so a leaf directory with nothing in
    // it yet never reaches the peer — the receiver only ever creates a directory as a side
    // effect of `applyFileChunk` writing a file into it. These tests model exactly that:
    // an item directory tree with an empty leaf dir and no files anywhere under it.
    function makeBridge(instanceId: string, physicalFs: MemoryFs): SyncAgentBridge {
      return new SyncAgentBridge({
        instanceId,
        sds: new Map([['sd-a', { root: '', physicalFs, logicalFs: physicalFs }]]),
        watermarks: makeRepo(),
        sentOffsets: makeSentOffsets(),
      });
    }

    it('replicates an empty attachments/ directory to the peer after a sync-request/sync-batch round trip', async () => {
      const dirPath = 'notes/n/o/note-1/attachments';
      const senderFs = new MemoryFs();
      await senderFs.mkdir(dirPath);
      const senderBridge = makeBridge('sender-1', senderFs);
      await senderBridge.handleFrame(handshakeFrom('receiver-1', ['sd-a']));

      const receiverFs = new MemoryFs();
      const receiverBridge = makeBridge('receiver-1', receiverFs);
      await receiverBridge.handleFrame(handshakeFrom('sender-1', ['sd-a']));

      const senderReply = await senderBridge.handleFrame({
        header: { type: 'sync-request', sdId: 'sd-a' },
        payload: new Uint8Array(0),
      });
      const batchFrame = senderReply.find(
        (f) => (f.header as { type: string }).type === 'sync-batch'
      );
      expect(batchFrame).toBeDefined();

      await receiverBridge.handleFrame(batchFrame!);

      expect(await receiverFs.exists(dirPath)).toBe(true);
    });

    it('replicates an empty snapshots/ directory alongside an unrelated file in the same batch', async () => {
      const dirPath = 'notes/n/o/note-1/snapshots';
      const logPath = 'notes/a/b/other-note/logs/profile1.instance1.1700000000000.crdtlog';
      const senderFs = new MemoryFs();
      await senderFs.mkdir(dirPath);
      await senderFs.writeFile(logPath, textEncoder.encode('note crdt bytes'));
      const senderBridge = makeBridge('sender-1', senderFs);
      await senderBridge.handleFrame(handshakeFrom('receiver-1', ['sd-a']));

      const receiverFs = new MemoryFs();
      const receiverBridge = makeBridge('receiver-1', receiverFs);
      await receiverBridge.handleFrame(handshakeFrom('sender-1', ['sd-a']));

      const senderReply = await senderBridge.handleFrame({
        header: { type: 'sync-request', sdId: 'sd-a' },
        payload: new Uint8Array(0),
      });
      const batchFrame = senderReply.find(
        (f) => (f.header as { type: string }).type === 'sync-batch'
      );
      expect(batchFrame).toBeDefined();

      await receiverBridge.handleFrame(batchFrame!);

      expect(await receiverFs.exists(dirPath)).toBe(true);
      expect(await receiverFs.exists(logPath)).toBe(true);
    });
  });

  describe('malformed input', () => {
    it('throws for a header with an unknown type', async () => {
      const bridge = new SyncAgentBridge({
        instanceId: 'local-1',
        sds: new Map(),
        watermarks: makeRepo(),
        sentOffsets: makeSentOffsets(),
      });
      await expect(
        bridge.handleFrame({ header: { type: 'bogus' }, payload: new Uint8Array(0) })
      ).rejects.toThrow();
    });

    it('throws for a header with no type field', async () => {
      const bridge = new SyncAgentBridge({
        instanceId: 'local-1',
        sds: new Map(),
        watermarks: makeRepo(),
        sentOffsets: makeSentOffsets(),
      });
      await expect(
        bridge.handleFrame({ header: {}, payload: new Uint8Array(0) })
      ).rejects.toThrow();
    });
  });
});
