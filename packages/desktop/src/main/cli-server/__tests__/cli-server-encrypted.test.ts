/**
 * CLI server attachment helpers against an encrypted SD (plan step 2.3): raw fs reads would
 * see ciphertext (so the sidecar JSON fails to parse and attachments vanish).
 */

import { scanDiskAttachments, resolveMediaImage } from '../cli-server';
import { createEncryptedSd, type EncryptedSdFixture } from '../../__tests__/helpers/encrypted-sd';

describe('cli-server attachment helpers on an encrypted SD', () => {
  let sd: EncryptedSdFixture;

  beforeEach(async () => {
    sd = await createEncryptedSd();
  });

  afterEach(async () => {
    await sd.cleanup();
  });

  it('scanDiskAttachments reads filename/mimeType from the encrypted sidecar', async () => {
    const dir = 'notes/a/b/abnote/attachments';
    await sd.write(`${dir}/att1.pdf`, 'pdf-bytes');
    await sd.write(
      `${dir}/att1.meta.json`,
      JSON.stringify({ filename: 'report.pdf', mimeType: 'application/pdf' })
    );

    const found = await scanDiskAttachments(sd.root, 'note', 'abnote');

    expect(found).toEqual([
      { attachmentId: 'att1', filename: 'report.pdf', mimeType: 'application/pdf' },
    ]);
  });

  it('resolveMediaImage decrypts sidecar and image data', async () => {
    const dir = 'notes/a/b/abnote/attachments';
    const imageBytes = new Uint8Array([1, 2, 3, 4, 5]);
    await sd.write(`${dir}/1.png`, imageBytes);
    await sd.write(
      `${dir}/1.meta.json`,
      JSON.stringify({ filename: 'pic.png', mimeType: 'image/png' })
    );
    const logger = { error: jest.fn() } as never;

    const img = await resolveMediaImage(sd.root, 'notes_abnote_1', logger);

    expect(img).not.toBeNull();
    expect(Array.from(img!.data)).toEqual(Array.from(imageBytes));
    expect(img!.mimeType).toBe('image/png');
  });
});
