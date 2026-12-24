import { renameCommand } from '../rename';
import * as utils from '../../../utils/index';
import { createMockAPIClient } from '../../../__tests__/test-utils';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('sd rename command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let client: any;
  let consoleLogSpy: jest.SpyInstance;

  beforeEach(() => {
    client = createMockAPIClient({
      renameStorageDir: jest.fn().mockResolvedValue({ id: 'sd-1', name: 'New Name', path: '/w' }),
    });

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: {}, path: '/x' });
    (utils.getClient as jest.Mock).mockResolvedValue(client);
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
  });

  afterEach(() => {
    jest.clearAllMocks();
    consoleLogSpy.mockRestore();
  });

  it('renames the storage directory and prints JSON matching SdBasicInfoSchema when --json is passed', async () => {
    await renameCommand.parseAsync(['node', 'test', 'sd-1', 'New Name', '--json']);

    expect(client.renameStorageDir).toHaveBeenCalledWith('sd-1', 'New Name');
    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]) as {
      id: string;
      name: string;
      path: string;
    };
    expect(printed).toEqual({ id: 'sd-1', name: 'New Name', path: '/w' });
  });

  it('--json-schema prints the SdBasicInfoSchema and never calls the client (gh#123)', async () => {
    await renameCommand.parseAsync(['node', 'test', 'unused-id', 'unused-name', '--json-schema']);

    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]) as {
      $schema: string;
      properties: Record<string, unknown>;
    };
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.properties.id).toBeDefined();
    expect(printed.properties.name).toBeDefined();
    expect(printed.properties.path).toBeDefined();
    expect(client.renameStorageDir).not.toHaveBeenCalled();
  });
});
