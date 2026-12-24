import { createListCommand } from '../list';
import * as utils from '../../../utils/index';
import type { Command } from 'commander';

// Mock dependencies
jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

const mockConfig = {
  config: {
    version: 2,
    profileId: 'test',
    scope: {
      projects: { mode: 'allowlist', allowedSlugs: ['TEST'] },
      storage: { mode: 'none' },
    },
    sharedSecret: 'secret',
    projectSlugPrefix: 'TEST',
  },
  path: '/path/to/.notecove',
};

describe('folder list command', () => {
  let listCommand: Command;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    listCommand = createListCommand();

    mockClient = {
      listFolders: jest.fn(),
    };

    (utils.getConfigOrFail as jest.Mock).mockReturnValue(mockConfig);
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

  const makeSdResult = (sdId: string, sdName: string, folders: object[]) => ({
    folders: [{ sdId, sdName, folders }],
  });

  it('should output a flat array of folders when --json is used (single SD)', async () => {
    mockClient.listFolders.mockResolvedValue(
      makeSdResult('sd-1', 'My SD', [
        {
          id: 'f1',
          name: 'Alpha',
          parentId: null,
          sdId: 'sd-1',
          path: 'Alpha',
          order: 0,
          deleted: false,
          noteCount: 1,
          taskCount: 0,
          childCount: 0,
        },
        {
          id: 'f2',
          name: 'Beta',
          parentId: null,
          sdId: 'sd-1',
          path: 'Beta',
          order: 1,
          deleted: false,
          noteCount: 2,
          taskCount: 3,
          childCount: 1,
        },
      ])
    );

    await listCommand.parseAsync(['node', 'test', '--json']);

    const output = consoleLogSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(output);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].id).toBe('f1');
    expect(parsed[1].id).toBe('f2');
    // Must NOT be wrapped in SD objects
    expect(parsed[0]).not.toHaveProperty('sdName');
    expect(parsed[0]).not.toHaveProperty('folders');
  });

  it('should output a flat array of folders when --json is used (multiple SDs)', async () => {
    mockClient.listFolders.mockResolvedValue({
      folders: [
        {
          sdId: 'sd-1',
          sdName: 'SD One',
          folders: [
            {
              id: 'f1',
              name: 'Alpha',
              parentId: null,
              sdId: 'sd-1',
              path: 'Alpha',
              order: 0,
              deleted: false,
              noteCount: 0,
              taskCount: 0,
              childCount: 0,
            },
          ],
        },
        {
          sdId: 'sd-2',
          sdName: 'SD Two',
          folders: [
            {
              id: 'f2',
              name: 'Beta',
              parentId: null,
              sdId: 'sd-2',
              path: 'Beta',
              order: 0,
              deleted: false,
              noteCount: 0,
              taskCount: 0,
              childCount: 0,
            },
          ],
        },
      ],
    });

    await listCommand.parseAsync(['node', 'test', '--json']);

    const output = consoleLogSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(output);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed).toHaveLength(2);
    expect(parsed.map((f: { id: string }) => f.id)).toEqual(['f1', 'f2']);
  });

  it('should output empty array when no folders exist', async () => {
    mockClient.listFolders.mockResolvedValue({
      folders: [{ sdId: 'sd-1', sdName: 'Empty SD', folders: [] }],
    });

    await listCommand.parseAsync(['node', 'test', '--json']);

    const output = consoleLogSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(output);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed).toHaveLength(0);
  });

  it('should handle errors gracefully', async () => {
    mockClient.listFolders.mockRejectedValue(new Error('Connection failed'));

    await expect(listCommand.parseAsync(['node', 'test', '--json'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Connection failed');
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should document the real deleted field in --json-format output', async () => {
    await listCommand.parseAsync(['node', 'test', '--json-format']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    // FolderCache includes `deleted` — it's present on every flat folder entry
    // returned by --json but was missing from the doc.
    expect(output).toMatch(/deleted\s+boolean/);
  });

  describe('--json-schema output', () => {
    it('emits a valid JSON Schema for a flat array of folders', async () => {
      await listCommand.parseAsync(['node', 'test', '--json-schema']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join('')).join('');
      const printed = JSON.parse(output);
      expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      const itemSchema = printed.items;
      expect(itemSchema.additionalProperties).toBe(false);
      expect(itemSchema.properties).toHaveProperty('noteCount');
      expect(itemSchema.properties).toHaveProperty('order');
      expect(itemSchema.properties).toHaveProperty('deleted');
      expect(itemSchema.properties).not.toHaveProperty('children');
    });
  });
});
