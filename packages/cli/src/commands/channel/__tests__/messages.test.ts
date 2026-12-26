import { createMessagesCommand } from '../messages';
import * as utils from '../../../utils/index';
import { createMockAPIClient } from '../../../__tests__/test-utils';
import type { Command } from 'commander';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('channel messages command', () => {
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
    content: 'Hello',
    created: 1000,
    modified: 1000,
    deleted: false,
    delivered: true,
    pending: [],
    replies: [],
    reactions: [],
  };

  beforeEach(() => {
    cmd = createMessagesCommand();

    client = createMockAPIClient({
      listChannelMessages: jest.fn().mockResolvedValue({ messages: [message], nextCursor: null }),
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

  it('lists messages for a channel', async () => {
    await cmd.parseAsync(['node', 'test', 'chan-1']);

    expect(client.listChannelMessages).toHaveBeenCalledWith('chan-1', {
      since: undefined,
      limit: undefined,
    });
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Hello'));
  });

  it('passes --since and --limit through to the client', async () => {
    await cmd.parseAsync(['node', 'test', 'chan-1', '--since', '1000:msg-0', '--limit', '10']);

    expect(client.listChannelMessages).toHaveBeenCalledWith('chan-1', {
      since: '1000:msg-0',
      limit: 10,
    });
  });

  it('outputs JSON matching MessageListWithCursorResponseSchema when --json is passed', async () => {
    await cmd.parseAsync(['node', 'test', 'chan-1', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"nextCursor": null'));
  });

  it('--json-schema prints the MessageListWithCursorResponseSchema and never calls the client', async () => {
    await cmd.parseAsync(['node', 'test', 'chan-1', '--json-schema']);

    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]) as {
      $schema: string;
      properties: Record<string, unknown>;
    };
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.properties.messages).toBeDefined();
    expect(printed.properties.nextCursor).toBeDefined();
    expect(client.listChannelMessages).not.toHaveBeenCalled();
  });

  it('handles API errors gracefully', async () => {
    client.listChannelMessages.mockRejectedValue(new Error('Server error'));

    await expect(cmd.parseAsync(['node', 'test', 'chan-1'])).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Server error');
  });
});
