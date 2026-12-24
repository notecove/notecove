import { showCommand } from '../show';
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

const mockProject = {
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
  states: [{ id: 'state-1', name: 'To Do', color: '#6B7280', isTerminal: false, order: 0 }],
  types: [{ id: 'type-1', name: 'Bug', icon: '🐛', order: 0 }],
  boards: [],
  created: 1000000,
  modified: 2000000,
  description: 'A test project description',
};

describe('project show command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    // Commander accumulates _optionValues across parseAsync calls on the same singleton.
    // Reset to prevent option leakage between tests (e.g., --json from one test bleeding into the next).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (showCommand as any)._optionValues = {};

    mockClient = createMockAPIClient({
      getProject: jest.fn().mockResolvedValue(mockProject),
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
    (showCommand as any)._optionValues = {};
  });

  describe('boards in text output', () => {
    it('lists boards and columns with ids and filter summaries', async () => {
      mockClient.getProject.mockResolvedValue({
        ...mockProject,
        boards: [
          {
            id: 'b1',
            name: 'Triage',
            boardType: 'custom',
            columns: [{ id: 'c1', name: 'Urgent', filter: '{"priorities":[1]}', order: 0 }],
          },
          {
            id: 'b2',
            name: 'Flow',
            boardType: 'state-based',
            columns: [{ id: 'state-1', name: 'To Do', stateId: 'state-1', order: 0 }],
          },
        ],
      });
      await showCommand.parseAsync(['node', 'test', 'TEST']);
      const text = consoleLogSpy.mock.calls.map((c) => String(c[0])).join('\n');
      expect(text).toContain('Boards (2)');
      expect(text).toContain('b1');
      expect(text).toContain('Triage');
      expect(text).toContain('custom');
      expect(text).toContain('c1');
      expect(text).toContain('priorities=1');
      expect(text).toContain('state-1');
    });

    it('omits the Boards section when the project has none', async () => {
      await showCommand.parseAsync(['node', 'test', 'TEST']);
      const text = consoleLogSpy.mock.calls.map((c) => String(c[0])).join('\n');
      expect(text).not.toContain('Boards');
    });
  });

  describe('--json output', () => {
    it('includes description field when present', async () => {
      await showCommand.parseAsync(['node', 'test', 'TEST', '--json']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join('')).join('');
      const parsed = JSON.parse(output);
      expect(parsed.description).toBe('A test project description');
    });

    it('includes description as null when not set', async () => {
      mockClient.getProject.mockResolvedValue({ ...mockProject, description: null });

      await showCommand.parseAsync(['node', 'test', 'TEST', '--json']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join('')).join('');
      const parsed = JSON.parse(output);
      expect(parsed.description).toBeNull();
    });
  });

  describe('human output', () => {
    it('shows description when present', async () => {
      await showCommand.parseAsync(['node', 'test', 'TEST']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join(' ')).join('\n');
      expect(output).toContain('A test project description');
    });

    it('does not show description line when null', async () => {
      mockClient.getProject.mockResolvedValue({ ...mockProject, description: null });

      await showCommand.parseAsync(['node', 'test', 'TEST']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join(' ')).join('\n');
      expect(output).not.toContain('undefined');
      expect(output).not.toContain('null');
    });
  });

  describe('--json-format output', () => {
    it('should document the public Project + states + types field set, excluding internal fields', async () => {
      await showCommand.parseAsync(['node', 'test', 'TEST', '--json-format']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join(' ')).join('\n');
      for (const field of ['sdId', 'defaultFolderId', 'deleted', 'fieldVisibility']) {
        expect(output).toMatch(new RegExp(field));
      }
      // purged/order are internal ProjectCache/Project bookkeeping, never part of the
      // public response (see packages/shared/src/schemas/project-response.ts).
      expect(output).not.toMatch(/\bpurged\b/);
      // StateConfig and TypeConfig both have an `order: number` field.
      const stateBlock = output.slice(output.indexOf('State:'), output.indexOf('TaskType:'));
      const typeBlock = output.slice(output.indexOf('TaskType:'));
      expect(stateBlock).toMatch(/order\s+number/);
      expect(typeBlock).toMatch(/order\s+number/);
    });
  });

  describe('--json-schema output', () => {
    it('emits a valid JSON Schema including states/types/boards, excluding internal fields', async () => {
      await showCommand.parseAsync(['node', 'test', 'TEST', '--json-schema']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join('')).join('');
      const printed = JSON.parse(output);
      expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(printed.additionalProperties).toBe(false);
      expect(printed.properties).toHaveProperty('states');
      expect(printed.properties).toHaveProperty('types');
      expect(printed.properties).toHaveProperty('boards');
      expect(printed.properties).toHaveProperty('fieldVisibility');
      expect(printed.properties).not.toHaveProperty('purged');
      expect(printed.properties).not.toHaveProperty('order');
    });
  });

  describe('error handling', () => {
    it('exits with error when no slug prefix provided', async () => {
      await expect(showCommand.parseAsync(['node', 'test'])).rejects.toThrow('process.exit called');

      expect(processExitSpy).toHaveBeenCalledWith(1);
    });

    it('prints error and exits if getProject fails', async () => {
      mockClient.getProject.mockRejectedValue(new Error('Project not found'));

      await expect(showCommand.parseAsync(['node', 'test', 'TEST'])).rejects.toThrow(
        'process.exit called'
      );

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.anything(),
        expect.stringContaining('Project not found')
      );
      expect(processExitSpy).toHaveBeenCalledWith(1);
    });
  });
});
