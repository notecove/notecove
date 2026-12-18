import { createStatusCommand } from '../status';
import * as utils from '../../../utils/index';
import { createMockAPIClient } from '../../../__tests__/test-utils';
import type { Command } from 'commander';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('sd status command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let client: any;
  let cmd: Command;
  let consoleLogSpy: jest.SpyInstance;

  beforeEach(() => {
    cmd = createStatusCommand();

    client = createMockAPIClient({
      listStorageDirs: jest.fn().mockResolvedValue([{ id: 'sd-1', name: 'Work', path: '/w' }]),
      getStorageDirLockStates: jest
        .fn()
        .mockResolvedValue([{ sdId: 'sd-1', name: 'Work', locked: true, mode: 'password' }]),
      getMigratedStorageDirs: jest.fn().mockResolvedValue([]),
      getStorageDirEncryption: jest.fn().mockResolvedValue({
        sdId: 'sd-1',
        name: 'Work',
        locked: true,
        mode: 'password',
        passwordlessAvailable: false,
        slots: [],
      }),
    });

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: {}, path: '/x' });
    (utils.getClient as jest.Mock).mockResolvedValue(client);
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
  });

  afterEach(() => {
    jest.clearAllMocks();
    consoleLogSpy.mockRestore();
  });

  it('prints the overview JSON matching SdStatusOverviewSchema when --json is passed with no ref', async () => {
    await cmd.parseAsync(['node', 'test', '--json']);

    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]) as {
      encrypted: unknown[];
      frozen: unknown[];
    };
    expect(printed.encrypted).toHaveLength(1);
    expect(printed.frozen).toEqual([]);
  });

  it('prints per-sd details JSON matching SdEncryptionDetailsSchema when --json is passed with a ref', async () => {
    await cmd.parseAsync(['node', 'test', 'sd-1', '--json']);

    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]) as {
      sdId: string;
      slots: unknown[];
    };
    expect(printed.sdId).toBe('sd-1');
    expect(printed.slots).toEqual([]);
  });

  it('--json-schema with no ref prints the SdStatusOverviewSchema and never calls the client (gh#123)', async () => {
    await cmd.parseAsync(['node', 'test', '--json-schema']);

    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]) as {
      $schema: string;
      properties: Record<string, unknown>;
    };
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.properties.encrypted).toBeDefined();
    expect(printed.properties.frozen).toBeDefined();
    expect(client.listStorageDirs).not.toHaveBeenCalled();
  });

  it('--json-schema with a ref prints the SdEncryptionDetailsSchema and never calls the client (gh#123)', async () => {
    await cmd.parseAsync(['node', 'test', 'sd-1', '--json-schema']);

    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]) as {
      $schema: string;
      properties: Record<string, unknown>;
    };
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.properties.slots).toBeDefined();
    expect(client.listStorageDirs).not.toHaveBeenCalled();
  });
});
