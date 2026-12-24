import { readyCommand } from '../ready';
import * as utils from '../../../utils/index';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
  getProjectSlug: jest.fn(),
  groupBy: jest.requireActual('../../../utils/index').groupBy,
}));

const mockConfig = {
  version: 2,
  profileId: 'test',
  scope: {
    projects: { mode: 'allowlist', allowedSlugs: ['TEST'] },
    storage: { mode: 'none' },
  },
  sharedSecret: 'secret',
  projectSlugPrefix: 'TEST',
};

const fullTask = {
  id: 'task-1',
  title: 'Test Task',
  sdId: 'sd-1',
  folderId: 'folder-1',
  created: 1700000000000,
  modified: 1700000000000,
  deleted: false,
  pinned: false,
  projectId: 'proj-1',
  projectSlugPrefix: 'TEST',
  stateId: 'state-1',
  priority: 3,
  typeId: null,
  typeIds: [],
  parentTaskId: null,
  position: null,
  listPosition: 'a0',
  folderListPosition: null,
  assigneeId: null,
  contentPreview: 'Some preview text',
  slug: {
    full: 'TEST-abc:defghijklmnopqrs',
    short: 'TEST-abc',
    uniquePrefix: 'abc',
    rest: 'defghijklmnopqrs',
  },
  stateName: 'To Do',
  stateColor: '#22C55E',
  isTerminal: false,
  typeNames: [],
  childCount: 0,
  hasGrandchildren: false,
  hasGreatGrandchildren: false,
  hasUncompletedBlockers: false,
  blockerCount: 0,
  discoveredFromCount: 0,
  commentCount: 0,
  state: {
    id: 'state-1',
    name: 'To Do',
    color: '#22C55E',
    isTerminal: false,
  },
};

describe('task ready command', () => {
  let mockClient: { getReadyTasks: jest.Mock };
  let consoleLogSpy: jest.SpyInstance;

  beforeEach(() => {
    mockClient = {
      getReadyTasks: jest.fn().mockResolvedValue([]),
    };

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: mockConfig,
      path: '/path/to/.notecove',
    });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);
    (utils.getProjectSlug as jest.Mock).mockReturnValue('TEST');

    readyCommand.setOptionValue('json', undefined);
    readyCommand.setOptionValue('jsonSchema', undefined);

    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
  });

  afterEach(() => {
    jest.clearAllMocks();
    consoleLogSpy.mockRestore();
  });

  it('should emit a valid JSON Schema when --json-schema flag is used', async () => {
    await readyCommand.parseAsync(['node', 'test', '--json-schema']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.type).toBe('array');
    expect(printed.items.additionalProperties).toBe(false);
  });

  it('should print --json output validated through printJson() with no data loss for a full realistic TaskCache-shaped fixture', async () => {
    mockClient.getReadyTasks.mockResolvedValue([fullTask]);

    await readyCommand.parseAsync(['node', 'test', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
    expect(printed).toEqual([fullTask]);
  });
});
