import { migrateSdMismatchesCommand } from '../migrate-sd-mismatches';
import * as utils from '../../../utils/index';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

const mismatchedTask = {
  id: 'task-1',
  slug: { full: 'WORK-abc', short: 'WORK-abc' },
  title: 'Mismatched task',
  sdId: 'sd-old',
  projectId: 'project-1',
};

const matchingTask = {
  id: 'task-2',
  slug: { full: 'WORK-def', short: 'WORK-def' },
  title: 'Matching task',
  sdId: 'sd-new',
  projectId: 'project-1',
};

const project = {
  id: 'project-1',
  slugPrefix: 'WORK',
  sdId: 'sd-new',
};

describe('task migrate-sd-mismatches command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    mockClient = {
      listTasks: jest.fn().mockResolvedValue([mismatchedTask, matchingTask]),
      listProjects: jest.fn().mockResolvedValue([project]),
      moveTaskToProject: jest.fn().mockResolvedValue(undefined),
    };

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: { version: 2, profileId: 'test' },
      path: '/path/.notecove',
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

  it('actually performs the migration when --json is passed without --dry-run', async () => {
    await migrateSdMismatchesCommand.parseAsync(['node', 'test', '--json']);

    // Regression for gh#123 Phase 12: --json used to return before the
    // migration loop ran, so the fix never actually happened.
    expect(mockClient.moveTaskToProject).toHaveBeenCalledWith('task-1', 'WORK');
  });

  it('reports dryRun: false and a migrated outcome in --json output when migration runs', async () => {
    await migrateSdMismatchesCommand.parseAsync(['node', 'test', '--json']);

    const output = JSON.parse(consoleLogSpy.mock.calls[0]![0] as string) as {
      dryRun: boolean;
      mismatches: Array<{ taskId: string; migrated?: boolean }>;
    };
    expect(output.dryRun).toBe(false);
    expect(output.mismatches[0].migrated).toBe(true);
  });

  it('does not perform the migration when --json and --dry-run are both passed', async () => {
    await migrateSdMismatchesCommand.parseAsync(['node', 'test', '--json', '--dry-run']);

    expect(mockClient.moveTaskToProject).not.toHaveBeenCalled();
    const output = JSON.parse(consoleLogSpy.mock.calls[0]![0] as string) as {
      dryRun: boolean;
      mismatches: Array<{ migrated?: boolean }>;
    };
    expect(output.dryRun).toBe(true);
    expect(output.mismatches[0].migrated).toBeUndefined();
  });

  it('does not perform the migration in text mode with --dry-run', async () => {
    await migrateSdMismatchesCommand.parseAsync(['node', 'test', '--dry-run']);

    expect(mockClient.moveTaskToProject).not.toHaveBeenCalled();
  });

  it('performs the migration in text mode without --dry-run (pre-existing behavior)', async () => {
    await migrateSdMismatchesCommand.parseAsync(['node', 'test']);

    expect(mockClient.moveTaskToProject).toHaveBeenCalledWith('task-1', 'WORK');
  });

  it('reports a failed migration outcome with an error message', async () => {
    mockClient.moveTaskToProject.mockRejectedValue(new Error('move failed'));

    await expect(migrateSdMismatchesCommand.parseAsync(['node', 'test', '--json'])).rejects.toThrow(
      'process.exit called'
    );

    const output = JSON.parse(consoleLogSpy.mock.calls[0]![0] as string) as {
      mismatches: Array<{ migrated?: boolean; error?: string }>;
    };
    expect(output.mismatches[0].migrated).toBe(false);
    expect(output.mismatches[0].error).toBe('move failed');
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('reports no mismatches with dryRun: false when there are none to migrate', async () => {
    mockClient.listTasks.mockResolvedValue([matchingTask]);

    await migrateSdMismatchesCommand.parseAsync(['node', 'test', '--json']);

    const output = JSON.parse(consoleLogSpy.mock.calls[0]![0] as string) as {
      mismatchCount: number;
      mismatches: unknown[];
    };
    expect(output.mismatchCount).toBe(0);
    expect(output.mismatches).toHaveLength(0);
  });

  it('--json-schema prints the MigrateSdMismatchesResultSchema and never calls the client (gh#123)', async () => {
    await migrateSdMismatchesCommand.parseAsync(['node', 'test', '--json-schema']);

    expect(mockClient.listTasks).not.toHaveBeenCalled();
    expect(mockClient.listProjects).not.toHaveBeenCalled();
    const printed = JSON.parse(consoleLogSpy.mock.calls[0]![0] as string) as {
      $schema: string;
      properties: Record<string, unknown>;
    };
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.properties.mismatches).toBeDefined();
    expect(printed.properties.dryRun).toBeDefined();
  });
});
