import { createReactCommand } from '../react';
import * as utils from '../../../utils/index';
import { createMockAPIClient } from '../../../__tests__/test-utils';
import type { Command } from 'commander';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('channel react command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let client: any;
  let cmd: Command;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;
  let stderrSpy: jest.SpyInstance;

  const reaction = {
    id: 'reaction-1',
    targetType: 'message' as const,
    targetId: 'msg-1',
    emoji: '👍',
    authorId: 'user-1',
    authorName: 'Drew',
    created: 1000,
  };

  beforeEach(() => {
    cmd = createReactCommand();

    client = createMockAPIClient({
      reactToChannelMessage: jest.fn(),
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

  it('reacts to a message', async () => {
    client.reactToChannelMessage.mockResolvedValue({
      success: true,
      reactionId: 'reaction-1',
      reaction,
    });

    await cmd.parseAsync(['node', 'test', 'chan-1', 'msg-1', '👍', '--user', 'Drew']);

    expect(client.reactToChannelMessage).toHaveBeenCalledWith('chan-1', 'msg-1', '👍', 'Drew');
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Reaction added'));
  });

  it('errors when --user flag is missing', async () => {
    await expect(cmd.parseAsync(['node', 'test', 'chan-1', 'msg-1', '👍'])).rejects.toThrow(
      'process.exit called'
    );

    expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining("required option '--user"));
    expect(client.reactToChannelMessage).not.toHaveBeenCalled();
  });

  it('outputs JSON matching ReactionResultSchema when --json is passed', async () => {
    client.reactToChannelMessage.mockResolvedValue({
      success: true,
      reactionId: 'reaction-1',
      reaction,
    });

    await cmd.parseAsync(['node', 'test', 'chan-1', 'msg-1', '👍', '--user', 'Drew', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledWith(
      expect.stringContaining('"reactionId": "reaction-1"')
    );
  });

  it('--json-schema prints the ReactionResultSchema and never calls the client', async () => {
    await cmd.parseAsync([
      'node',
      'test',
      'chan-1',
      'msg-1',
      '👍',
      '--user',
      'Drew',
      '--json-schema',
    ]);

    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]) as {
      $schema: string;
      properties: Record<string, unknown>;
    };
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.properties.reactionId).toBeDefined();
    expect(client.reactToChannelMessage).not.toHaveBeenCalled();
  });

  it('handles API errors gracefully', async () => {
    client.reactToChannelMessage.mockRejectedValue(new Error('Server error'));

    await expect(
      cmd.parseAsync(['node', 'test', 'chan-1', 'msg-1', '👍', '--user', 'Drew'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Server error');
  });
});
