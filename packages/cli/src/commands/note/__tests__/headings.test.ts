import { headingsCommand } from '../headings';
import * as utils from '../../../utils/index';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('note headings command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;

  beforeEach(() => {
    mockClient = {
      getNoteHeadings: jest.fn().mockResolvedValue({ headings: [] }),
    };

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: {
        version: 2,
        profileId: 'test',
        scope: {
          projects: { mode: 'allowlist', allowedSlugs: ['TEST'] },
          storage: { mode: 'none' },
        },
        sharedSecret: 'secret',
        projectSlugPrefix: 'TEST',
      },
      path: '/path/to/.notecove',
    });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
  });

  afterEach(() => {
    jest.clearAllMocks();
    consoleLogSpy.mockRestore();
  });

  it('shows "No headings" message when the note has none', async () => {
    await headingsCommand.parseAsync(['node', 'test', 'note-1']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('No headings'));
  });

  it('lists headings with indentation by level in human-readable output', async () => {
    mockClient.getNoteHeadings.mockResolvedValue({
      headings: [
        { id: 'h_abc12345', text: 'Top Heading', level: 1 },
        { id: 'h_def67890', text: 'Sub Heading', level: 2 },
      ],
    });

    await headingsCommand.parseAsync(['node', 'test', 'note-1']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((c) => c.join(' ')).join('\n');
    expect(output).toContain('h_abc12345');
    expect(output).toContain('Top Heading');
    expect(output).toContain('h_def67890');
    expect(output).toContain('Sub Heading');
  });

  it('outputs the real { headings: Heading[] } shape when --json is passed', async () => {
    const headings = [{ id: 'h_abc12345', text: 'Top Heading', level: 1 }];
    mockClient.getNoteHeadings.mockResolvedValue({ headings });

    await headingsCommand.parseAsync(['node', 'test', 'note-1', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    const parsed = JSON.parse(consoleLogSpy.mock.calls[0][0] as string) as unknown;
    expect(parsed).toEqual({ headings });
  });

  it('--json-schema prints the NoteHeadingsResultSchema and never calls the client (gh#123)', async () => {
    await headingsCommand.parseAsync(['node', 'test', 'note-1', '--json-schema']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    expect(mockClient.getNoteHeadings).not.toHaveBeenCalled();
    const printed = JSON.parse(consoleLogSpy.mock.calls[0][0] as string) as {
      $schema: string;
      properties: Record<string, unknown>;
    };
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.properties.headings).toBeDefined();
  });

  it('should document the real Heading[] field set in --json-format output', async () => {
    await headingsCommand.parseAsync(['node', 'test', 'note-1', '--json-format']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    expect(mockClient.getNoteHeadings).not.toHaveBeenCalled();

    const output = (consoleLogSpy.mock.calls as string[][]).map((c) => c.join(' ')).join('\n');
    expect(output).toMatch(/headings\[\]\.id/);
    expect(output).toMatch(/headings\[\]\.text/);
    expect(output).toMatch(/headings\[\]\.level/);
  });
});
