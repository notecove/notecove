import { createListCommand } from '../list';
import * as utils from '../../../utils/index';
import type { Command } from 'commander';
import { createMockAPIClient } from '../../../__tests__/test-utils';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('sd list command', () => {
  let listCommand: Command;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    listCommand = createListCommand();

    mockClient = createMockAPIClient({
      listStorageDirs: jest.fn(),
    });

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: {
        version: 2,
        profileId: 'test',
        scope: { projects: { mode: 'all', allowedSlugs: [] }, storage: { mode: 'all' } },
        sharedSecret: 'secret',
      },
      path: '/path/to/.notecove',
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

  it('should list storage dirs with name, id, and path', async () => {
    mockClient.listStorageDirs!.mockResolvedValue([
      { id: 'sd-1', name: 'Work Notes', path: '/Users/user/Work' },
      { id: 'sd-2', name: 'Personal', path: '/Users/user/Personal' },
    ]);

    await listCommand.parseAsync(['node', 'test']);

    expect(mockClient.listStorageDirs).toHaveBeenCalled();
    // Should print each SD's name and path
    const allOutput = consoleLogSpy.mock.calls.flat().join('\n');
    expect(allOutput).toContain('Work Notes');
    expect(allOutput).toContain('sd-1');
    expect(allOutput).toContain('/Users/user/Work');
    expect(allOutput).toContain('Personal');
    expect(allOutput).toContain('sd-2');
  });

  it('should output JSON when --json flag is used', async () => {
    const sds = [{ id: 'sd-1', name: 'Work Notes', path: '/Users/user/Work' }];
    mockClient.listStorageDirs!.mockResolvedValue(sds);

    await listCommand.parseAsync(['node', 'test', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledWith(JSON.stringify(sds, null, 2));
  });

  it('--json-schema prints the SdListResultSchema and never calls the client (gh#123)', async () => {
    await listCommand.parseAsync(['node', 'test', '--json-schema']);

    expect(mockClient.listStorageDirs).not.toHaveBeenCalled();
    const printed = JSON.parse(consoleLogSpy.mock.calls[0]![0] as string) as {
      $schema: string;
      type: string;
    };
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.type).toBe('array');
  });

  it('should show message when no storage dirs exist', async () => {
    mockClient.listStorageDirs!.mockResolvedValue([]);

    await listCommand.parseAsync(['node', 'test']);

    const allOutput = consoleLogSpy.mock.calls.flat().join('\n');
    expect(allOutput).toContain('No storage');
  });

  it('should document the real { id, name, path } field set in --json-format output', async () => {
    await listCommand.parseAsync(['node', 'test', '--json-format']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    expect(mockClient.listStorageDirs).not.toHaveBeenCalled();

    const output = (consoleLogSpy.mock.calls as string[][]).map((c) => c.join(' ')).join('\n');
    expect(output).toMatch(/id\s+string/);
    expect(output).toMatch(/name\s+string/);
    expect(output).toMatch(/path\s+string/);
  });

  it('should handle API errors gracefully', async () => {
    mockClient.listStorageDirs!.mockRejectedValue(new Error('Connection failed'));

    await expect(listCommand.parseAsync(['node', 'test'])).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Connection failed');
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });
});
