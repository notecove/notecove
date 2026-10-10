/**
 * Storage inspector on an encrypted SD (unlocked and locked), against real files.
 */
import { getSdFileSystem, getSdKeyRegistry } from '../../storage/sd-file-system';
import { createEncryptedSd, type EncryptedSdFixture } from '../../__tests__/helpers/encrypted-sd';
import { StorageInspectorService } from '../storage-inspector-service';
import { createRawAccess } from '../raw-access';
import { writeLogHeader, writeLogRecord } from '@notecove/shared';

const LOG = 'notes/ab/abnote/logs/inst_1.crdtlog';
const body = 'hello inspector '.repeat(20);

describe('StorageInspectorService on an encrypted SD', () => {
  let sd: EncryptedSdFixture;
  let svc: StorageInspectorService;

  beforeEach(async () => {
    sd = await createEncryptedSd();
    await sd.write(LOG, body);
    await sd.write('SD_VERSION', 'v');
    svc = new StorageInspectorService(getSdFileSystem(), createRawAccess(getSdKeyRegistry()));
  });
  afterEach(() => sd.cleanup());

  const find = (nodes: { name: string; children?: unknown[] }[], name: string): any =>
    nodes.find((n) => n.name === name);

  describe('unlocked', () => {
    it('shows plaintext content and logical size, plus the NCE1 layer', async () => {
      const info = await svc.readFileInfo(sd.root, LOG);

      expect(info.error).toBeUndefined();
      expect(new TextDecoder().decode(info.data)).toBe(body);
      expect(info.size).toBe(body.length);
      expect(info.encryption).toMatchObject({
        locked: false,
        version: 1,
        logicalSize: body.length,
        frameCount: 1,
        torn: false,
      });
      expect(info.encryption?.keyId).toMatch(/^[0-9a-f]{32}$/);
      expect(info.encryption?.physicalSize).toBeGreaterThan(body.length);
    });

    it('lists files with logical sizes and no locked flag', async () => {
      const tree = await svc.listSDContents(sd.root);
      expect(tree.error).toBeUndefined();
      const notes = find(tree.children, 'notes');
      expect(notes).toBeDefined();
      expect(JSON.stringify(tree)).not.toContain('"locked":true');
    });

    it('parses a decrypted crdtlog so the hex viewer sees the real format', async () => {
      const header = writeLogHeader();
      const rec = writeLogRecord(1699028345123, 1, new Uint8Array([1, 2, 3]));
      const log = new Uint8Array(header.length + rec.length);
      log.set(header);
      log.set(rec, header.length);
      await sd.write('notes/ab/abnote/logs/inst_2.crdtlog', log);

      const info = await svc.readFileInfo(sd.root, 'notes/ab/abnote/logs/inst_2.crdtlog');
      const parsed = svc.parseFile(info.data, info.type);

      expect(parsed.error).toBeUndefined();
      expect(parsed.crdtLog?.fields.length).toBeGreaterThan(0);
    });

    it('reports no encryption layer for plaintext-allowlisted files', async () => {
      const info = await svc.readFileInfo(sd.root, 'SD_VERSION');
      expect(info.encryption).toBeUndefined();
    });
  });

  describe('locked', () => {
    beforeEach(() => getSdKeyRegistry().lock(sd.root));

    it('still lists the tree, flagging files as locked with physical sizes', async () => {
      const tree = await svc.listSDContents(sd.root);
      expect(tree.error).toBeUndefined();
      const files: any[] = [];
      const walk = (ns: any[]): void =>
        ns.forEach((n) => (n.children ? walk(n.children) : files.push(n)));
      walk(tree.children);
      const log = files.find((f) => f.name === 'inst_1.crdtlog');
      expect(log).toBeDefined();
      expect(log.locked).toBe(true);
      expect(log.size).toBeGreaterThan(body.length); // ciphertext length
    });

    it('returns no content but exposes the NCE1 header, with a clear message', async () => {
      const info = await svc.readFileInfo(sd.root, LOG);
      expect(info.data.length).toBe(0);
      expect(info.error).toMatch(/locked/i);
      expect(info.encryption).toMatchObject({ locked: true, version: 1, frameCount: 1 });
      expect(info.encryption?.keyId).toMatch(/^[0-9a-f]{32}$/);
    });

    it('does not lock out plaintext-allowlisted files', async () => {
      const info = await svc.readFileInfo(sd.root, 'SD_VERSION');
      expect(info.error).toBeUndefined();
      expect(info.data.length).toBeGreaterThan(0);
    });
  });
});

describe('StorageInspectorService without raw access', () => {
  it('keeps the old behaviour for plain adapters', async () => {
    const fs = {
      exists: jest.fn().mockResolvedValue(true),
      stat: jest.fn().mockResolvedValue({ size: 3, mtimeMs: 1, isDirectory: false }),
      readFile: jest.fn().mockResolvedValue(new Uint8Array([1, 2, 3])),
      joinPath: (...p: string[]) => p.join('/'),
    };
    const svc = new StorageInspectorService(fs as never);
    const info = await svc.readFileInfo('/sd', 'SD_ID');
    expect(info.encryption).toBeUndefined();
    expect(info.size).toBe(3);
  });
});
