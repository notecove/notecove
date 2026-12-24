import { readContentFromPath } from '../content-source';
import { Readable } from 'stream';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';

describe('readContentFromPath', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'content-source-test-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('reads content from a file path', async () => {
    const file = path.join(tempDir, 'test.txt');
    await fs.writeFile(file, 'hello from file');

    expect(await readContentFromPath(file)).toBe('hello from file');
  });

  it('reads utf-8 content correctly', async () => {
    const file = path.join(tempDir, 'unicode.txt');
    await fs.writeFile(file, '# Hello\n\nContent with émojis 🎉', 'utf-8');

    expect(await readContentFromPath(file)).toBe('# Hello\n\nContent with émojis 🎉');
  });

  it('reads content from stdin when path is "-"', async () => {
    const mockStdin = Readable.from(['hello from stdin']);

    expect(await readContentFromPath('-', mockStdin)).toBe('hello from stdin');
  });

  it('reads empty content from stdin when stdin is empty', async () => {
    const mockStdin = Readable.from([]);

    expect(await readContentFromPath('-', mockStdin)).toBe('');
  });

  it('reads multi-chunk stdin content', async () => {
    const mockStdin = Readable.from(['chunk one\n', 'chunk two\n', 'chunk three']);

    expect(await readContentFromPath('-', mockStdin)).toBe('chunk one\nchunk two\nchunk three');
  });

  it('throws when file does not exist', async () => {
    await expect(readContentFromPath('/nonexistent/does-not-exist.txt')).rejects.toThrow();
  });
});
