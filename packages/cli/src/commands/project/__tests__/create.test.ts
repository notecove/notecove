import { createCommand } from '../create';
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
    projects: { mode: 'allowlist', allowedSlugs: ['MYPROJ'] },
    storage: { mode: 'none' },
  },
  sharedSecret: 'secret',
};

describe('project create command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    mockClient = createMockAPIClient({
      createProject: jest.fn().mockResolvedValue({
        id: 'proj-1',
        slugPrefix: 'MYPROJ',
        name: 'My Project',
      }),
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

  it('auto-uppercases a lowercase slug', async () => {
    await createCommand.parseAsync(['node', 'test', 'My Project', '--slug', 'myproj']);

    expect(mockClient.createProject).toHaveBeenCalledWith(
      expect.objectContaining({ slugPrefix: 'MYPROJ' })
    );
  });

  it('strips underscores and uppercases', async () => {
    await createCommand.parseAsync(['node', 'test', 'My Project', '--slug', 'my_proj']);

    expect(mockClient.createProject).toHaveBeenCalledWith(
      expect.objectContaining({ slugPrefix: 'MYPROJ' })
    );
  });

  it('passes already-uppercase slug unchanged', async () => {
    await createCommand.parseAsync(['node', 'test', 'My Project', '--slug', 'MYPROJ']);

    expect(mockClient.createProject).toHaveBeenCalledWith(
      expect.objectContaining({ slugPrefix: 'MYPROJ' })
    );
  });

  it('strips special characters when uppercasing', async () => {
    await createCommand.parseAsync(['node', 'test', 'My Project', '--slug', 'my-proj']);

    expect(mockClient.createProject).toHaveBeenCalledWith(
      expect.objectContaining({ slugPrefix: 'MYPROJ' })
    );
  });

  it('prints success message with slug prefix', async () => {
    await createCommand.parseAsync(['node', 'test', 'My Project', '--slug', 'myproj']);

    const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join(' ')).join('\n');
    expect(output).toContain('MYPROJ');
  });

  it('prints error and exits on failure', async () => {
    mockClient.createProject.mockRejectedValue(new Error('Slug already in use'));

    await expect(
      createCommand.parseAsync(['node', 'test', 'My Project', '--slug', 'myproj'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('Slug already in use')
    );
  });
});
