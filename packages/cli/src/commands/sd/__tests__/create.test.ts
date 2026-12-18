import { ENCRYPTION_SCOPE_NOTICE } from '@notecove/shared';
import { createCreateCommand } from '../create';
import * as utils from '../../../utils/index';
import { createMockAPIClient } from '../../../__tests__/test-utils';
import type { Command } from 'commander';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('sd create command', () => {
  let command: Command;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let client: any;
  let log: jest.SpyInstance;
  let err: jest.SpyInstance;
  let exit: jest.SpyInstance;

  beforeEach(() => {
    command = createCreateCommand();
    client = createMockAPIClient({
      createStorageDir: jest.fn().mockResolvedValue({ id: 'sd1', name: 'N', path: '/p' }),
      createEncryptedStorageDir: jest.fn().mockResolvedValue({
        id: 'sd2',
        name: 'Vault',
        path: '/v',
        recoveryKey: 'RK-ABCD',
        mode: 'passwordless',
      }),
    });
    (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: {}, path: '/x' });
    (utils.getClient as jest.Mock).mockResolvedValue(client);
    log = jest.spyOn(console, 'log').mockImplementation();
    err = jest.spyOn(console, 'error').mockImplementation();
    exit = jest.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit called');
    });
    delete process.env['NOTECOVE_PASSPHRASE'];
  });

  afterEach(() => {
    jest.restoreAllMocks();
    delete process.env['NOTECOVE_PASSPHRASE'];
  });

  it('creates a plain storage directory as before', async () => {
    await command.parseAsync(['node', 't', 'N', '--path', '/p']);
    expect(client.createStorageDir).toHaveBeenCalledWith({ name: 'N', path: '/p' });
    expect(client.createEncryptedStorageDir).not.toHaveBeenCalled();
  });

  it('creates an encrypted one with the passphrase from the environment and prints the recovery key', async () => {
    process.env['NOTECOVE_PASSPHRASE'] = 'correct horse';
    await command.parseAsync(['node', 't', 'Vault', '--path', '/v', '--encrypted']);
    expect(client.createEncryptedStorageDir).toHaveBeenCalledWith({
      name: 'Vault',
      path: '/v',
      passphrase: 'correct horse',
    });
    const out = log.mock.calls.flat().join('\n');
    expect(out).toContain('RK-ABCD');
    expect(out).not.toContain('correct horse');
    expect(out).toContain(ENCRYPTION_SCOPE_NOTICE);
  });

  it('forwards password mode with the local password from a file', async () => {
    process.env['NOTECOVE_PASSPHRASE'] = 'correct horse';
    process.env['NOTECOVE_LOCAL_PASSWORD'] = 'lp';
    await command.parseAsync([
      'node',
      't',
      'Vault',
      '--path',
      '/v',
      '--encrypted',
      '--unlock-mode',
      'password',
    ]);
    delete process.env['NOTECOVE_LOCAL_PASSWORD'];
    expect(client.createEncryptedStorageDir).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'password', localPassword: 'lp' })
    );
  });

  it('--json includes the recovery key', async () => {
    process.env['NOTECOVE_PASSPHRASE'] = 'correct horse';
    await command.parseAsync(['node', 't', 'Vault', '--path', '/v', '--encrypted', '--json']);
    const json = JSON.parse(log.mock.calls[0][0] as string);
    expect(json.recoveryKey).toBe('RK-ABCD');
    expect(log.mock.calls).toHaveLength(1);
  });

  it('can write the recovery key to a file instead of printing it', async () => {
    process.env['NOTECOVE_PASSPHRASE'] = 'correct horse';
    const { mkdtemp, readFile } = await import('fs/promises');
    const { tmpdir } = await import('os');
    const { join } = await import('path');
    const out = join(await mkdtemp(join(tmpdir(), 'nc-rk-')), 'rk.txt');
    await command.parseAsync([
      'node',
      't',
      'Vault',
      '--path',
      '/v',
      '--encrypted',
      '--recovery-key-file',
      out,
    ]);
    expect((await readFile(out, 'utf8')).trim()).toBe('RK-ABCD');
    expect(log.mock.calls.flat().join('\n')).not.toContain('RK-ABCD');
  });

  it('--json-schema (plain) prints the SdBasicInfoSchema and never calls the client (gh#123)', async () => {
    await command.parseAsync(['node', 't', 'Unused', '--path', '/unused', '--json-schema']);
    const printed = JSON.parse(log.mock.calls[0][0] as string) as {
      $schema: string;
      properties: Record<string, unknown>;
    };
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.properties.id).toBeDefined();
    expect(client.createStorageDir).not.toHaveBeenCalled();
  });

  it('--json-schema --encrypted prints the SdEncryptedCreateResultSchema and never calls the client (gh#123)', async () => {
    await command.parseAsync([
      'node',
      't',
      'Unused',
      '--path',
      '/unused',
      '--encrypted',
      '--json-schema',
    ]);
    const printed = JSON.parse(log.mock.calls[0][0] as string) as {
      $schema: string;
      properties: Record<string, unknown>;
    };
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.properties.recoveryKey).toBeDefined();
    expect(printed.properties.mode).toBeDefined();
    expect(client.createEncryptedStorageDir).not.toHaveBeenCalled();
  });

  it('fails without a passphrase when not interactive', async () => {
    await expect(
      command.parseAsync(['node', 't', 'Vault', '--path', '/v', '--encrypted'])
    ).rejects.toThrow('process.exit called');
    expect(err.mock.calls.flat().join(' ')).toMatch(/no passphrase/i);
    expect(client.createEncryptedStorageDir).not.toHaveBeenCalled();
    expect(exit).toHaveBeenCalledWith(1);
  });
});
