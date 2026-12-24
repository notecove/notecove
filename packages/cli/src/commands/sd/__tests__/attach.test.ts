import { createAttachCommand } from '../attach';
import * as utils from '../../../utils/index';
import { createMockAPIClient } from '../../../__tests__/test-utils';
import type { Command } from 'commander';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('sd attach command', () => {
  let command: Command;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let client: any;
  let log: jest.SpyInstance;
  let err: jest.SpyInstance;

  const info = (over = {}) => ({
    isSd: true,
    encrypted: true,
    sdId: 's',
    keysPresent: true,
    ...over,
  });

  beforeEach(() => {
    command = createAttachCommand();
    client = createMockAPIClient({
      inspectStorageDirPath: jest.fn().mockResolvedValue(info()),
      createStorageDir: jest.fn().mockResolvedValue({ id: 'p1', name: 'N', path: '/p' }),
      attachEncryptedStorageDir: jest.fn().mockResolvedValue({
        status: 'attached',
        id: 'sd2',
        name: 'Vault',
        path: '/v',
        mode: 'passwordless',
      }),
    });
    (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: {}, path: '/x' });
    (utils.getClient as jest.Mock).mockResolvedValue(client);
    log = jest.spyOn(console, 'log').mockImplementation();
    err = jest.spyOn(console, 'error').mockImplementation();
    jest.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit called');
    });
    delete process.env['NOTECOVE_PASSPHRASE'];
    delete process.env['NOTECOVE_RECOVERY_KEY'];
  });

  afterEach(() => {
    jest.restoreAllMocks();
    delete process.env['NOTECOVE_PASSPHRASE'];
    delete process.env['NOTECOVE_RECOVERY_KEY'];
  });

  it('adds a plain storage directory without any secret', async () => {
    client.inspectStorageDirPath.mockResolvedValue(info({ encrypted: false }));
    await command.parseAsync(['node', 't', 'N', '--path', '/p']);
    expect(client.createStorageDir).toHaveBeenCalledWith({ name: 'N', path: '/p' });
    expect(client.attachEncryptedStorageDir).not.toHaveBeenCalled();
  });

  it('attaches an encrypted one with the passphrase from the environment', async () => {
    process.env['NOTECOVE_PASSPHRASE'] = 'correct horse';
    await command.parseAsync(['node', 't', 'Vault', '--path', '/v']);
    expect(client.attachEncryptedStorageDir).toHaveBeenCalledWith({
      name: 'Vault',
      path: '/v',
      passphrase: 'correct horse',
    });
    expect(log.mock.calls.flat().join('\n')).not.toContain('correct horse');
  });

  it('attaches with a recovery key read from a file', async () => {
    const f = path.join(os.tmpdir(), `nc-rk-${Date.now()}`);
    fs.writeFileSync(f, 'RK-1\n');
    try {
      await command.parseAsync(['node', 't', 'Vault', '--path', '/v', '--recovery-key-file', f]);
    } finally {
      fs.unlinkSync(f);
    }
    expect(client.attachEncryptedStorageDir).toHaveBeenCalledWith({
      name: 'Vault',
      path: '/v',
      recoveryKey: 'RK-1',
    });
  });

  it.each([
    ['wrong-secret', /Wrong passphrase/],
    ['not-synced', /not synced/],
    ['local-password-required', /local password/],
  ])('reports %s and exits non-zero', async (status, msg) => {
    process.env['NOTECOVE_PASSPHRASE'] = 'pppppppp';
    client.attachEncryptedStorageDir.mockResolvedValue({ status });
    await expect(command.parseAsync(['node', 't', 'V', '--path', '/v'])).rejects.toThrow(
      'process.exit'
    );
    expect(err.mock.calls.flat().join(' ')).toMatch(msg);
  });

  it('refuses a folder that is not a storage directory', async () => {
    client.inspectStorageDirPath.mockResolvedValue(info({ isSd: false, encrypted: false }));
    await expect(command.parseAsync(['node', 't', 'V', '--path', '/x'])).rejects.toThrow(
      'process.exit'
    );
    expect(err.mock.calls.flat().join(' ')).toMatch(/not a NoteCove storage directory/);
  });

  it('--json-schema prints the SdAttachResultSchema and never calls the client (gh#123)', async () => {
    await command.parseAsync(['node', 't', 'Unused', '--path', '/unused', '--json-schema']);
    const printed = JSON.parse(log.mock.calls[0][0] as string) as {
      $schema: string;
      properties: Record<string, unknown>;
    };
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.properties.id).toBeDefined();
    expect(printed.properties.mode).toBeDefined();
    expect(client.inspectStorageDirPath).not.toHaveBeenCalled();
  });

  it('--json includes mode for an encrypted attach (gh#123)', async () => {
    process.env['NOTECOVE_PASSPHRASE'] = 'correct horse';
    await command.parseAsync(['node', 't', 'Vault', '--path', '/v', '--json']);
    const printed = JSON.parse(log.mock.calls[0][0] as string) as Record<string, unknown>;
    expect(printed).toEqual({ id: 'sd2', name: 'Vault', path: '/v', mode: 'passwordless' });
  });

  it('--json omits mode for a plain attach', async () => {
    client.inspectStorageDirPath.mockResolvedValue(info({ encrypted: false }));
    await command.parseAsync(['node', 't', 'N', '--path', '/p', '--json']);
    const printed = JSON.parse(log.mock.calls[0][0] as string) as Record<string, unknown>;
    expect(printed).toEqual({ id: 'p1', name: 'N', path: '/p' });
  });

  it('says keys are still syncing without asking for a secret', async () => {
    client.inspectStorageDirPath.mockResolvedValue(info({ keysPresent: false }));
    await expect(command.parseAsync(['node', 't', 'V', '--path', '/v'])).rejects.toThrow(
      'process.exit'
    );
    expect(err.mock.calls.flat().join(' ')).toMatch(/not synced/);
    expect(client.attachEncryptedStorageDir).not.toHaveBeenCalled();
  });
});
