import { Readable } from 'stream';
import { mkdtemp, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { resolveSecret } from '../secret-input';

// POSIX permission bits don't exist on Windows (the check is skipped there), so skip there
const itPosix = process.platform === 'win32' ? it.skip : it;

describe('resolveSecret', () => {
  const base = { label: 'passphrase', env: {} as Record<string, string | undefined> };

  it('reads from a file and trims surrounding whitespace', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'nc-secret-'));
    const f = join(dir, 'p.txt');
    await writeFile(f, '  hunter22 \n');
    expect(await resolveSecret({ ...base, file: f })).toBe('hunter22');
  });

  it('reads from stdin when the file is "-"', async () => {
    const stdin = Readable.from(['abc', 'def\n']);
    expect(await resolveSecret({ ...base, file: '-', stdin })).toBe('abcdef');
  });

  it('falls back to the environment variable', async () => {
    expect(await resolveSecret({ ...base, envVar: 'NC_PASS', env: { NC_PASS: 'from-env' } })).toBe(
      'from-env'
    );
  });

  it('prefers the file over the environment', async () => {
    const stdin = Readable.from(['file-value\n']);
    expect(
      await resolveSecret({
        ...base,
        file: '-',
        stdin,
        envVar: 'NC_PASS',
        env: { NC_PASS: 'from-env' },
      })
    ).toBe('file-value');
  });

  it('prompts when interactive, asking twice when confirming', async () => {
    const prompt = jest.fn().mockResolvedValueOnce('secret-1').mockResolvedValueOnce('secret-1');
    expect(await resolveSecret({ ...base, interactive: true, prompt, confirm: true })).toBe(
      'secret-1'
    );
    expect(prompt).toHaveBeenCalledTimes(2);
  });

  it('rejects when the confirmation differs', async () => {
    const prompt = jest.fn().mockResolvedValueOnce('a').mockResolvedValueOnce('b');
    await expect(
      resolveSecret({ ...base, interactive: true, prompt, confirm: true })
    ).rejects.toThrow(/do not match/i);
  });

  it('fails when nothing is available and the session is not interactive', async () => {
    await expect(resolveSecret({ ...base, envVar: 'NC_PASS' })).rejects.toThrow(
      /no passphrase provided.*--passphrase-file.*NC_PASS/is
    );
  });

  it('rejects an empty secret', async () => {
    await expect(
      resolveSecret({ ...base, envVar: 'NC_PASS', env: { NC_PASS: '' } })
    ).rejects.toThrow(/no passphrase/i);
  });

  itPosix('warns on stderr when the secret file is readable by the group or others', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'nc-secret-'));
    const f = join(dir, 'p.txt');
    await writeFile(f, 'hunter22\n', { mode: 0o644 });
    const stderrSpy = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);

    try {
      expect(await resolveSecret({ ...base, file: f })).toBe('hunter22');
      expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining(f));
    } finally {
      stderrSpy.mockRestore();
    }
  });

  it('does not warn when the secret file is only readable by its owner', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'nc-secret-'));
    const f = join(dir, 'p.txt');
    await writeFile(f, 'hunter22\n', { mode: 0o600 });
    const stderrSpy = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);

    try {
      expect(await resolveSecret({ ...base, file: f })).toBe('hunter22');
      expect(stderrSpy).not.toHaveBeenCalled();
    } finally {
      stderrSpy.mockRestore();
    }
  });
});
