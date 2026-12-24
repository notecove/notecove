/**
 * @jest-environment node
 */
import { join } from 'path';
import { serveFileRange } from '../ranged-file-response';
import { createEncryptedSd, type EncryptedSdFixture } from '../../__tests__/helpers/encrypted-sd';

const SIZE = 64 * 1024 * 5 + 777;
const video = (): Uint8Array => {
  const d = new Uint8Array(SIZE);
  for (let i = 0; i < d.length; i++) d[i] = (i * 13 + 5) & 0xff;
  return d;
};
const bytes = async (r: Response): Promise<Uint8Array> => new Uint8Array(await r.arrayBuffer());

describe('serveFileRange over an encrypted SD', () => {
  let sd: EncryptedSdFixture;
  let file: string;
  const data = video();

  beforeEach(async () => {
    sd = await createEncryptedSd();
    await sd.write('media/v.mp4', data);
    file = join(sd.root, 'media/v.mp4');
  });
  afterEach(() => sd.cleanup());

  it('serves a 206 with plaintext bytes and a plaintext Content-Range', async () => {
    const res = await serveFileRange(file, 'bytes=70000-70099', 'video/mp4');

    expect(res.status).toBe(206);
    expect(res.headers.get('Content-Range')).toBe(`bytes 70000-70099/${SIZE}`);
    expect(res.headers.get('Content-Length')).toBe('100');
    expect(res.headers.get('Accept-Ranges')).toBe('bytes');
    expect(Array.from(await bytes(res))).toEqual(Array.from(data.subarray(70000, 70100)));
  });

  it('serves the whole file (all frames, streamed) when no Range is sent', async () => {
    const res = await serveFileRange(file, null, 'video/mp4');

    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Length')).toBe(String(SIZE));
    expect(Buffer.from(await bytes(res)).equals(Buffer.from(data))).toBe(true);
  });

  it('handles open-ended and suffix ranges', async () => {
    const open = await serveFileRange(file, `bytes=${SIZE - 50}-`, 'video/mp4');
    expect(open.status).toBe(206);
    expect(open.headers.get('Content-Range')).toBe(`bytes ${SIZE - 50}-${SIZE - 1}/${SIZE}`);
    expect(Array.from(await bytes(open))).toEqual(Array.from(data.subarray(SIZE - 50)));

    const suffix = await serveFileRange(file, 'bytes=-20', 'video/mp4');
    expect(Array.from(await bytes(suffix))).toEqual(Array.from(data.subarray(SIZE - 20)));
  });

  it('clamps an end past EOF and answers 416 for a start past EOF', async () => {
    const clamped = await serveFileRange(file, `bytes=${SIZE - 5}-${SIZE + 1000}`, 'video/mp4');
    expect(clamped.headers.get('Content-Range')).toBe(`bytes ${SIZE - 5}-${SIZE - 1}/${SIZE}`);

    const bad = await serveFileRange(file, `bytes=${SIZE + 10}-${SIZE + 20}`, 'video/mp4');
    expect(bad.status).toBe(416);
    expect(bad.headers.get('Content-Range')).toBe(`bytes */${SIZE}`);
  });

  it('answers 404 for a missing file', async () => {
    const res = await serveFileRange(join(sd.root, 'media/nope.mp4'), null, 'video/mp4');
    expect(res.status).toBe(404);
  });

  it('answers 423 when the SD is locked', async () => {
    const { getSdKeyRegistry } = await import('../sd-file-system');
    getSdKeyRegistry().lock(sd.root);
    const res = await serveFileRange(file, 'bytes=0-9', 'video/mp4');
    expect(res.status).toBe(423);
  });
});

describe('serveFileRange over a plain directory', () => {
  it('serves ranges from an unencrypted file', async () => {
    const { mkdtemp, writeFile, rm } = await import('fs/promises');
    const { tmpdir } = await import('os');
    const dir = await mkdtemp(join(tmpdir(), 'nc-plain-'));
    try {
      await writeFile(join(dir, 'v.mp4'), Buffer.from('0123456789'));
      const res = await serveFileRange(join(dir, 'v.mp4'), 'bytes=2-5', 'video/mp4');
      expect(res.status).toBe(206);
      expect(Buffer.from(await bytes(res)).toString()).toBe('2345');
      expect(res.headers.get('Content-Range')).toBe('bytes 2-5/10');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
