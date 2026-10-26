import {
  MacKeychainProvider,
  LinuxSecretServiceProvider,
  detectKeystoreProvider,
  type ExecFn,
  type ExecResult,
} from '../keystore-providers';

function fakeExec(impl: (command: string, args: string[], stdin?: string) => ExecResult): {
  exec: ExecFn;
  calls: { command: string; args: string[]; stdin?: string }[];
} {
  const calls: { command: string; args: string[]; stdin?: string }[] = [];
  const exec: ExecFn = (command, args, stdin) => {
    calls.push({ command, args, stdin });
    return Promise.resolve(impl(command, args, stdin));
  };
  return { exec, calls };
}

describe('MacKeychainProvider', () => {
  it('probes false off-platform even if exec would succeed', async () => {
    const { exec } = fakeExec(() => ({ stdout: '', code: 0 }));
    const provider = new MacKeychainProvider(exec, 'linux');
    expect(await provider.probe()).toBe(false);
  });

  it('probes true on darwin when the security CLI succeeds', async () => {
    const { exec } = fakeExec(() => ({ stdout: 'login.keychain', code: 0 }));
    const provider = new MacKeychainProvider(exec, 'darwin');
    expect(await provider.probe()).toBe(true);
  });

  it('get() returns null when the item is not found', async () => {
    const { exec } = fakeExec(() => ({ stdout: '', code: 1 }));
    const provider = new MacKeychainProvider(exec, 'darwin');
    expect(await provider.get('sd1')).toBeNull();
  });

  it('get() returns the trimmed stored value', async () => {
    const { exec } = fakeExec(() => ({ stdout: 'my-secret\n', code: 0 }));
    const provider = new MacKeychainProvider(exec, 'darwin');
    expect(await provider.get('sd1')).toBe('my-secret');
  });

  it('set() calls security add-generic-password with the service scoped to the sdId', async () => {
    const { exec, calls } = fakeExec(() => ({ stdout: '', code: 0 }));
    const provider = new MacKeychainProvider(exec, 'darwin');
    await provider.set('sd1', 'my-secret');
    expect(calls).toHaveLength(1);
    expect(calls[0].command).toBe('security');
    expect(calls[0].args).toContain('notecove-sd-sd1');
    expect(calls[0].args).toContain('my-secret');
  });
});

describe('LinuxSecretServiceProvider', () => {
  it('probes false off-platform', async () => {
    const { exec } = fakeExec(() => ({ stdout: '', code: 0 }));
    const provider = new LinuxSecretServiceProvider(exec, 'darwin');
    expect(await provider.probe()).toBe(false);
  });

  it('probes true on linux when secret-tool is reachable (found or not-found are both "running")', async () => {
    const { exec } = fakeExec(() => ({ stdout: '', code: 1 }));
    const provider = new LinuxSecretServiceProvider(exec, 'linux');
    expect(await provider.probe()).toBe(true);
  });

  it('probes false on linux when secret-tool is missing or has no D-Bus session', async () => {
    const { exec } = fakeExec(() => ({ stdout: '', code: 127 }));
    const provider = new LinuxSecretServiceProvider(exec, 'linux');
    expect(await provider.probe()).toBe(false);
  });

  it('get() returns the stored value scoped by sdId attribute', async () => {
    const { exec, calls } = fakeExec(() => ({ stdout: 'stored-secret', code: 0 }));
    const provider = new LinuxSecretServiceProvider(exec, 'linux');
    expect(await provider.get('sd1')).toBe('stored-secret');
    expect(calls[0].args).toContain('sd1');
  });

  it('set() passes the secret via stdin, not argv', async () => {
    const { exec, calls } = fakeExec(() => ({ stdout: '', code: 0 }));
    const provider = new LinuxSecretServiceProvider(exec, 'linux');
    await provider.set('sd1', 'my-secret');
    expect(calls[0].stdin).toBe('my-secret');
    expect(calls[0].args.join(' ')).not.toContain('my-secret');
  });
});

describe('detectKeystoreProvider', () => {
  it('returns a MacKeychainProvider on darwin', () => {
    const { exec } = fakeExec(() => ({ stdout: '', code: 0 }));
    expect(detectKeystoreProvider(exec, 'darwin')).toBeInstanceOf(MacKeychainProvider);
  });

  it('returns a LinuxSecretServiceProvider on linux', () => {
    const { exec } = fakeExec(() => ({ stdout: '', code: 0 }));
    expect(detectKeystoreProvider(exec, 'linux')).toBeInstanceOf(LinuxSecretServiceProvider);
  });

  it('returns null on other platforms', () => {
    const { exec } = fakeExec(() => ({ stdout: '', code: 0 }));
    expect(detectKeystoreProvider(exec, 'win32')).toBeNull();
  });
});
