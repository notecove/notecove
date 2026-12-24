/**
 * @jest-environment node
 *
 * `notecove sd ...` encryption commands end to end: the real CLI commands and APIClient talk over
 * a unix socket to the real cli-server, backed by the real SdKeyService, SdLifecycle, SdOperations
 * and file system on a temp directory. Only the database (in memory), Electron, and the app's
 * init/teardown hooks are faked.
 */

jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));
// The commands get their client from here; point it at the test server
let testClient: unknown;
jest.mock('../../../../../cli/src/utils/index', () => ({
  getConfigOrFail: () => ({ config: { sharedSecret: 'test-secret' }, path: '/x' }),
  getClient: () => Promise.resolve(testClient),
}));

import { mkdtemp, mkdir, readFile, rm, writeFile, access } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import type { FastifyInstance } from 'fastify';
import { NodeCryptoProvider } from '@shared/crypto/node-crypto-provider';
import { createCLIServer, setCLIServerContext } from '../cli-server';
import { SdKeyService, type SafeStorageLike } from '../../storage/sd-key-service';
import {
  getSdFileSystem,
  getSdKeyRegistry,
  resetSdFileSystemForTests,
} from '../../storage/sd-file-system';
import { SdLifecycle } from '../../sd-lifecycle';
import type { HandlerContext } from '../../ipc/handlers/types';
import { APIClient } from '../../../../../cli/src/client/api-client';
import { sdCommand } from '../../../../../cli/src/commands/sd/index';
import { createStatusCommand } from '../../../../../cli/src/commands/sd/status';
import { createUnlockCommand } from '../../../../../cli/src/commands/sd/unlock';
import { createLockCommand } from '../../../../../cli/src/commands/sd/lock';
import { createUnfreezeCommand } from '../../../../../cli/src/commands/sd/unfreeze';
import { createAutoLockCommand } from '../../../../../cli/src/commands/sd/auto-lock';
import {
  createEncryptCommand,
  createDecryptCommand,
} from '../../../../../cli/src/commands/sd/convert';
import { createChangePassphraseCommand } from '../../../../../cli/src/commands/sd/change-passphrase';
import { createUnlockModeCommand } from '../../../../../cli/src/commands/sd/unlock-mode';
import { createChangeLocalPasswordCommand } from '../../../../../cli/src/commands/sd/change-local-password';
import { createRemoveSlotCommand } from '../../../../../cli/src/commands/sd/remove-slot';
import { testSocketPath } from './test-socket-path';

// The CLI package's own commander (the desktop package pins a different major version)
type Command = ReturnType<typeof createStatusCommand>;

const FAST = { memoryKiB: 64, iterations: 1, parallelism: 1, length: 32 };
const safeStorage: SafeStorageLike = {
  isEncryptionAvailable: () => true,
  getSelectedStorageBackend: () => 'keychain',
  encryptString: (s) => Buffer.from('ss:' + Buffer.from(s).toString('base64')),
  decryptString: (b) => Buffer.from(b.toString().slice(3), 'base64').toString(),
};

interface Row {
  id: string;
  name: string;
  path: string;
  encrypted: boolean;
  keyId: string | null;
}

class ExitCalled extends Error {}

