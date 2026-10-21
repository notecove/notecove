import { mkdtemp, rm, mkdir } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { resolveDefaultBackupParent } from '../sd-backup-destination';

describe('resolveDefaultBackupParent', () => {
  const roots: string[] = [];

  const makeDir = async (): Promise<string> => {
    const dir = await mkdtemp(join(tmpdir(), 'nc-sdbackupdest-'));
    roots.push(dir);
    return dir;
  };

  afterEach(async () => {
    for (const r of roots.splice(0)) {
      await rm(r, { recursive: true, force: true });
    }
  });

  it('returns the Downloads path when it exists', async () => {
    const parent = await makeDir();
    const downloads = join(parent, 'Downloads');
    const documents = join(parent, 'Documents');
    await mkdir(downloads);
    await mkdir(documents);

    const result = await resolveDefaultBackupParent(downloads, documents);
    expect(result).toBe(downloads);
  });

  it('falls back to the Documents path when Downloads does not exist', async () => {
    const parent = await makeDir();
    const downloads = join(parent, 'Downloads');
    const documents = join(parent, 'Documents');
    await mkdir(documents);

    const result = await resolveDefaultBackupParent(downloads, documents);
    expect(result).toBe(documents);
  });

  it('returns the Documents path even if neither exists (last resort)', async () => {
    const parent = await makeDir();
    const downloads = join(parent, 'Downloads');
    const documents = join(parent, 'Documents');

    const result = await resolveDefaultBackupParent(downloads, documents);
    expect(result).toBe(documents);
  });
});
