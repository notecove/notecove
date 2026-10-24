/**
 * Standalone SD secret resolution for sync-agent / notecove link --ssh.
 *
 * Reuses admin-cli's resolution pattern (stdin/env/TTY, never argv) rather than the
 * Electron-bound SdKeyService/KeySource, which has zero implementations and depends on
 * the desktop main process's `safeStorage`. Adds a native-keystore-first step ahead of
 * that pattern: a running Secret Service (Linux) or Keychain (macOS) is tried before the
 * stdin/env/TTY fallback chain, and a secret resolved via that fallback chain can
 * optionally be stored in the keystore for next restart.
 */

import type { UnlockSecret } from '@notecove/shared/crypto/sd-key-material';

export const SD_PASSPHRASE_ENV = 'NOTECOVE_SD_PASSPHRASE';

export class SdSecretResolutionError extends Error {}

export interface SdSecretOptions {
  /**
   * Read a secret from stdin (one line, trimmed of a trailing newline) and force it to
   * be interpreted as a passphrase, bypassing shape detection. Only needed for the rare
   * case where an actual passphrase happens to match a recovery key's shape.
   */
  passphraseStdin?: boolean;
  /** Read a secret from stdin and force it to be interpreted as a recovery key. */
  recoveryKeyStdin?: boolean;
  /**
   * Env var to check instead of the fixed `NOTECOVE_SD_PASSPHRASE` — needed when one
   * process unlocks multiple SDs with different secrets (`notecove link --config`,
   * Phase I), where a single fixed env var name can't carry more than one SD's secret.
   */
  passphraseEnvVar?: string;
}

/**
 * A recovery key is exactly 32 bytes of Crockford base32 (see `RECOVERY_KEY_BYTES` in
 * sd-key-material.ts) — 52 characters, formatted (`formatRecoveryKey`) as 13
 * hyphen-separated groups of 4. Hyphens are themselves a signal, not noise to discard:
 * a passphrase landing on exactly 52 alphanumeric characters is already unlikely, and
 * one that also happens to have hyphens sitting at those exact 4-char boundaries is far
 * more unlikely still — far more likely someone copy-pasted an actual recovery key. So
 * we only strip hyphens that are grouped correctly; stray/misplaced hyphens count
 * against the recovery-key match rather than being silently discarded.
 * `passphraseStdin` is the escape hatch for the rare genuine collision.
 */
const RECOVERY_KEY_GROUPED = /^[0-9a-z]{4}(-[0-9a-z]{4}){12}$/i;
const RECOVERY_KEY_UNGROUPED = /^[0-9a-z]{52}$/i;

export function looksLikeRecoveryKey(raw: string): boolean {
  const trimmed = raw.trim();
  return RECOVERY_KEY_UNGROUPED.test(trimmed) || RECOVERY_KEY_GROUPED.test(trimmed);
}

/**
 * I/O primitives abstracted for testability. No implementation here touches real
 * stdin/TTY/env directly — callers wire up a concrete implementation (see
 * `createProcessSdKeyResolutionIo`, added alongside the sync-agent CLI entry point).
 */
export interface SdKeyResolutionIo {
  readStdinLine(): Promise<string>;
  readonly env: Record<string, string | undefined>;
  readonly isTTY: boolean;
  promptHidden(message: string): Promise<string>;
  confirm(message: string): Promise<boolean>;
}

/** A native OS secret store that may or may not be running/available right now. */
export interface KeystoreProvider {
  readonly name: string;
  /** Whether this provider's backing service is actually detected running. */
  probe(): Promise<boolean>;
  get(sdId: string): Promise<string | null>;
  set(sdId: string, secret: string): Promise<void>;
}

type ForcedKind = 'passphrase' | 'recoveryKey' | undefined;

/** Which of `resolveSdSecret`'s three resolution steps produced the secret. Used by the
 *  `notecove link --status` surface to report *where* a secret came from without ever
 *  reporting the secret itself. */
export type SdSecretSource = 'keystore' | 'stdin-or-env' | 'prompt';

export interface ResolvedSdSecret {
  secret: UnlockSecret;
  source: SdSecretSource;
}

/**
 * Classify a resolved secret value as a passphrase or recovery key. `forced` (set when
 * the caller passed --passphrase-stdin/--recovery-key-stdin) always wins; otherwise the
 * value's shape decides. This applies uniformly regardless of where the secret came
 * from — keystore, env var, or TTY prompt included — since none of those sources tag
 * which kind was originally stored/typed.
 */
function classify(raw: string, forced: ForcedKind): UnlockSecret {
  const kind = forced ?? (looksLikeRecoveryKey(raw) ? 'recoveryKey' : 'passphrase');
  return kind === 'recoveryKey' ? { recoveryKey: raw } : { passphrase: raw };
}

/**
 * Resolve the secret needed to unlock an encrypted SD.
 *
 * Order: (1) native keystore, if a provider is given and its backing service probes as
 * running; (2) --passphrase-stdin / --recovery-key-stdin / NOTECOVE_SD_PASSPHRASE env var
 * (or `options.passphraseEnvVar`, if given, in place of that fixed name); (3) interactive
 * TTY prompt. A secret resolved via (2)/(3) is, when a keystore
 * provider is present and running but had nothing stored, offered (opt-in) for storage.
 *
 * Returns null when no secret could be resolved (e.g. no stdin flag, no env var, and no
 * TTY to prompt on) — callers decide whether that's an error.
 */
export async function resolveSdSecret(
  sdId: string,
  options: SdSecretOptions,
  io: SdKeyResolutionIo,
  keystore?: KeystoreProvider | null
): Promise<ResolvedSdSecret | null> {
  if (options.passphraseStdin && options.recoveryKeyStdin) {
    throw new SdSecretResolutionError(
      '--passphrase-stdin and --recovery-key-stdin are mutually exclusive'
    );
  }
  const forced: ForcedKind = options.recoveryKeyStdin
    ? 'recoveryKey'
    : options.passphraseStdin
      ? 'passphrase'
      : undefined;

  let keystoreRunning = false;
  if (keystore) {
    keystoreRunning = await keystore.probe();
    if (keystoreRunning) {
      const stored = await keystore.get(sdId);
      if (stored !== null) {
        return { secret: classify(stored, forced), source: 'keystore' };
      }
    }
  }

  const offerToStore = async (raw: string): Promise<void> => {
    if (!keystore || !keystoreRunning) return;
    const accepted = await io.confirm(`Store this secret in ${keystore.name} for next restart?`);
    if (accepted) {
      await keystore.set(sdId, raw);
    }
  };

  if (options.passphraseStdin || options.recoveryKeyStdin) {
    const raw = (await io.readStdinLine()).trim();
    if (!raw) {
      throw new SdSecretResolutionError('No secret received on stdin');
    }
    await offerToStore(raw);
    return { secret: classify(raw, forced), source: 'stdin-or-env' };
  }

  const envValue = io.env[options.passphraseEnvVar ?? SD_PASSPHRASE_ENV];
  if (envValue) {
    return { secret: classify(envValue, forced), source: 'stdin-or-env' };
  }

  if (io.isTTY) {
    const raw = (await io.promptHidden('SD passphrase or recovery key: ')).trim();
    if (!raw) return null;
    await offerToStore(raw);
    return { secret: classify(raw, forced), source: 'prompt' };
  }

  return null;
}
