import { createDeleteMessageCommand } from '../delete-message';
import * as utils from '../../../utils/index';
import { createMockAPIClient } from '../../../__tests__/test-utils';
import type { Command } from 'commander';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('channel delete-message command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let client: any;
  let cmd: Command;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  const message = {
    id: 'msg-1',
    channelId: 'chan-1',
    authorId: 'user-1',
    authorName: 'Drew',
    authorHandle: 'drew',
    content: '',
    deleted: true,
    deletedAt: 2000,
    created: 1000,
    modified: 2000,
    delivered: true,
    pending: [],
    replies: [],
    reactions: [],
  };

  beforeEach(() => {
    cmd = createDeleteMessageCommand();

    client = createMockAPIClient({
      deleteChannelMessage: jest.fn(),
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

  it('deletes a message', async () => {
    client.deleteChannelMessage.mockResolvedValue({ success: true, message });

    await cmd.parseAsync(['node', 'test', 'chan-1', 'msg-1']);

    expect(client.deleteChannelMessage).toHaveBeenCalledWith('chan-1', 'msg-1');
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Message deleted'));
  });

  it('outputs JSON matching MessageMutationResultSchema when --json is passed', async () => {
    client.deleteChannelMessage.mockResolvedValue({ success: true, message });

    await cmd.parseAsync(['node', 'test', 'chan-1', 'msg-1', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"success": true'));
  });

  it('--json-schema prints the schema and never calls the client', async () => {
    await cmd.parseAsync(['node', 'test', 'chan-1', 'msg-1', '--json-schema']);

    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]) as {
      $schema: string;
      properties: Record<string, unknown>;
    };
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.properties.message).toBeDefined();
    expect(client.deleteChannelMessage).not.toHaveBeenCalled();
  });

  it('handles API errors gracefully', async () => {
    client.deleteChannelMessage.mockRejectedValue(new Error('Server error'));

    await expect(cmd.parseAsync(['node', 'test', 'chan-1', 'msg-1'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Server error');
  });
});
