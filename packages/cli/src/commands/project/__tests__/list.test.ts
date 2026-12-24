import { listCommand } from '../list';
import * as utils from '../../../utils/index';
import { createMockAPIClient } from '../../../__tests__/test-utils';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

const mockConfig = {
  version: 2,
  profileId: 'test',
  scope: {
    projects: { mode: 'allowlist', allowedSlugs: ['TEST'] },
    storage: { mode: 'none' },
  },
  sharedSecret: 'secret',
};

const defaultFieldVisibility = {
  slug: true,
  typeBadge: true,
  tags: true,
  folderPath: true,
  priority: true,
  modifiedTime: true,
  relationships: true,
  discussion: true,
  assignee: false,
};

const mockProjects = [
  {
    id: 'proj-1',
    name: 'Test Project',
    slugPrefix: 'TEST',
    sdId: 'sd-1',
    defaultFolderId: null,
    deleted: false,
    stateCount: 2,
    typeCount: 1,
    taskCount: 10,
    activeTaskCount: 3,
    fieldVisibility: defaultFieldVisibility,
    created: 1000000,
    modified: 2000000,
    description: 'A test project description',
  },
  {
    id: 'proj-2',
    name: 'No Description Project',
    slugPrefix: 'NODESC',
    sdId: 'sd-1',
    defaultFolderId: null,
    deleted: false,
    stateCount: 1,
    typeCount: 0,
    taskCount: 0,
    activeTaskCount: 0,
    fieldVisibility: defaultFieldVisibility,
    created: 1000000,
    modified: 2000000,
    description: null,
  },
];

describe('project list command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    // Commander accumulates _optionValues across parseAsync calls on the same singleton.
    // Reset to prevent option leakage between tests (e.g., --json from one test bleeding into the next).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (listCommand as any)._optionValues = {};

    mockClient = createMockAPIClient({
      listProjects: jest.fn().mockResolvedValue(mockProjects),
    });

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: mockConfig,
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
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (listCommand as any)._optionValues = {};
  });

  describe('--json output', () => {
    it('includes description field when present', async () => {
      await listCommand.parseAsync(['node', 'test', '--json']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join('')).join('');
      const parsed = JSON.parse(output);
      expect(parsed[0].description).toBe('A test project description');
    });

    it('includes description as null when not set', async () => {
      await listCommand.parseAsync(['node', 'test', '--json']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join('')).join('');
      const parsed = JSON.parse(output);
      expect(parsed[1].description).toBeNull();
    });
  });

  describe('human output', () => {
    it('shows description when present', async () => {
      await listCommand.parseAsync(['node', 'test']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join(' ')).join('\n');
      expect(output).toContain('A test project description');
    });

    it('does not show description line when null', async () => {
      // Only test with the no-description project
      mockClient.listProjects.mockResolvedValue([mockProjects[1]]);

      await listCommand.parseAsync(['node', 'test']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join(' ')).join('\n');
      expect(output).not.toContain('undefined');
      expect(output).not.toContain('null');
    });
  });

  describe('--json-format output', () => {
    it('should document the public Project field set, excluding internal-only fields', async () => {
      await listCommand.parseAsync(['node', 'test', '--json-format']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join(' ')).join('\n');
      for (const field of ['sdId', 'defaultFolderId', 'deleted', 'modified', 'fieldVisibility']) {
        expect(output).toMatch(new RegExp(field));
      }
      // purged/order are internal ProjectCache/Project bookkeeping, never part of the
      // public response (see packages/shared/src/schemas/project-response.ts).
      expect(output).not.toMatch(/\bpurged\b/);
      expect(output).not.toMatch(/^\s*order\s/m);
    });
  });

  describe('--json-schema output', () => {
    it('emits a valid JSON Schema for an array of projects, excluding internal fields', async () => {
      await listCommand.parseAsync(['node', 'test', '--json-schema']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join('')).join('');
      const printed = JSON.parse(output);
      expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      const itemSchema = printed.items;
      expect(itemSchema.additionalProperties).toBe(false);
      expect(itemSchema.properties).toHaveProperty('fieldVisibility');
      expect(itemSchema.properties).not.toHaveProperty('purged');
      expect(itemSchema.properties).not.toHaveProperty('order');
      expect(itemSchema.properties).not.toHaveProperty('states');
    });
  });

  describe('error handling', () => {
    it('prints error and exits if listProjects fails', async () => {
      mockClient.listProjects.mockRejectedValue(new Error('Connection refused'));

      await expect(listCommand.parseAsync(['node', 'test'])).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.anything(),
        expect.stringContaining('Connection refused')
      );
      expect(processExitSpy).toHaveBeenCalledWith(1);
    });
  });
});
