/**
 * ImportService image import into an encrypted SD (plan step 2.3): the imported image and
 * its metadata sidecar must be written through the encrypting adapter, while the
 * user-selected source image stays a plain file.
 */

import { mkdtemp, writeFile, rm, readdir, readFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { ImportService } from '../import-service';
import { createEncryptedSd, type EncryptedSdFixture } from '../../__tests__/helpers/encrypted-sd';
import { getSdFileSystem } from '../../storage/sd-file-system';

describe('ImportService.importImages into an encrypted SD', () => {
  let sd: EncryptedSdFixture;
  let srcDir: string;

  beforeEach(async () => {
    sd = await createEncryptedSd();
    srcDir = await mkdtemp(join(tmpdir(), 'nc-import-src-'));
  });

  afterEach(async () => {
    await sd.cleanup();
    await rm(srcDir, { recursive: true, force: true });
  });

  it('stores the image and sidecar encrypted and readable through the adapter', async () => {
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 9, 9, 9, 9, 1, 2, 3, 4]);
    await writeFile(join(srcDir, 'pic.png'), png);
    const database = {
      getStorageDir: jest.fn().mockResolvedValue({ id: 'sd-1', path: sd.root, name: 'Enc' }),
    };
    const service = new ImportService({} as never, database as never);
    const doc = {
      type: 'doc',
      content: [{ type: 'importImage', attrs: { src: 'pic.png', alt: 'a' } }],
    };

    const map: Map<string, { imageId: string; sdId: string }> = await (
      service as unknown as {
        importImages: (...a: unknown[]) => Promise<Map<string, { imageId: string; sdId: string }>>;
      }
    ).importImages(doc, join(srcDir, 'note.md'), 'sd-1', 'abnote');

    const entry = map.get('pic.png');
    expect(entry).toBeDefined();

    // Find the stored attachment on disk and verify it is ciphertext raw, plaintext via adapter.
    const attDir = join(sd.root, 'notes', 'a', 'b', 'abnote', 'attachments');
    const files = await readdir(attDir);
    const dataFile = files.find((f) => f.endsWith('.png'));
    const metaFile = files.find((f) => f.endsWith('.meta.json'));
    expect(dataFile).toBeDefined();
    expect(metaFile).toBeDefined();

    const raw = await readFile(join(attDir, dataFile!));
    expect(raw.includes(Buffer.from(png))).toBe(false);
    const viaAdapter = await getSdFileSystem().readFile(join(attDir, dataFile!));
    expect(Array.from(viaAdapter)).toEqual(Array.from(png));
    const meta = new TextDecoder().decode(
      await getSdFileSystem().readFile(join(attDir, metaFile!))
    );
    expect(JSON.parse(meta)).toMatchObject({ filename: 'pic.png' });
  });
});
