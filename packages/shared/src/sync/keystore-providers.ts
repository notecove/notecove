/**
 * Native OS keystore providers for `resolveSdSecret`'s native-keystore-first step.
 *
 * Both shell out to a CLI already expected on the respective platform (`security` on
 * macOS, `secret-tool` on Linux via libsecret) rather than adding a native-module
 * dependency. `exec` and `platform` are injectable for testing without touching the
 * real OS.
 */

import type { KeystoreProvider } from './sd-key-resolution';

export interface ExecResult {
  stdout: string;
  code: number;
}

export type ExecFn = (command: string, args: string[], stdin?: string) => Promise<ExecResult>;

const SERVICE_PREFIX = 'notecove-sd';

export class MacKeychainProvider implements KeystoreProvider {
  readonly name = 'macOS Keychain';

  constructor(
    private readonly exec: ExecFn,
    private readonly platform: NodeJS.Platform = process.platform
  ) {}

  async probe(): Promise<boolean> {
    if (this.platform !== 'darwin') return false;
    const result = await this.exec('security', ['list-keychains']);
    return result.code === 0;
  }

  async get(sdId: string): Promise<string | null> {
    const result = await this.exec('security', [
      'find-generic-password',
      '-s',
      `${SERVICE_PREFIX}-${sdId}`,
      '-w',
    ]);
    if (result.code !== 0) return null;
    const value = result.stdout.trim();
    return value.length > 0 ? value : null;
  }

  async set(sdId: string, secret: string): Promise<void> {
    await this.exec('security', [
      'add-generic-password',
      '-U',
      '-s',
      `${SERVICE_PREFIX}-${sdId}`,
      '-a',
      sdId,
      '-w',
      secret,
    ]);
  }
}

export class LinuxSecretServiceProvider implements KeystoreProvider {
  readonly name = 'Secret Service';

  constructor(
    private readonly exec: ExecFn,
    private readonly platform: NodeJS.Platform = process.platform
  ) {}

  async probe(): Promise<boolean> {
    if (this.platform !== 'linux') return false;
    const result = await this.exec('secret-tool', [
      'lookup',
      'service',
      SERVICE_PREFIX,
      'sdId',
      '__notecove-probe__',
    ]);
    // secret-tool exits 1 for "not found" (service is running) vs. an unreadable/missing
    // binary or no D-Bus session, which exec() surfaces as a thrown/non-exec-shaped error
    // the caller converts to code !== 0/1. Treat 0 or 1 as "service is up".
    return result.code === 0 || result.code === 1;
  }

  async get(sdId: string): Promise<string | null> {
    const result = await this.exec('secret-tool', [
      'lookup',
      'service',
      SERVICE_PREFIX,
      'sdId',
      sdId,
    ]);
    if (result.code !== 0) return null;
    const value = result.stdout.trim();
    return value.length > 0 ? value : null;
  }

  async set(sdId: string, secret: string): Promise<void> {
    await this.exec(
      'secret-tool',
      ['store', '--label', `Notecove SD ${sdId}`, 'service', SERVICE_PREFIX, 'sdId', sdId],
      secret
    );
  }
}

/** Pick the keystore provider matching the running platform, or null if none applies. */
export function detectKeystoreProvider(
  exec: ExecFn,
  platform: NodeJS.Platform = process.platform
): KeystoreProvider | null {
  if (platform === 'darwin') return new MacKeychainProvider(exec, platform);
  if (platform === 'linux') return new LinuxSecretServiceProvider(exec, platform);
  return null;
}
