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
  });

  describe('--json output', () => {
    it('includes description field when present', async () => {
      showCommand.setOptionValue('json', true);
      showCommand.setOptionValue('jsonFormat', undefined);

      await showCommand.parseAsync(['node', 'test', 'TEST', '--json']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join('')).join('');
      const parsed = JSON.parse(output);
      expect(parsed.description).toBe('A test project description');
    });

    it('includes description as null when not set', async () => {
      mockClient.getProject.mockResolvedValue({ ...mockProject, description: null });
      showCommand.setOptionValue('json', true);
      showCommand.setOptionValue('jsonFormat', undefined);

      await showCommand.parseAsync(['node', 'test', 'TEST', '--json']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join('')).join('');
      const parsed = JSON.parse(output);
      expect(parsed.description).toBeNull();
    });
  });

  describe('human output', () => {
    it('shows description when present', async () => {
      showCommand.setOptionValue('json', undefined);
      showCommand.setOptionValue('jsonFormat', undefined);

      await showCommand.parseAsync(['node', 'test', 'TEST']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join(' ')).join('\n');
      expect(output).toContain('A test project description');
    });

    it('does not show description line when null', async () => {
      mockClient.getProject.mockResolvedValue({ ...mockProject, description: null });
      showCommand.setOptionValue('json', undefined);
      showCommand.setOptionValue('jsonFormat', undefined);

      await showCommand.parseAsync(['node', 'test', 'TEST']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join(' ')).join('\n');
      expect(output).not.toContain('undefined');
      expect(output).not.toContain('null');
    });
  });

  describe('error handling', () => {
    it('exits with error when no slug prefix provided', async () => {
      showCommand.setOptionValue('json', undefined);
      showCommand.setOptionValue('jsonFormat', undefined);

      await expect(showCommand.parseAsync(['node', 'test'])).rejects.toThrow('process.exit called');

      expect(processExitSpy).toHaveBeenCalledWith(1);
    });

    it('prints error and exits if getProject fails', async () => {
      mockClient.getProject.mockRejectedValue(new Error('Project not found'));
      showCommand.setOptionValue('json', undefined);
      showCommand.setOptionValue('jsonFormat', undefined);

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