describe('notecove sd encryption commands against a real cli-server', () => {
  let root: string;
  let server: FastifyInstance;
  let rows: Map<string, Row>;
  let state: Map<string, string>;
  let keyService: SdKeyService;
  let log: jest.SpyInstance;
  let errLog: jest.SpyInstance;

  const out = () => log.mock.calls.map((c: unknown[]) => c.join(' ')).join('\n');
  const errs = () => errLog.mock.calls.map((c: unknown[]) => c.join(' ')).join('\n');
  const rowNamed = (name: string) => [...rows.values()].find((r) => r.name === name);
  const idOf = (name: string) => {
    const row = rowNamed(name);
    if (!row) throw new Error(`no row named ${name}`);
    return row.id;
  };

  /** Run `notecove sd <args>` with the given secrets in the environment; clears output first. */
  async function sd(args: string[], env: Record<string, string> = {}): Promise<void> {
    log.mockClear();
    errLog.mockClear();
    const keys = [
      'NOTECOVE_PASSPHRASE',
      'NOTECOVE_NEW_PASSPHRASE',
      'NOTECOVE_RECOVERY_KEY',
      'NOTECOVE_LOCAL_PASSWORD',
      'NOTECOVE_NEW_LOCAL_PASSWORD',
    ];
    for (const k of keys) delete process.env[k];
    Object.assign(process.env, env);
    // Fresh command objects each time so option values never leak between invocations
    // Use the CLI package's own commander (the desktop package pins a different major version)
    const CommandClass = createStatusCommand().constructor as new (name: string) => Command;
    const program = new CommandClass('sd')
      .addCommand(createStatusCommand())
      .addCommand(createUnlockCommand())
      .addCommand(createLockCommand())
      .addCommand(createUnfreezeCommand())
      .addCommand(createAutoLockCommand())
      .addCommand(createEncryptCommand())
      .addCommand(createDecryptCommand())
      .addCommand(createChangePassphraseCommand())
      .addCommand(createUnlockModeCommand())
      .addCommand(createChangeLocalPasswordCommand())
      .addCommand(createRemoveSlotCommand());
    await program.parseAsync(['node', 'sd', ...args]);
  }

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    resetSdFileSystemForTests();
    root = await mkdtemp(join(tmpdir(), 'nc-cli-int-'));

    // A plain storage directory with some content
    const src = join(root, 'work');
    await mkdir(join(src, 'notes', 'n1', 'logs'), { recursive: true });
    await writeFile(join(src, 'notes', 'n1', 'logs', 'i_1.crdtlog'), 'note body '.repeat(50));
    await writeFile(join(src, 'SD_ID'), 'worksd');
    await writeFile(join(src, 'SD_VERSION'), '1');
    rows = new Map([
      ['worksd', { id: 'worksd', name: 'Work', path: src, encrypted: false, keyId: null }],
    ]);
    state = new Map();
    let active = 'worksd';

    keyService = new SdKeyService({
      crypto: new NodeCryptoProvider(),
      registry: getSdKeyRegistry(),
      safeStorage,
      cacheDir: join(root, 'cache'),
      sdFs: getSdFileSystem(),
      argon2Params: FAST,
    });
    const sdLifecycle = new SdLifecycle({
      keyService,
      initSd: () => Promise.resolve(),
      teardownSd: () => Promise.resolve(),
      onStateChanged: () => undefined,
    });
    const database = {
      getStorageDir: (id: string) => Promise.resolve(rows.get(id) ?? null),
      getAllStorageDirs: () => Promise.resolve([...rows.values()]),
      createStorageDir: (id: string, name: string, path: string) => {
        rows.set(id, { id, name, path, encrypted: false, keyId: null });
        return Promise.resolve();
      },
      setStorageDirEncryption: (id: string, encrypted: boolean, keyId: string | null) => {
        Object.assign(rows.get(id) ?? {}, { encrypted, keyId });
        return Promise.resolve();
      },
      getActiveStorageDir: () => Promise.resolve({ id: active }),
      setActiveStorageDir: (id: string) => {
        active = id;
        return Promise.resolve();
      },
      deleteStorageDir: (id: string) => {
        rows.delete(id);
        return Promise.resolve();
      },
      getState: (k: string) => Promise.resolve(state.get(k) ?? null),
      setState: (k: string, v: string) => {
        state.set(k, v);
        return Promise.resolve();
      },
      getPendingSdDeletionsRepository: () => ({
        record: () => Promise.resolve(),
      }),
    };

    const socketPath = testSocketPath(`sd-encryption-integration-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
    setCLIServerContext({
      database,
      sdKeyService: keyService,
      sdLifecycle,
      broadcastToAll: jest.fn(),
      onStorageDirCreated: () => Promise.resolve(),
    } as unknown as HandlerContext);
    testClient = new APIClient(socketPath, {
      sharedSecret: 'test-secret',
    } as unknown as ConstructorParameters<typeof APIClient>[1]);

    log = jest.spyOn(console, 'log').mockImplementation();
    errLog = jest.spyOn(console, 'error').mockImplementation();
    jest.spyOn(process, 'exit').mockImplementation((() => {
      throw new ExitCalled('exit');
    }) as never);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await server.close();
    resetSdFileSystemForTests();
    await rm(root, { recursive: true, force: true });
  });

  const PASS = 'a long passphrase';

  async function encryptWork(extra: string[] = [], env: Record<string, string> = {}) {
    await sd(['encrypt', 'Work', 'Vault', '--path', join(root, 'vault'), ...extra], {
      NOTECOVE_PASSPHRASE: PASS,
      ...env,
    });
  }

  it('registers every command on the real `sd` command', () => {
    const names = sdCommand.commands.map((c) => c.name());
    for (const n of [
      'status',
      'unlock',
      'lock',
      'unfreeze',
      'auto-lock',
      'encrypt',
      'decrypt',
      'change-passphrase',
      'unlock-mode',
      'change-local-password',
      'remove-slot',
    ]) {
      expect(names).toContain(n);
    }
  });

  it('encrypts a plain SD: new encrypted SD with a recovery key, original frozen', async () => {
    await encryptWork();

    const vault = rowNamed('Vault');
    expect(vault).toMatchObject({ encrypted: true, path: join(root, 'vault') });
    expect(out()).toMatch(/Recovery key/);
    const recoveryKey = log.mock.calls
      .map((c) => String(c[0]))
      .find((l) => /^[A-Z0-9-]{16,}$/i.test(l));
    expect(recoveryKey).toBeTruthy();

    // Content on disk is no longer plaintext
    const copied = await readFile(join(root, 'vault', 'notes', 'n1', 'logs', 'i_1.crdtlog'));
    expect(copied.toString('latin1')).not.toContain('note body');

    await sd(['status']);
    expect(out()).toMatch(/Vault.*unlocked/);
    // The original is frozen with a marker (the sidebar/status wording is covered by unit tests)
    await access(join(root, 'work', 'MIGRATED_TO'));
  });

  it('rejects an encryption passphrase shorter than 8 characters', async () => {
    await expect(
      sd(['encrypt', 'Work', 'Vault', '--path', join(root, 'vault')], {
        NOTECOVE_PASSPHRASE: 'short',
      })
    ).rejects.toThrow(ExitCalled);
    expect(errs()).toMatch(/8/);
    expect(rowNamed('Vault')).toBeUndefined();
  });

  it('refuses to encrypt into a non-empty folder', async () => {
    await mkdir(join(root, 'vault'));
    await writeFile(join(root, 'vault', 'precious.txt'), 'keep');
    await expect(encryptWork()).rejects.toThrow(ExitCalled);
    expect(await readFile(join(root, 'vault', 'precious.txt'), 'utf8')).toBe('keep');
  });

  it('refers to an SD by name case-insensitively, and reports unknown ones', async () => {
    await encryptWork();
    await sd(['status', 'vault']);
    expect(out()).toMatch(/Vault/);
    await expect(sd(['status', 'nope'])).rejects.toThrow(ExitCalled);
    expect(errs()).toMatch(/No storage directory/);
  });

  it('password mode: lock, wrong password, right password, change password', async () => {
    await encryptWork(['--unlock-mode', 'password'], { NOTECOVE_LOCAL_PASSWORD: 'local-pass-1' });
    await sd(['status', 'Vault']);
    expect(out()).toMatch(/asks for a password/);

    await sd(['lock', 'Vault']);
    await sd(['status']);
    expect(out()).toMatch(/Vault.*locked/);

    await expect(
      sd(['unlock', 'Vault'], { NOTECOVE_LOCAL_PASSWORD: 'wrong-pass-9' })
    ).rejects.toThrow(ExitCalled);
    expect(errs()).toMatch(/wrong/i);

    await sd(['unlock', 'Vault'], { NOTECOVE_LOCAL_PASSWORD: 'local-pass-1' });
    expect(out()).toMatch(/unlocked/);

    await sd(['change-local-password', 'Vault'], {
      NOTECOVE_LOCAL_PASSWORD: 'local-pass-1',
      NOTECOVE_NEW_LOCAL_PASSWORD: 'local-pass-2',
    });
    await sd(['lock', 'Vault']);
    await expect(
      sd(['unlock', 'Vault'], { NOTECOVE_LOCAL_PASSWORD: 'local-pass-1' })
    ).rejects.toThrow(ExitCalled);
    await sd(['unlock', 'Vault'], { NOTECOVE_LOCAL_PASSWORD: 'local-pass-2' });
    expect(out()).toMatch(/unlocked/);
  });

  it('a passwordless SD cannot be locked', async () => {
    await encryptWork();
    await expect(sd(['lock', 'Vault'])).rejects.toThrow(ExitCalled);
    expect(errs()).toMatch(/password/i);
  });

  it('rejects a too-short local password', async () => {
    await encryptWork();
    await expect(
      sd(['unlock-mode', 'Vault', 'password'], { NOTECOVE_LOCAL_PASSWORD: 'short' })
    ).rejects.toThrow(ExitCalled);
    expect(errs()).toMatch(/8/);
  });

  it('switches unlock mode in both directions', async () => {
    await encryptWork();
    await sd(['unlock-mode', 'Vault', 'password'], { NOTECOVE_LOCAL_PASSWORD: 'local-pass-1' });
    await sd(['lock', 'Vault']);
    await sd(['unlock', 'Vault'], { NOTECOVE_LOCAL_PASSWORD: 'local-pass-1' });
    await sd(['unlock-mode', 'Vault', 'passwordless']);
    await sd(['status', 'Vault']);
    expect(out()).toMatch(/automatic/);
  });

  it('unlocks with the passphrase or the recovery key from a file', async () => {
    await encryptWork(['--unlock-mode', 'password'], { NOTECOVE_LOCAL_PASSWORD: 'local-pass-1' });
    const recoveryKey = log.mock.calls
      .map((c) => String(c[0]))
      .find((l) => /^[A-Z0-9-]{16,}$/i.test(l));
    expect(recoveryKey).toBeTruthy();
    const keyFile = join(root, 'rk.txt');
    await writeFile(keyFile, `${recoveryKey}\n`);
    const passFile = join(root, 'pp.txt');
    await writeFile(passFile, `${PASS}\n`);

    await sd(['lock', 'Vault']);
    // Locking forgets this device's key, so a passphrase / recovery key unlock must choose a mode
    await expect(sd(['unlock', 'Vault', '--recovery-key-file', keyFile])).rejects.toThrow(
      ExitCalled
    );
    expect(errs()).toMatch(/--unlock-mode/);
    await sd(['unlock', 'Vault', '--recovery-key-file', keyFile, '--unlock-mode', 'password'], {
      NOTECOVE_NEW_LOCAL_PASSWORD: 'local-pass-2',
    });
    expect(out()).toMatch(/unlocked/);

    await sd(['lock', 'Vault']);
    await expect(
      sd(['unlock', 'Vault'], { NOTECOVE_LOCAL_PASSWORD: 'local-pass-1' })
    ).rejects.toThrow(ExitCalled); // the old local password is gone
    await sd(['unlock', 'Vault', '--passphrase-file', passFile, '--unlock-mode', 'passwordless']);
    expect(out()).toMatch(/unlocked/);
  });

  it('changes the passphrase; the old one stops working', async () => {
    await encryptWork(['--unlock-mode', 'password'], { NOTECOVE_LOCAL_PASSWORD: 'local-pass-1' });
    await expect(
      sd(['change-passphrase', 'Vault'], {
        NOTECOVE_PASSPHRASE: 'not the passphrase',
        NOTECOVE_NEW_PASSPHRASE: 'brand new passphrase',
      })
    ).rejects.toThrow(ExitCalled);
    expect(errs()).toMatch(/wrong/i);

    await sd(['change-passphrase', 'Vault'], {
      NOTECOVE_PASSPHRASE: PASS,
      NOTECOVE_NEW_PASSPHRASE: 'brand new passphrase',
    });

    const oldFile = join(root, 'old.txt');
    const newFile = join(root, 'new.txt');
    await writeFile(oldFile, PASS);
    await writeFile(newFile, 'brand new passphrase');
    await sd(['lock', 'Vault']);
    await expect(
      sd(['unlock', 'Vault', '--passphrase-file', oldFile, '--unlock-mode', 'passwordless'])
    ).rejects.toThrow(ExitCalled);
    expect(errs()).toMatch(/wrong/i);
    await sd(['unlock', 'Vault', '--passphrase-file', newFile, '--unlock-mode', 'passwordless']);
    expect(out()).toMatch(/unlocked/);
  });

  it('lists key slots and refuses to remove the last passphrase or the recovery slot', async () => {
    await encryptWork();
    await sd(['status', 'Vault']);
    const slotLines = log.mock.calls
      .map((c) => String(c[0]))
      .filter((l) => /passphrase|recovery key/.test(l) && /^\s+\S+/.test(l));
    expect(slotLines.length).toBe(2);
    const slotId = (kind: string) =>
      slotLines
        .find((l) => l.includes(kind))
        ?.trim()
        .split(/\s+/)[0] ?? '';

    await expect(sd(['remove-slot', 'Vault', slotId('passphrase')])).rejects.toThrow(ExitCalled);
    expect(errs()).toMatch(/last passphrase/i);
    await expect(sd(['remove-slot', 'Vault', slotId('recovery key')])).rejects.toThrow(ExitCalled);
    expect(errs()).toMatch(/recovery/i);
  });

  it('removes a passphrase slot once a second one exists', async () => {
    await encryptWork();
    const ref = { id: idOf('Vault'), path: rowNamed('Vault')?.path ?? '' };
    // Another passphrase slot, as if the SD had been shared with someone
    const material = (
      keyService as unknown as {
        material(r: typeof ref): {
          unlock(s: { passphrase: string }): Promise<{ contentKey: Uint8Array }>;
          addPassphraseSlot(k: Uint8Array, p: string): Promise<string>;
        };
      }
    ).material(ref);
    const unlocked = await material.unlock({ passphrase: PASS });
    const extra = await material.addPassphraseSlot(unlocked.contentKey, 'shared passphrase 1');

    await sd(['status', 'Vault']);
    const before = log.mock.calls.map((c) => String(c[0])).filter((l) => l.includes(extra));
    expect(before.length).toBe(1);

    await sd(['remove-slot', 'Vault', extra]);
    expect(out()).toMatch(/removed/i);
    await sd(['status', 'Vault']);
    expect(out()).not.toContain(extra);
    expect(out()).toMatch(/passphrase/);
  });

  it('explains that a plain SD has no encryption status', async () => {
    await expect(sd(['status', 'Work'])).rejects.toThrow(ExitCalled);
    expect(errs()).toMatch(/not encrypted/i);
  });

  it('change-passphrase replaces the passphrase slot rather than adding one', async () => {
    await encryptWork();
    await sd(['change-passphrase', 'Vault'], {
      NOTECOVE_PASSPHRASE: PASS,
      NOTECOVE_NEW_PASSPHRASE: 'brand new passphrase',
    });
    await sd(['status', 'Vault']);
    // change-passphrase replaces the slot, so exactly one passphrase slot remains
    const passphraseSlots = log.mock.calls
      .map((c) => String(c[0]))
      .filter((l) => /^\s+\S+\s+passphrase/.test(l));
    expect(passphraseSlots.length).toBe(1);
  });

  it('decrypts an unlocked encrypted SD into a plain copy', async () => {
    await encryptWork();
    await sd(['decrypt', 'Vault', 'Plain', '--path', join(root, 'plain')]);
    const plain = rowNamed('Plain');
    expect(plain).toMatchObject({ encrypted: false, path: join(root, 'plain') });
    expect(await readFile(join(root, 'plain', 'notes', 'n1', 'logs', 'i_1.crdtlog'), 'utf8')).toBe(
      'note body '.repeat(50)
    );
  });

  it('refuses to decrypt a locked SD', async () => {
    await encryptWork(['--unlock-mode', 'password'], { NOTECOVE_LOCAL_PASSWORD: 'local-pass-1' });
    await sd(['lock', 'Vault']);
    await expect(sd(['decrypt', 'Vault', 'Plain', '--path', join(root, 'plain')])).rejects.toThrow(
      ExitCalled
    );
    expect(rowNamed('Plain')).toBeUndefined();
  });

  it('unfreeze makes the original editable again', async () => {
    await encryptWork();
    await access(join(root, 'work', 'MIGRATED_TO'));
    await sd(['unfreeze', 'Work']);
    await expect(access(join(root, 'work', 'MIGRATED_TO'))).rejects.toThrow();
  });

  it('shows and sets the auto-lock idle time', async () => {
    await sd(['auto-lock']);
    expect(out()).toMatch(/off/i);
    await sd(['auto-lock', '15']);
    await sd(['auto-lock']);
    expect(out()).toMatch(/15 minutes/);
    await expect(sd(['auto-lock', '99999'])).rejects.toThrow(ExitCalled);
    await sd(['auto-lock', 'off']);
    await sd(['auto-lock']);
    expect(out()).toMatch(/off/i);
    expect(idOf('Work')).toBe('worksd');
  });
});
