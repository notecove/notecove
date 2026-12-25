import {
  parseOpenSshVersion,
  isBelowPqKexVersion,
  checkSshPqKexWarning,
} from '../ssh-pq-kex-warning.js';

describe('parseOpenSshVersion', () => {
  it('parses a typical macOS/Linux OpenSSH -V string', () => {
    expect(parseOpenSshVersion('OpenSSH_9.9p1, OpenSSL 3.2.1 30 Jan 2024')).toEqual({
      major: 9,
      minor: 9,
    });
  });

  it('parses a version with no trailing build/library info', () => {
    expect(parseOpenSshVersion('OpenSSH_8.1')).toEqual({ major: 8, minor: 1 });
  });

  it('returns null for a non-OpenSSH client', () => {
    expect(parseOpenSshVersion('Some other SSH client 1.0')).toBeNull();
  });

  it('returns null for empty output', () => {
    expect(parseOpenSshVersion('')).toBeNull();
  });
});

describe('isBelowPqKexVersion', () => {
  it('is true for a version older than 9.9 in the same major', () => {
    expect(isBelowPqKexVersion({ major: 9, minor: 0 })).toBe(true);
  });

  it('is true for an older major version regardless of minor', () => {
    expect(isBelowPqKexVersion({ major: 8, minor: 9 })).toBe(true);
  });

  it('is false for exactly 9.9', () => {
    expect(isBelowPqKexVersion({ major: 9, minor: 9 })).toBe(false);
  });

  it('is false for a newer version', () => {
    expect(isBelowPqKexVersion({ major: 10, minor: 5 })).toBe(false);
  });
});

describe('checkSshPqKexWarning', () => {
  it('returns a warning mentioning the detected version when ssh predates 9.9', async () => {
    const exec = jest
      .fn()
      .mockResolvedValue({ stdout: '', stderr: 'OpenSSH_9.0p1, OpenSSL 3.0.2\n' });
    const warning = await checkSshPqKexWarning('ssh', exec);
    expect(warning).toBeDefined();
    expect(warning).toContain('9.0');
    expect(warning).toContain('9.9');
  });

  it('returns undefined when ssh is 9.9 or newer', async () => {
    const exec = jest
      .fn()
      .mockResolvedValue({ stdout: '', stderr: 'OpenSSH_9.9p1, OpenSSL 3.2.1\n' });
    const warning = await checkSshPqKexWarning('ssh', exec);
    expect(warning).toBeUndefined();
  });

  it('returns undefined when the version string is unparseable', async () => {
    const exec = jest.fn().mockResolvedValue({ stdout: '', stderr: 'not an ssh client\n' });
    const warning = await checkSshPqKexWarning('ssh', exec);
    expect(warning).toBeUndefined();
  });

  it('returns undefined (never throws) when exec itself fails', async () => {
    const exec = jest.fn().mockRejectedValue(new Error('ENOENT: ssh not found'));
    await expect(checkSshPqKexWarning('ssh', exec)).resolves.toBeUndefined();
  });

  it('passes through the given ssh command override to exec', async () => {
    const exec = jest.fn().mockResolvedValue({ stdout: '', stderr: 'OpenSSH_9.9p1\n' });
    await checkSshPqKexWarning('/custom/ssh', exec);
    expect(exec).toHaveBeenCalledWith('/custom/ssh', ['-V']);
  });
});
