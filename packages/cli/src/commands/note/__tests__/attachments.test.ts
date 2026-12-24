import { Command } from 'commander';
import { attachmentsCommand } from '../attachments';
import * as utils from '../../../utils/index';
import { createMockAPIClient } from '../../../__tests__/test-utils';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('note attachments command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;

  function createTestCommand(): Command {
    const parent = new Command('note');
    parent.addCommand(attachmentsCommand);
    return parent;
  }

  beforeEach(() => {
    mockClient = createMockAPIClient({
      getNoteAttachments: jest.fn().mockResolvedValue({
        attachments: [
          {
            type: 'image',
            attachmentId: 'abc123def456ghi789jkl012mn',
            filename: 'photo.png',
            anchored: true,
            markdownRef: '![photo.png](abc123def456ghi789jkl012mn)',
          },
        ],
      }),
    });

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: {
        version: 2,
        profileId: 'test',
        scope: { projects: { mode: 'all', allowedSlugs: [] }, storage: { mode: 'all' } },
        sharedSecret: 'secret',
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

  it('lists attachments for a note', async () => {
    await createTestCommand().parseAsync(['node', 'test', 'attachments', 'note-1']);

    expect(mockClient.getNoteAttachments).toHaveBeenCalledWith('note-1');
    const output = (consoleLogSpy.mock.calls as string[][]).map((c) => c.join(' ')).join('\n');
    expect(output).toContain('photo.png');
  });

  it('outputs JSON matching AttachmentListResponseSchema when --json is passed', async () => {
    await createTestCommand().parseAsync(['node', 'test', 'attachments', 'note-1', '--json']);

    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]) as {
      attachments: Array<{ anchored: boolean; markdownRef: string }>;
    };
    expect(printed.attachments[0].anchored).toBe(true);
    expect(printed.attachments[0].markdownRef).toBe('![photo.png](abc123def456ghi789jkl012mn)');
  });

  it('--json-schema prints the AttachmentListResponseSchema and never calls the client (gh#123)', async () => {
    await createTestCommand().parseAsync([
      'node',
      'test',
      'attachments',
      'unused-id',
      '--json-schema',
    ]);

    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]) as {
      $schema: string;
      properties: Record<string, unknown>;
    };
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.properties.attachments).toBeDefined();
    expect(mockClient.getNoteAttachments).not.toHaveBeenCalled();
  });
});
