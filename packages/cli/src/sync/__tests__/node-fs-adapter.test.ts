import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { NodeFileSystemAdapter } from '../node-fs-adapter';

describe('NodeFileSystemAdapter', () => {
  let dir: string;
  let adapter: NodeFileSystemAdapter;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nc-node-fs-adapter-'));
    adapter = new NodeFileSystemAdapter();
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('round-trips writeFile/readFile with raw bytes, no transformation', async () => {
    const bytes = new Uint8Array([0, 1, 2, 255, 254]);
    const filePath = path.join(dir, 'a.bin');
    await adapter.writeFile(filePath, bytes);
    expect(await adapter.readFile(filePath)).toEqual(bytes);
  });

  it('does not strip a leading byte from .yjson files (unlike admin-cli NodeFileSystemAdapter)', async () => {
    const bytes = new Uint8Array([0x01, 0xaa, 0xbb, 0xcc]);
    const filePath = path.join(dir, 'doc.yjson');
    await adapter.writeFile(filePath, bytes);
    expect(await adapter.readFile(filePath)).toEqual(bytes);
  });

  it('appendFile appends raw bytes', async () => {
    const filePath = path.join(dir, 'a.bin');
    await adapter.writeFile(filePath, new Uint8Array([1, 2]));
    await adapter.appendFile(filePath, new Uint8Array([3, 4]));
    expect(await adapter.readFile(filePath)).toEqual(new Uint8Array([1, 2, 3, 4]));
  });

  it('readFileRange reads a physical byte range and reports total size', async () => {
    const filePath = path.join(dir, 'a.bin');
    await adapter.writeFile(filePath, new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]));
    const result = await adapter.readFileRange(filePath, 2, 5);
    expect(result.data).toEqual(new Uint8Array([2, 3, 4]));
    expect(result.totalSize).toBe(10);
  });

  it('readFileRange clamps end past the file size', async () => {
    const filePath = path.join(dir, 'a.bin');
    await adapter.writeFile(filePath, new Uint8Array([0, 1, 2]));
    const result = await adapter.readFileRange(filePath, 1, 100);
    expect(result.data).toEqual(new Uint8Array([1, 2]));
  });

  it('exists() reflects presence/absence', async () => {
    const filePath = path.join(dir, 'a.bin');
    expect(await adapter.exists(filePath)).toBe(false);
    await adapter.writeFile(filePath, new Uint8Array([1]));
    expect(await adapter.exists(filePath)).toBe(true);
  });

  it('mkdir creates nested directories', async () => {
    const nested = path.join(dir, 'a', 'b', 'c');
    await adapter.mkdir(nested);
    expect(await adapter.exists(nested)).toBe(true);
  });

  it('listFiles lists entries, returning [] for a missing directory', async () => {
    const sub = path.join(dir, 'sub');
    await adapter.mkdir(sub);
    await adapter.writeFile(path.join(sub, 'x.txt'), new Uint8Array([1]));
    await adapter.writeFile(path.join(sub, 'y.txt'), new Uint8Array([2]));
    const names = (await adapter.listFiles(sub)).sort();
    expect(names).toEqual(['x.txt', 'y.txt']);
    expect(await adapter.listFiles(path.join(dir, 'missing'))).toEqual([]);
  });

  it('stat reports size and isDirectory', async () => {
    const filePath = path.join(dir, 'a.bin');
    await adapter.writeFile(filePath, new Uint8Array([1, 2, 3]));
    const fileStat = await adapter.stat(filePath);
    expect(fileStat.size).toBe(3);
    expect(fileStat.isDirectory).toBe(false);
    const dirStat = await adapter.stat(dir);
    expect(dirStat.isDirectory).toBe(true);
  });

  it('rename moves a file', async () => {
    const from = path.join(dir, 'a.bin');
    const to = path.join(dir, 'b.bin');
    await adapter.writeFile(from, new Uint8Array([9]));
    await adapter.rename(from, to);
    expect(await adapter.exists(from)).toBe(false);
    expect(await adapter.readFile(to)).toEqual(new Uint8Array([9]));
  });

  it('deleteFile removes a file', async () => {
    const filePath = path.join(dir, 'a.bin');
    await adapter.writeFile(filePath, new Uint8Array([1]));
    await adapter.deleteFile(filePath);
    expect(await adapter.exists(filePath)).toBe(false);
  });

  it('joinPath/basename match node:path semantics', () => {
    expect(adapter.joinPath('a', 'b', 'c.txt')).toBe(path.join('a', 'b', 'c.txt'));
    expect(adapter.basename('/a/b/c.txt')).toBe('c.txt');
  });
});
