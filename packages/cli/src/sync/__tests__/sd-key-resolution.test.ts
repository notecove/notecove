import {
  resolveSdSecret,
  looksLikeRecoveryKey,
  SdSecretResolutionError,
  SD_PASSPHRASE_ENV,
  type SdKeyResolutionIo,
  type KeystoreProvider,
} from '../sd-key-resolution';

// 13 groups of 4 chars = 52 chars once hyphens are stripped — matches a real recovery
// key's shape (RECOVERY_KEY_BYTES=32 in sd-key-material.ts -> 52 Crockford base32 chars).
const RECOVERY_KEY_SHAPED = Array(13).fill('ABCD').join('-');

function makeIo(overrides: Partial<SdKeyResolutionIo> = {}): SdKeyResolutionIo {
  return {
    readStdinLine: jest.fn().mockResolvedValue(''),
    env: {},
    isTTY: false,
    promptHidden: jest.fn().mockResolvedValue(''),
    confirm: jest.fn().mockResolvedValue(false),
    ...overrides,
  };
}

function makeKeystore(overrides: Partial<KeystoreProvider> = {}): KeystoreProvider {
  return {
    name: 'Test Keystore',
    probe: jest.fn().mockResolvedValue(false),
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe('resolveSdSecret', () => {
  it('rejects --passphrase-stdin and --recovery-key-stdin together', async () => {
    const io = makeIo();
    await expect(
      resolveSdSecret('sd1', { passphraseStdin: true, recoveryKeyStdin: true }, io)
    ).rejects.toThrow(SdSecretResolutionError);
  });

  it('returns a secret stored in a running keystore without touching stdin', async () => {
    const io = makeIo({ readStdinLine: jest.fn().mockResolvedValue('from-stdin') });
    const keystore = makeKeystore({
      probe: jest.fn().mockResolvedValue(true),
      get: jest.fn().mockResolvedValue('from-keystore'),
    });
    const result = await resolveSdSecret('sd1', { passphraseStdin: true }, io, keystore);
    expect(result).toEqual({ secret: { passphrase: 'from-keystore' }, source: 'keystore' });
    expect(io.readStdinLine).not.toHaveBeenCalled();
  });

  it('falls through to stdin when the keystore probes as not running', async () => {
    const io = makeIo({ readStdinLine: jest.fn().mockResolvedValue('secret-value\n') });
    const keystore = makeKeystore({ probe: jest.fn().mockResolvedValue(false) });
    const result = await resolveSdSecret('sd1', { passphraseStdin: true }, io, keystore);
    expect(result).toEqual({ secret: { passphrase: 'secret-value' }, source: 'stdin-or-env' });
    expect(keystore.get).not.toHaveBeenCalled();
    expect(keystore.set).not.toHaveBeenCalled();
  });

  it('falls through to stdin when the keystore has nothing stored', async () => {
    const io = makeIo({ readStdinLine: jest.fn().mockResolvedValue('secret-value') });
    const keystore = makeKeystore({
      probe: jest.fn().mockResolvedValue(true),
      get: jest.fn().mockResolvedValue(null),
    });
    const result = await resolveSdSecret('sd1', { passphraseStdin: true }, io, keystore);
    expect(result).toEqual({ secret: { passphrase: 'secret-value' }, source: 'stdin-or-env' });
  });

  it('reads a recovery key from stdin when --recovery-key-stdin is set', async () => {
    const io = makeIo({ readStdinLine: jest.fn().mockResolvedValue('RK-1234') });
    const result = await resolveSdSecret('sd1', { recoveryKeyStdin: true }, io);
    expect(result).toEqual({ secret: { recoveryKey: 'RK-1234' }, source: 'stdin-or-env' });
  });

  it('throws when --passphrase-stdin yields an empty line', async () => {
    const io = makeIo({ readStdinLine: jest.fn().mockResolvedValue('   \n') });
    await expect(resolveSdSecret('sd1', { passphraseStdin: true }, io)).rejects.toThrow(
      SdSecretResolutionError
    );
  });

  it('falls through to the env var when no stdin flag is set', async () => {
    const io = makeIo({ env: { [SD_PASSPHRASE_ENV]: 'env-secret' } });
    const result = await resolveSdSecret('sd1', {}, io);
    expect(result).toEqual({ secret: { passphrase: 'env-secret' }, source: 'stdin-or-env' });
  });

  it('reads from a per-SD-specified env var instead of NOTECOVE_SD_PASSPHRASE when passphraseEnvVar is given', async () => {
    const io = makeIo({
      env: { [SD_PASSPHRASE_ENV]: 'wrong-sd-secret', SD1_PASSPHRASE: 'sd1-secret' },
    });
    const result = await resolveSdSecret('sd1', { passphraseEnvVar: 'SD1_PASSPHRASE' }, io);
    expect(result).toEqual({ secret: { passphrase: 'sd1-secret' }, source: 'stdin-or-env' });
  });

  it('falls through to a TTY prompt when passphraseEnvVar is given but that env var is unset', async () => {
    const io = makeIo({
      env: { [SD_PASSPHRASE_ENV]: 'wrong-sd-secret' },
      isTTY: true,
      promptHidden: jest.fn().mockResolvedValue('typed-secret'),
    });
    const result = await resolveSdSecret('sd1', { passphraseEnvVar: 'SD1_PASSPHRASE' }, io);
    expect(result).toEqual({ secret: { passphrase: 'typed-secret' }, source: 'prompt' });
  });

  it('falls through to a TTY prompt when nothing else resolves', async () => {
    const io = makeIo({ isTTY: true, promptHidden: jest.fn().mockResolvedValue('typed-secret') });
    const result = await resolveSdSecret('sd1', {}, io);
    expect(result).toEqual({ secret: { passphrase: 'typed-secret' }, source: 'prompt' });
  });

  it('returns null when nothing resolves and there is no TTY', async () => {
    const io = makeIo({ isTTY: false });
    const result = await resolveSdSecret('sd1', {}, io);
    expect(result).toBeNull();
  });

  it('returns null when the TTY prompt comes back empty', async () => {
    const io = makeIo({ isTTY: true, promptHidden: jest.fn().mockResolvedValue('') });
    const result = await resolveSdSecret('sd1', {}, io);
    expect(result).toBeNull();
  });

  it('offers to store a stdin-resolved secret when the keystore is running but empty, and stores it on yes', async () => {
    const io = makeIo({
      readStdinLine: jest.fn().mockResolvedValue('secret-value'),
      confirm: jest.fn().mockResolvedValue(true),
    });
    const keystore = makeKeystore({ probe: jest.fn().mockResolvedValue(true) });
    await resolveSdSecret('sd1', { passphraseStdin: true }, io, keystore);
    expect(io.confirm).toHaveBeenCalledTimes(1);
    expect(keystore.set).toHaveBeenCalledWith('sd1', 'secret-value');
  });

  it('does not store when the user declines the offer', async () => {
    const io = makeIo({
      readStdinLine: jest.fn().mockResolvedValue('secret-value'),
      confirm: jest.fn().mockResolvedValue(false),
    });
    const keystore = makeKeystore({ probe: jest.fn().mockResolvedValue(true) });
    await resolveSdSecret('sd1', { passphraseStdin: true }, io, keystore);
    expect(keystore.set).not.toHaveBeenCalled();
  });

  it('does not offer to store when no keystore is given', async () => {
    const io = makeIo({ readStdinLine: jest.fn().mockResolvedValue('secret-value') });
    await resolveSdSecret('sd1', { passphraseStdin: true }, io, null);
    expect(io.confirm).not.toHaveBeenCalled();
  });

  it('does not offer to store an env-sourced secret', async () => {
    const io = makeIo({ env: { [SD_PASSPHRASE_ENV]: 'env-secret' } });
    const keystore = makeKeystore({ probe: jest.fn().mockResolvedValue(true) });
    await resolveSdSecret('sd1', {}, io, keystore);
    expect(io.confirm).not.toHaveBeenCalled();
    expect(keystore.set).not.toHaveBeenCalled();
  });

  describe('shape-based classification', () => {
    it('classifies a keystore-retrieved value by shape, not by which flag is passed this run', async () => {
      const io = makeIo();
      const keystore = makeKeystore({
        probe: jest.fn().mockResolvedValue(true),
        get: jest.fn().mockResolvedValue(RECOVERY_KEY_SHAPED),
      });
      // No stdin flag at all this invocation — the keystore doesn't tag what it stored.
      const result = await resolveSdSecret('sd1', {}, io, keystore);
      expect(result).toEqual({ secret: { recoveryKey: RECOVERY_KEY_SHAPED }, source: 'keystore' });
    });

    it('classifies a non-recovery-key-shaped keystore value as a passphrase', async () => {
      const io = makeIo();
      const keystore = makeKeystore({
        probe: jest.fn().mockResolvedValue(true),
        get: jest.fn().mockResolvedValue('plain-old-passphrase'),
      });
      const result = await resolveSdSecret('sd1', {}, io, keystore);
      expect(result).toEqual({
        secret: { passphrase: 'plain-old-passphrase' },
        source: 'keystore',
      });
    });

    it('classifies an env-sourced value by shape', async () => {
      const io = makeIo({ env: { [SD_PASSPHRASE_ENV]: RECOVERY_KEY_SHAPED } });
      const result = await resolveSdSecret('sd1', {}, io);
      expect(result).toEqual({
        secret: { recoveryKey: RECOVERY_KEY_SHAPED },
        source: 'stdin-or-env',
      });
    });

    it('classifies a TTY-typed value by shape', async () => {
      const io = makeIo({
        isTTY: true,
        promptHidden: jest.fn().mockResolvedValue(RECOVERY_KEY_SHAPED),
      });
      const result = await resolveSdSecret('sd1', {}, io);
      expect(result).toEqual({ secret: { recoveryKey: RECOVERY_KEY_SHAPED }, source: 'prompt' });
    });

    it('--passphrase-stdin forces passphrase interpretation even when the value matches recovery-key shape', async () => {
      const io = makeIo({ readStdinLine: jest.fn().mockResolvedValue(RECOVERY_KEY_SHAPED) });
      const result = await resolveSdSecret('sd1', { passphraseStdin: true }, io);
      expect(result).toEqual({
        secret: { passphrase: RECOVERY_KEY_SHAPED },
        source: 'stdin-or-env',
      });
    });

    it('--recovery-key-stdin forces recovery-key interpretation even when the value does not match the shape', async () => {
      const io = makeIo({ readStdinLine: jest.fn().mockResolvedValue('short') });
      const result = await resolveSdSecret('sd1', { recoveryKeyStdin: true }, io);
      expect(result).toEqual({ secret: { recoveryKey: 'short' }, source: 'stdin-or-env' });
    });

    it('a forced flag overrides shape detection for a keystore-retrieved value too', async () => {
      const io = makeIo();
      const keystore = makeKeystore({
        probe: jest.fn().mockResolvedValue(true),
        get: jest.fn().mockResolvedValue(RECOVERY_KEY_SHAPED),
      });
      const result = await resolveSdSecret('sd1', { passphraseStdin: true }, io, keystore);
      expect(result).toEqual({ secret: { passphrase: RECOVERY_KEY_SHAPED }, source: 'keystore' });
    });
  });
});

describe('looksLikeRecoveryKey', () => {
  it('recognizes the hyphen-grouped 52-char shape', () => {
    expect(looksLikeRecoveryKey(RECOVERY_KEY_SHAPED)).toBe(true);
  });

  it('recognizes the same 52 chars without hyphens', () => {
    expect(looksLikeRecoveryKey(RECOVERY_KEY_SHAPED.replace(/-/g, ''))).toBe(true);
  });

  it('rejects a value that is too short', () => {
    expect(looksLikeRecoveryKey('ABCD-ABCD')).toBe(false);
  });

  it('rejects a value that is too long', () => {
    expect(looksLikeRecoveryKey(RECOVERY_KEY_SHAPED + 'A')).toBe(false);
  });

  it('rejects a value containing non-alphanumeric characters', () => {
    const withPunctuation = RECOVERY_KEY_SHAPED.slice(0, -1) + '!';
    expect(looksLikeRecoveryKey(withPunctuation)).toBe(false);
  });

  it('rejects an ordinary passphrase', () => {
    expect(looksLikeRecoveryKey('correct horse battery staple')).toBe(false);
  });

  it('rejects 52 alnum chars with a hyphen in the wrong position (not grouped by 4)', () => {
    const stripped = RECOVERY_KEY_SHAPED.replace(/-/g, '');
    const misplaced = stripped.slice(0, 5) + '-' + stripped.slice(5);
    expect(looksLikeRecoveryKey(misplaced)).toBe(false);
  });

  it('rejects hyphens grouped by a length other than 4', () => {
    const groupedByFive = Array(10).fill('ABCDE').join('-'); // 50 chars, groups of 5
    expect(looksLikeRecoveryKey(groupedByFive)).toBe(false);
  });

  it('rejects a passphrase that happens to contain a stray hyphen', () => {
    expect(looksLikeRecoveryKey('my-secret-passphrase-value-here')).toBe(false);
  });
});
