import { createListCommand } from '../list';
import * as utils from '../../../utils/index';
import { createMockAPIClient } from '../../../__tests__/test-utils';
import type { Command } from 'commander';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('channel list command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let client: any;
  let cmd: Command;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    cmd = createListCommand();

    client = createMockAPIClient({
      listStorageDirs: jest.fn().mockResolvedValue([{ id: 'sd-1', name: 'Work', path: '/w' }]),
      listChannels: jest.fn(),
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

  const channel = {
    id: 'chan-1',
    sdId: 'sd-1',
    name: 'general',
    participants: ['alice'],
    pinnedLinkId: null,

    description: null,
    deleted: false,
    created: 1000,
    modified: 1000,
  };

  it('resolves --sd by name and lists channels', async () => {
    client.listChannels.mockResolvedValue([channel]);

    await cmd.parseAsync(['node', 'test', '--sd', 'Work']);

    expect(client.listChannels).toHaveBeenCalledWith('sd-1');
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('general'));
  });

  it('shows a message when no channels are found', async () => {
    client.listChannels.mockResolvedValue([]);

    await cmd.parseAsync(['node', 'test', '--sd', 'sd-1']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('No channels found'));
  });

  it('outputs JSON matching ChannelListResponseSchema when --json is passed', async () => {
    client.listChannels.mockResolvedValue([channel]);

    await cmd.parseAsync(['node', 'test', '--sd', 'sd-1', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"id": "chan-1"'));
  });

  it('--json-schema prints the ChannelListResponseSchema and never calls the client', async () => {
    await cmd.parseAsync(['node', 'test', '--sd', 'sd-1', '--json-schema']);

    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]) as {
      $schema: string;
      items: Record<string, unknown>;
    };
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(client.listStorageDirs).not.toHaveBeenCalled();
    expect(client.listChannels).not.toHaveBeenCalled();
  });

  it('errors when --sd matches no storage directory', async () => {
    await expect(cmd.parseAsync(['node', 'test', '--sd', 'does-not-exist'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalled();
    expect(client.listChannels).not.toHaveBeenCalled();
  });

  it('handles API errors gracefully', async () => {
    client.listChannels.mockRejectedValue(new Error('Server error'));

    await expect(cmd.parseAsync(['node', 'test', '--sd', 'sd-1'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Server error');
  });
});
