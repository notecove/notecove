import { createCreateCommand } from '../create';
import * as utils from '../../../utils/index';
import { createMockAPIClient } from '../../../__tests__/test-utils';
import type { Command } from 'commander';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('channel create command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let client: any;
  let cmd: Command;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    cmd = createCreateCommand();

    client = createMockAPIClient({
      listStorageDirs: jest.fn().mockResolvedValue([{ id: 'sd-1', name: 'Work', path: '/w' }]),
      createChannel: jest.fn(),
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

  it('resolves --sd by id or name and creates a channel', async () => {
    client.createChannel.mockResolvedValue({
      success: true,
      channelId: 'chan-1',
      channel: {
        id: 'chan-1',
        sdId: 'sd-1',
        name: 'general',
        participants: [],
        pinnedLinkId: null,
        description: null,
        deleted: false,
        created: 1000,
        modified: 1000,
      },
    });

    await cmd.parseAsync(['node', 'test', 'general', '--sd', 'Work']);

    expect(client.createChannel).toHaveBeenCalledWith({
      sdId: 'sd-1',
      name: 'general',
      participants: undefined,
    });
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Channel created'));
  });

  it('parses a comma-separated --participants list', async () => {
    client.createChannel.mockResolvedValue({
      success: true,
      channelId: 'chan-1',
      channel: {
        id: 'chan-1',
        sdId: 'sd-1',
        name: 'general',
        participants: ['alice', 'bob'],
        pinnedLinkId: null,
        description: null,
        deleted: false,
        created: 1000,
        modified: 1000,
      },
    });

    await cmd.parseAsync([
      'node',
      'test',
      'general',
      '--sd',
      'sd-1',
      '--participants',
      'alice, bob',
    ]);

    expect(client.createChannel).toHaveBeenCalledWith({
      sdId: 'sd-1',
      name: 'general',
      participants: ['alice', 'bob'],
    });
  });

  it('outputs JSON matching ChannelCreateResultSchema when --json is passed', async () => {
    const result = {
      success: true,
      channelId: 'chan-1',
      channel: {
        id: 'chan-1',
        sdId: 'sd-1',
        name: 'general',
        participants: [],
        pinnedLinkId: null,
        description: null,
        deleted: false,
        created: 1000,
        modified: 1000,
      },
    };
    client.createChannel.mockResolvedValue(result);

    await cmd.parseAsync(['node', 'test', 'general', '--sd', 'sd-1', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"channelId": "chan-1"'));
  });

  it('--json-schema prints the ChannelCreateResultSchema and never calls the client', async () => {
    await cmd.parseAsync(['node', 'test', 'general', '--sd', 'sd-1', '--json-schema']);

    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]) as {
      $schema: string;
      properties: Record<string, unknown>;
    };
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.properties.channelId).toBeDefined();
    expect(client.listStorageDirs).not.toHaveBeenCalled();
    expect(client.createChannel).not.toHaveBeenCalled();
  });

  it('errors when --sd matches no storage directory', async () => {
    await expect(
      cmd.parseAsync(['node', 'test', 'general', '--sd', 'does-not-exist'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalled();
    expect(client.createChannel).not.toHaveBeenCalled();
  });

  it('handles API errors gracefully', async () => {
    client.createChannel.mockRejectedValue(new Error('Server error'));

    await expect(cmd.parseAsync(['node', 'test', 'general', '--sd', 'sd-1'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Server error');
  });
});
