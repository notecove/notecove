import { createReplyCommand } from '../reply';
import * as utils from '../../../utils/index';
import { createMockAPIClient } from '../../../__tests__/test-utils';
import type { Command } from 'commander';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('channel reply command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let client: any;
  let cmd: Command;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;
  let stderrSpy: jest.SpyInstance;

  const reply = {
    id: 'reply-1',
    messageId: 'msg-1',
    authorId: 'user-1',
    authorName: 'Drew',
    authorHandle: 'drew',
    content: 'A reply',
    created: 1000,
    modified: 1000,
  };

  beforeEach(() => {
    cmd = createReplyCommand();

    client = createMockAPIClient({
      replyToChannelMessage: jest.fn(),
    });

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: {}, path: '/x' });
    (utils.getClient as jest.Mock).mockResolvedValue(client);

    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
    processExitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit called');
    });
    stderrSpy = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    jest.clearAllMocks();
    consoleLogSpy.mockRestore();
    consoleErrorSpy.mockRestore();
    processExitSpy.mockRestore();
    stderrSpy.mockRestore();
  });

  it('replies to a message', async () => {
    client.replyToChannelMessage.mockResolvedValue({
      success: true,
      replyId: 'reply-1',
      reply,
    });

    await cmd.parseAsync(['node', 'test', 'chan-1', 'msg-1', 'A reply', '--user', 'Drew']);

    expect(client.replyToChannelMessage).toHaveBeenCalledWith(
      'chan-1',
      'msg-1',
      'A reply',
      'Drew',
      undefined
    );
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Reply posted'));
  });

  it('errors when --user flag is missing', async () => {
    await expect(cmd.parseAsync(['node', 'test', 'chan-1', 'msg-1', 'A reply'])).rejects.toThrow(
      'process.exit called'
    );

    expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining("required option '--user"));
    expect(client.replyToChannelMessage).not.toHaveBeenCalled();
  });

  it('passes --format prosemirror through to the client', async () => {
    client.replyToChannelMessage.mockResolvedValue({
      success: true,
      replyId: 'reply-1',
      reply,
    });

    await cmd.parseAsync([
      'node',
      'test',
      'chan-1',
      'msg-1',
      '{"type":"doc"}',
      '--format',
      'prosemirror',
      '--user',
      'Drew',
    ]);

    expect(client.replyToChannelMessage).toHaveBeenCalledWith(
      'chan-1',
      'msg-1',
      '{"type":"doc"}',
      'Drew',
      'prosemirror'
    );
  });

  it('outputs JSON matching ReplyResultSchema when --json is passed', async () => {
    client.replyToChannelMessage.mockResolvedValue({
      success: true,
      replyId: 'reply-1',
      reply,
    });

    await cmd.parseAsync([
      'node',
      'test',
      'chan-1',
      'msg-1',
      'A reply',
      '--user',
      'Drew',
      '--json',
    ]);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"replyId": "reply-1"'));
  });

  it('--json-schema prints the ReplyResultSchema and never calls the client', async () => {
    await cmd.parseAsync([
      'node',
      'test',
      'chan-1',
      'msg-1',
      'A reply',
      '--user',
      'Drew',
      '--json-schema',
    ]);

    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]) as {
      $schema: string;
      properties: Record<string, unknown>;
    };
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.properties.replyId).toBeDefined();
    expect(client.replyToChannelMessage).not.toHaveBeenCalled();
  });

  it('handles API errors gracefully', async () => {
    client.replyToChannelMessage.mockRejectedValue(new Error('Server error'));

    await expect(
      cmd.parseAsync(['node', 'test', 'chan-1', 'msg-1', 'A reply', '--user', 'Drew'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Server error');
  });
});
