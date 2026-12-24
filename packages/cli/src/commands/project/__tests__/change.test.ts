import { changeCommand } from '../change';
import * as utils from '../../../utils/index';
import { createMockAPIClient } from '../../../__tests__/test-utils';
import { PROJECT_CHANGE_FORMAT } from '../../../utils/json-format';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('project change command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let client: any;
  let out: jest.SpyInstance;
  let err: jest.SpyInstance;
  const run = (...args: string[]) => changeCommand.parseAsync(['node', 'test', ...args]);

  beforeEach(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (changeCommand as any)._optionValues = {};
    client = createMockAPIClient({
      changeProject: jest.fn().mockResolvedValue({ success: true }),
    });
    (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: {}, path: '/x' });
    (utils.getClient as jest.Mock).mockResolvedValue(client);
    out = jest.spyOn(console, 'log').mockImplementation();
    err = jest.spyOn(console, 'error').mockImplementation();
    jest.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit called');
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  describe('project settings', () => {
    it('sends name, description and default folder as one updateProject', async () => {
      await run('TEST', '--name', 'Renamed', '--description', 'Desc', '--default-folder', 'f1');
      expect(client.changeProject).toHaveBeenCalledTimes(1);
      expect(client.changeProject).toHaveBeenCalledWith('TEST', {
        operation: 'updateProject',
        updates: { name: 'Renamed', description: 'Desc', defaultFolderId: 'f1' },
      });
    });

    it('clears the default folder with --no-default-folder and description with --clear-description', async () => {
      await run('TEST', '--no-default-folder', '--clear-description');
      expect(client.changeProject).toHaveBeenCalledWith('TEST', {
        operation: 'updateProject',
        updates: { description: null, defaultFolderId: null },
      });
    });

    it('sends one setFieldVisibility per --field-visibility', async () => {
      await run('TEST', '--field-visibility', 'assignee=true', '--field-visibility', 'tags=false');
      expect(client.changeProject).toHaveBeenNthCalledWith(1, 'TEST', {
        operation: 'setFieldVisibility',
        field: 'assignee',
        visible: true,
      });
      expect(client.changeProject).toHaveBeenNthCalledWith(2, 'TEST', {
        operation: 'setFieldVisibility',
        field: 'tags',
        visible: false,
      });
    });

    it('combines settings and field visibility', async () => {
      await run('TEST', '--name', 'X', '--field-visibility', 'slug=false');
      expect(client.changeProject).toHaveBeenCalledTimes(2);
    });

    it.each([
      ['no =', ['--field-visibility', 'assignee']],
      ['non-boolean', ['--field-visibility', 'assignee=maybe']],
      ['blank name', ['--name', '  ']],
      ['description + clear', ['--description', 'x', '--clear-description']],
      ['settings + state op', ['--name', 'X', '--remove-state', 's1']],
    ])('rejects %s without calling the server', async (_l, args) => {
      await expect(run('TEST', ...args)).rejects.toThrow('process.exit');
      expect(client.changeProject).not.toHaveBeenCalled();
    });

    it('--json prints each response', async () => {
      client.changeProject.mockResolvedValue({
        success: true,
        fieldVisibility: {
          slug: false,
          typeBadge: true,
          tags: true,
          folderPath: true,
          priority: true,
          modifiedTime: true,
          relationships: true,
          discussion: true,
          assignee: false,
        },
      });
      await run('TEST', '--field-visibility', 'slug=false', '--json');
      expect(JSON.parse(out.mock.calls[0]![0] as string).fieldVisibility.slug).toBe(false);
    });
  });

  it('still handles state operations', async () => {
    await run('TEST', '--remove-state', 's1');
    expect(client.changeProject).toHaveBeenCalledWith('TEST', {
      operation: 'removeState',
      stateId: 's1',
    });
  });

  it('--json-format prints the schema without a slug or server', async () => {
    await run('--json-format');
    expect(out).toHaveBeenCalledWith(PROJECT_CHANGE_FORMAT);
    expect(utils.getClient).not.toHaveBeenCalled();
  });

  it('requires an operation', async () => {
    await expect(run('TEST')).rejects.toThrow('process.exit');
    expect(err.mock.calls.flat().join(' ')).toContain('--name');
  });

  it('--json-schema prints the schema for one response document, without a slug or server', async () => {
    await run('--json-schema');
    expect(utils.getClient).not.toHaveBeenCalled();
    const printed = JSON.parse(out.mock.calls[0]![0] as string);
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.additionalProperties).toBe(false);
    expect(printed.properties).toHaveProperty('success');
    expect(printed.properties).toHaveProperty('fieldVisibility');
  });
});
