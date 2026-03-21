import { createArchiveCommand } from '../archive';
import * as utils from '../../../utils/index';
import type { Command } from 'commander';
import readline from 'readline';
import { createMockAPIClient, createMockReadlineInterface } from '../../../__tests__/test-utils';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

jest.mock('readline');

const mockProject = {
  id: 'proj-1',
  name: 'Test Project',
  slugPrefix: 'TEST',
  sdId: 'sd-1',
  defaultFolderId: null,
  deleted: true,
  purged: false,
  stateCount: 2,
  typeCount: 1,
  taskCount: 10,
  activeTaskCount: 3,
  states: [],
  types: [],
  created: 1000000,
  modified: 2000000,
};

describe('project archive command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let archiveCommand: Command;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;
  let mockRlInterface: jest.Mocked<readline.Interface>;

  beforeEach(() => {
    archiveCommand = createArchiveCommand();

    mockClient = createMockAPIClient({
      archiveProject: jest.fn().mockResolvedValue(mockProject),
    });

    mockRlInterface = createMockReadlineInterface();
    (readline.createInterface as jest.Mock).mockReturnValue(mockRlInterface);

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: {
        version: 2,
        profileId: 'test',
        scope: {
          projects: { mode: 'allowlist', allowedSlugs: ['TEST'] },
          storage: { mode: 'none' },
        },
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

  describe('--force flag', () => {
    it('archives the project without prompting when --force is given', async () => {
      await archiveCommand.parseAsync(['TEST', '--force'], { from: 'user' });

      expect(mockClient.archiveProject).toHaveBeenCalledWith('TEST');
      expect(readline.createInterface).not.toHaveBeenCalled();
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('archived'));
    });

    it('prints updated project details after archiving with --force', async () => {
      await archiveCommand.parseAsync(['TEST', '--force'], { from: 'user' });

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join(' ')).join('\n');
      expect(output).toContain('Test Project');
    });
  });

  describe('TTY confirmation', () => {
    it('prompts for confirmation on TTY and archives when user answers y', async () => {
      Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });
      mockRlInterface.question.mockImplementation((_prompt, callback) => {
        (callback as (answer: string) => void)('y');
      });

      await archiveCommand.parseAsync(['TEST'], { from: 'user' });

      expect(readline.createInterface).toHaveBeenCalled();
      expect(mockClient.archiveProject).toHaveBeenCalledWith('TEST');
    });

    it('cancels without archiving when user answers n', async () => {
      Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });
      mockRlInterface.question.mockImplementation((_prompt, callback) => {
        (callback as (answer: string) => void)('n');
      });

      await archiveCommand.parseAsync(['TEST'], { from: 'user' });

      expect(mockClient.archiveProject).not.toHaveBeenCalled();
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('cancelled'));
    });

    it('exits with error on non-TTY stdin without --force', async () => {
      Object.defineProperty(process.stdin, 'isTTY', { value: false, configurable: true });

      await expect(archiveCommand.parseAsync(['TEST'], { from: 'user' })).rejects.toThrow(
        'process.exit called'
      );

      expect(mockClient.archiveProject).not.toHaveBeenCalled();
      expect(processExitSpy).toHaveBeenCalledWith(1);
    });
  });

  describe('error handling', () => {
    it('prints error and exits if archiveProject fails', async () => {
      mockClient.archiveProject.mockRejectedValue(new Error('Project not found'));

      await expect(
        archiveCommand.parseAsync(['TEST', '--force'], { from: 'user' })
      ).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.anything(),
        expect.stringContaining('Project not found')
      );
      expect(processExitSpy).toHaveBeenCalledWith(1);
    });
  });
});
