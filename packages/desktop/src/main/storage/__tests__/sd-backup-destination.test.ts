import { mkdtemp, rm, mkdir } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { resolveDefaultBackupParent, resolveBackupFolderName } from '../sd-backup-destination';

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

describe('resolveBackupFolderName', () => {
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

  it('derives the name from the old SD directory name plus the sdId disambiguator', async () => {
    const parent = await makeDir();
    const name = await resolveBackupFolderName(parent, 'NoteCove Data', 'sd-old-123');
    expect(name).toBe('NoteCove Data-backup-sd-old-123');
  });

  it('picks a further-disambiguated name when the exact computed name already exists', async () => {
    const parent = await makeDir();
    await mkdir(join(parent, 'NoteCove Data-backup-sd-old-123'));

    const name = await resolveBackupFolderName(parent, 'NoteCove Data', 'sd-old-123');
    expect(name).not.toBe('NoteCove Data-backup-sd-old-123');
    expect(name.startsWith('NoteCove Data-backup-sd-old-123')).toBe(true);
  });

  it('keeps disambiguating until it finds a free name', async () => {
    const parent = await makeDir();
    await mkdir(join(parent, 'NoteCove Data-backup-sd-old-123'));
    await mkdir(join(parent, 'NoteCove Data-backup-sd-old-123-2'));
    await mkdir(join(parent, 'NoteCove Data-backup-sd-old-123-3'));

    const name = await resolveBackupFolderName(parent, 'NoteCove Data', 'sd-old-123');
    expect(name).toBe('NoteCove Data-backup-sd-old-123-4');
    expect(await mkdir(join(parent, name)).then(() => true)).toBe(true);
  });

  it('never collides for two differently-located old SDs that happen to share a directory name', async () => {
    const parent = await makeDir();
    const name1 = await resolveBackupFolderName(parent, 'NoteCove Data', 'sd-aaa');
    await mkdir(join(parent, name1));
    const name2 = await resolveBackupFolderName(parent, 'NoteCove Data', 'sd-bbb');
    expect(name2).not.toBe(name1);
  });
});
