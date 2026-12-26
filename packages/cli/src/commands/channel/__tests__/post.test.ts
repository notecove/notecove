import { createPostCommand } from '../post';
import * as utils from '../../../utils/index';
import * as contentSource from '../../../utils/content-source';
import { createMockAPIClient } from '../../../__tests__/test-utils';
import type { Command } from 'commander';
import fs from 'fs';
import path from 'path';
import os from 'os';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

jest.mock('../../../utils/content-source', () => {
  const actual = jest.requireActual('../../../utils/content-source');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
  return { readContentFromPath: jest.fn(actual.readContentFromPath) };
});

describe('channel post command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let client: any;
  let cmd: Command;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;
  let stderrSpy: jest.SpyInstance;
  let tempDir: string;

  beforeEach(() => {
    cmd = createPostCommand();
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'channel-post-test-'));

    client = createMockAPIClient({
      postChannelMessage: jest.fn(),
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
    fs.rmSync(tempDir, { recursive: true, force: true });
    jest.clearAllMocks();
    consoleLogSpy.mockRestore();
    consoleErrorSpy.mockRestore();
    processExitSpy.mockRestore();
    stderrSpy.mockRestore();
  });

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
    deletedAt: null,
    delivered: true,
    pending: [],
    replies: [],
    reactions: [],
  };

  it('posts a message to a channel', async () => {
    client.postChannelMessage.mockResolvedValue({ success: true, messageId: 'msg-1', message });

    await cmd.parseAsync(['node', 'test', 'chan-1', 'Hello', '--user', 'Drew']);

    expect(client.postChannelMessage).toHaveBeenCalledWith('chan-1', 'Hello', 'Drew', undefined);
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Message posted'));
  });

  it('errors when --user flag is missing', async () => {
    await expect(cmd.parseAsync(['node', 'test', 'chan-1', 'Hello'])).rejects.toThrow(
      'process.exit called'
    );

    expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining("required option '--user"));
    expect(client.postChannelMessage).not.toHaveBeenCalled();
  });

  it('reads content from --content flag', async () => {
    client.postChannelMessage.mockResolvedValue({ success: true, messageId: 'msg-1', message });

    await cmd.parseAsync([
      'node',
      'test',
      'chan-1',
      '--content',
      'Content flag message',
      '--user',
      'Drew',
    ]);

    expect(client.postChannelMessage).toHaveBeenCalledWith(
      'chan-1',
      'Content flag message',
      'Drew',
      undefined
    );
  });

  it('reads content from --content-file', async () => {
    const testFile = path.join(tempDir, 'message.txt');
    fs.writeFileSync(testFile, 'Message from file');
    client.postChannelMessage.mockResolvedValue({ success: true, messageId: 'msg-1', message });

    await cmd.parseAsync(['node', 'test', 'chan-1', '--content-file', testFile, '--user', 'Drew']);

    expect(client.postChannelMessage).toHaveBeenCalledWith(
      'chan-1',
      'Message from file',
      'Drew',
      undefined
    );
  });

  it('errors when both positional arg and --content flag are given', async () => {
    await expect(
      cmd.parseAsync([
        'node',
        'test',
        'chan-1',
        'positional',
        '--content',
        'flag',
        '--user',
        'Drew',
      ])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('one source')
    );
  });

  it('errors when no content is provided', async () => {
    await expect(cmd.parseAsync(['node', 'test', 'chan-1', '--user', 'Drew'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Message content is required');
    expect(client.postChannelMessage).not.toHaveBeenCalled();
  });

  it('passes --format prosemirror through to the client', async () => {
    client.postChannelMessage.mockResolvedValue({ success: true, messageId: 'msg-1', message });

    await cmd.parseAsync([
      'node',
      'test',
      'chan-1',
      '{"type":"doc"}',
      '--format',
      'prosemirror',
      '--user',
      'Drew',
    ]);

    expect(client.postChannelMessage).toHaveBeenCalledWith(
      'chan-1',
      '{"type":"doc"}',
      'Drew',
      'prosemirror'
    );
  });

  it('rejects an unknown --format', async () => {
    await expect(
      cmd.parseAsync(['node', 'test', 'chan-1', 'x', '--format', 'html', '--user', 'Drew'])
    ).rejects.toThrow('process.exit called');

    expect(client.postChannelMessage).not.toHaveBeenCalled();
  });

  it('outputs JSON matching MessagePostResultSchema when --json is passed', async () => {
    client.postChannelMessage.mockResolvedValue({ success: true, messageId: 'msg-1', message });

    await cmd.parseAsync(['node', 'test', 'chan-1', 'Hello', '--user', 'Drew', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"messageId": "msg-1"'));
  });

  it('--json-schema prints the MessagePostResultSchema and never calls the client', async () => {
    await cmd.parseAsync(['node', 'test', 'chan-1', 'Hello', '--user', 'Drew', '--json-schema']);

    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]) as {
      $schema: string;
      properties: Record<string, unknown>;
    };
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.properties.messageId).toBeDefined();
    expect(client.postChannelMessage).not.toHaveBeenCalled();
  });

  it('handles API errors gracefully', async () => {
    client.postChannelMessage.mockRejectedValue(new Error('Server error'));

    await expect(
      cmd.parseAsync(['node', 'test', 'chan-1', 'Hello', '--user', 'Drew'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Server error');
  });

  it('reads content from stdin when --content-file is -', async () => {
    client.postChannelMessage.mockResolvedValue({ success: true, messageId: 'msg-1', message });
    (contentSource.readContentFromPath as jest.Mock).mockResolvedValueOnce('Stdin message');

    await cmd.parseAsync(['node', 'test', 'chan-1', '--content-file', '-', '--user', 'Drew']);

    expect(contentSource.readContentFromPath).toHaveBeenCalledWith('-');
    expect(client.postChannelMessage).toHaveBeenCalledWith(
      'chan-1',
      'Stdin message',
      'Drew',
      undefined
    );
  });
});
