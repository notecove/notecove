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
  states: [{ id: 'state-1', name: 'To Do', color: '#6B7280', isTerminal: false }],
  types: [{ id: 'type-1', name: 'Bug', icon: '🐛' }],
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
    it('should document the real ProjectCache + states + types field set', async () => {
      await showCommand.parseAsync(['node', 'test', 'TEST', '--json-format']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join(' ')).join('\n');
      // Top-level ProjectCache fields missing from the old doc (same as PROJECT_LIST_FORMAT).
      for (const field of ['sdId', 'defaultFolderId', 'deleted', 'purged', 'fieldVisibility']) {
        expect(output).toMatch(new RegExp(field));
      }
      // StateConfig and TypeConfig both have an `order: number` field, missing from
      // both sub-blocks in the old doc.
      const stateBlock = output.slice(output.indexOf('State:'), output.indexOf('TaskType:'));
      const typeBlock = output.slice(output.indexOf('TaskType:'));
      expect(stateBlock).toMatch(/order\s+number/);
      expect(typeBlock).toMatch(/order\s+number/);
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
