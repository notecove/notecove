import { createPurgeCommand } from '../purge';
import * as utils from '../../../utils/index';
import { createMockAPIClient } from '../../../__tests__/test-utils';
import type { Command } from 'commander';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('channel purge command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let client: any;
  let cmd: Command;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    cmd = createPurgeCommand();

    client = createMockAPIClient({
      purgeChannel: jest.fn(),
    });

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: {}, path: '/x' });
    (utils.getClient as jest.Mock).mockResolvedValue(client);

    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
    processExitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit called');
    });
  });

  afterEach(() => {
    jest.clearAllMocks();
    consoleLogSpy.mockRestore();
    consoleErrorSpy.mockRestore();
    processExitSpy.mockRestore();
  });

  it('purges a channel', async () => {
    client.purgeChannel.mockResolvedValue({ success: true });

    await cmd.parseAsync(['node', 'test', 'chan-1']);

    expect(client.purgeChannel).toHaveBeenCalledWith('chan-1');
    expect(consoleLogSpy).toHaveBeenCalledWith(
      expect.stringContaining('Channel permanently deleted')
    );
  });

  it('outputs JSON matching ChannelPurgeResultSchema when --json is passed', async () => {
    client.purgeChannel.mockResolvedValue({ success: true });

    await cmd.parseAsync(['node', 'test', 'chan-1', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"success": true'));
  });

  it('--json-schema prints the schema and never calls the client', async () => {
    await cmd.parseAsync(['node', 'test', 'chan-1', '--json-schema']);

    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]) as {
      $schema: string;
      properties: Record<string, unknown>;
    };
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.properties.success).toBeDefined();
    expect(client.purgeChannel).not.toHaveBeenCalled();
  });

  it('handles API errors gracefully (e.g. not soft-deleted)', async () => {
    client.purgeChannel.mockRejectedValue(
      new Error('Channel chan-1 must be soft-deleted before permanent delete')
    );

    await expect(cmd.parseAsync(['node', 'test', 'chan-1'])).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.anything(),
      'Channel chan-1 must be soft-deleted before permanent delete'
    );
  });
});
