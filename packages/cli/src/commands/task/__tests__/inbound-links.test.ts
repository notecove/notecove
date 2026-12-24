import { createInboundLinksCommand } from '../inbound-links';
import * as utils from '../../../utils/index';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
  getProjectSlug: jest.fn().mockReturnValue('WORK'),
  resolveSlugOrExit: jest.fn().mockResolvedValue('task-id-123'),
  coloredDot: jest.fn().mockReturnValue('●'),
}));

describe('task inbound-links command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;
  let command: ReturnType<typeof createInboundLinksCommand>;

  const noteBacklink = {
    id: 'note-backlink-id',
    title: 'A note that links here',
    sdId: 'sd-1',
    folderId: 'folder-1',
    created: 1000000,
    modified: 2000000,
    deleted: false,
    pinned: false,
    contentPreview: 'Some preview text from the note',
    contentText: 'Some preview text from the note body',
  };

  const taskBacklink = {
    id: 'task-backlink-id',
    title: 'A task that links here',
    sdId: 'sd-1',
    folderId: 'folder-1',
    created: 1000000,
    modified: 2000000,
    deleted: false,
    pinned: false,
    contentPreview: 'Task preview text',
    contentText: 'Task preview text body',
    task: {
      projectSlugPrefix: 'WORK',
      stateName: 'Doing',
      stateColor: '#22C55E',
    },
  };

  beforeEach(() => {
    mockClient = {
      getTaskInboundLinks: jest.fn().mockResolvedValue({ backlinks: [] }),
    };

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: {
        version: 2,
        profileId: 'test',
        scope: {
          projects: { mode: 'all', allowedSlugs: [] },
          storage: { mode: 'all' },
        },
        sharedSecret: 'secret',
      },
      path: '/path/to/.notecove',
    });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);
    (utils.resolveSlugOrExit as jest.Mock).mockResolvedValue('task-id-123');

    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
    processExitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit called');
    });

    command = createInboundLinksCommand();
  });

  afterEach(() => {
    jest.clearAllMocks();
    consoleLogSpy.mockRestore();
    consoleErrorSpy.mockRestore();
    processExitSpy.mockRestore();
  });

  it('shows "No inbound links" when result is empty', async () => {
    mockClient.getTaskInboundLinks.mockResolvedValue({ backlinks: [] });

    await command.parseAsync(['node', 'test', 'WORK-abc']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('No inbound links'));
  });

  it('shows note backlinks with title and truncated ID', async () => {
    mockClient.getTaskInboundLinks.mockResolvedValue({ backlinks: [noteBacklink] });

    await command.parseAsync(['node', 'test', 'WORK-abc']);

    const output = consoleLogSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(output).toContain('A note that links here');
    // ID is truncated to 8 chars for display
    expect(output).toContain(noteBacklink.id.slice(0, 8));
  });

  it('shows task backlinks with project prefix and state', async () => {
    mockClient.getTaskInboundLinks.mockResolvedValue({ backlinks: [taskBacklink] });

    await command.parseAsync(['node', 'test', 'WORK-abc']);

    const output = consoleLogSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(output).toContain('A task that links here');
    expect(output).toContain('WORK');
    expect(output).toContain('Doing');
  });

  it('passes --type to the API client', async () => {
    await command.parseAsync(['node', 'test', 'WORK-abc', '--type', 'notes']);

    expect(mockClient.getTaskInboundLinks).toHaveBeenCalledWith('task-id-123', 'notes');
  });

  it('passes all as default type to the API client', async () => {
    await command.parseAsync(['node', 'test', 'WORK-abc']);

    expect(mockClient.getTaskInboundLinks).toHaveBeenCalledWith('task-id-123', 'all');
  });

  it('outputs JSON when --json is passed', async () => {
    mockClient.getTaskInboundLinks.mockResolvedValue({ backlinks: [noteBacklink] });

    await command.parseAsync(['node', 'test', 'WORK-abc', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    const output = JSON.parse(consoleLogSpy.mock.calls[0][0] as string) as unknown;
    expect(output).toEqual({ backlinks: [noteBacklink] });
  });

  it('outputs JSON format schema when --json-format is passed', async () => {
    await command.parseAsync(['node', 'test', 'WORK-abc', '--json-format']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    expect(mockClient.getTaskInboundLinks).not.toHaveBeenCalled();
  });

  it('--json-schema prints the TaskInboundLinksResultSchema and never calls the client (gh#123)', async () => {
    await command.parseAsync(['node', 'test', 'WORK-abc', '--json-schema']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    expect(mockClient.getTaskInboundLinks).not.toHaveBeenCalled();
    const printed = JSON.parse(consoleLogSpy.mock.calls[0][0] as string) as {
      $schema: string;
      properties: Record<string, unknown>;
    };
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.properties.backlinks).toBeDefined();
  });

  it('shows content snippet in human-readable output', async () => {
    mockClient.getTaskInboundLinks.mockResolvedValue({ backlinks: [noteBacklink] });

    await command.parseAsync(['node', 'test', 'WORK-abc']);

    const output = consoleLogSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(output).toContain('Some preview text from the note');
  });

  it('should document the real task.slug field in --json-format output', async () => {
    await command.parseAsync(['node', 'test', 'WORK-abc', '--json-format']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    // The real BacklinkItem.task object includes a `slug` string field
    // (link-repository.ts getBacklinksEnriched), which was missing from the doc.
    expect(output).toMatch(/task\.slug\s+string/);
  });
});
