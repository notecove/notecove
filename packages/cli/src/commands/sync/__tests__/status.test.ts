import { createStatusCommand } from '../status';
import * as utils from '../../../utils/index';
import { createMockAPIClient } from '../../../__tests__/test-utils';
import type { Command } from 'commander';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

const MOCK_CONFIG = {
  version: 2,
  profileId: 'test',
  scope: { projects: { mode: 'all', allowedSlugs: [] }, storage: { mode: 'all' } },
  sharedSecret: 'secret',
};

const MOCK_STATUS = {
  trustedPeers: [
    {
      instanceId: 'inst-peer-1',
      deviceName: "Drew's MacBook Pro",
      approvedAt: 1_700_000_000_000,
      sharedSdKeys: ['sd-key-abc'],
    },
  ],
  pendingUpdates: {
    total: 3,
    byItem: [
      {
        itemId: 'note-xyz',
        itemType: 'note',
        count: 3,
        latestReceivedAt: 1_700_000_100_000,
        senderInstanceIds: ['inst-peer-1'],
      },
    ],
  },
};

describe('notecove sync status', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let cmd: Command;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    cmd = createStatusCommand();

    mockClient = createMockAPIClient({
      getSyncStatus: jest.fn().mockResolvedValue(MOCK_STATUS),
    });

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: MOCK_CONFIG,
      path: '/path/.notecove',
    });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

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

  it('calls getSyncStatus', async () => {
    await cmd.parseAsync(['node', 'test']);
    expect(mockClient.getSyncStatus).toHaveBeenCalled();
  });

  it('shows trusted peer device name in output', async () => {
    await cmd.parseAsync(['node', 'test']);
    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    expect(output).toContain("Drew's MacBook Pro");
  });

  it('shows pending update count in output', async () => {
    await cmd.parseAsync(['node', 'test']);
    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    expect(output).toContain('3');
  });

  it('shows no trusted peers message when list is empty', async () => {
    mockClient.getSyncStatus.mockResolvedValue({
      trustedPeers: [],
      pendingUpdates: { total: 0, byItem: [] },
    });

    await cmd.parseAsync(['node', 'test']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    expect(output).toMatch(/no trusted/i);
  });

  it('shows no pending updates message when none exist', async () => {
    mockClient.getSyncStatus.mockResolvedValue({
      trustedPeers: [],
      pendingUpdates: { total: 0, byItem: [] },
    });

    await cmd.parseAsync(['node', 'test']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    expect(output).toMatch(/no pending/i);
  });

  it('outputs JSON when --json is passed', async () => {
    await cmd.parseAsync(['node', 'test', '--json']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    const parsed = JSON.parse(output) as typeof MOCK_STATUS;
    expect(parsed.trustedPeers).toHaveLength(1);
    expect(parsed.pendingUpdates.total).toBe(3);
  });

  it('--json-schema prints the SyncStatusSchema and never calls the client (gh#123)', async () => {
    await cmd.parseAsync(['node', 'test', '--json-schema']);

    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]) as {
      $schema: string;
      properties: Record<string, unknown>;
    };
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.properties.trustedPeers).toBeDefined();
    expect(printed.properties.pendingUpdates).toBeDefined();
    expect(mockClient.getSyncStatus).not.toHaveBeenCalled();
  });

  it('handles API errors gracefully', async () => {
    mockClient.getSyncStatus.mockRejectedValue(new Error('Connection refused'));

    await expect(cmd.parseAsync(['node', 'test'])).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Connection refused');
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });
});
