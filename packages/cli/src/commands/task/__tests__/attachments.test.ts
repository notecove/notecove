import { Command } from 'commander';
import { taskAttachmentsCommand, taskAttachmentCommand } from '../attachments';
import * as utils from '../../../utils/index';
import { createMockAPIClient } from '../../../__tests__/test-utils';
import fs from 'fs';
import path from 'path';
import os from 'os';

// resolveSlugOrExit needs a live client in reality; mocked here so these tests
// only assert that attachments.ts calls it (gh#103: it currently doesn't, so
// a short slug 404s instead of being resolved to the real task ID first).
jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
  getProjectSlug: jest.fn(),
  resolveSlugOrExit: jest.fn(),
}));

const SHORT_SLUG = 'TEST-1';
const RESOLVED_TASK_ID = 'task-id-abc123';

describe('task attachments command (gh#103 slug resolution)', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    mockClient = createMockAPIClient({
      getTaskAttachments: jest.fn().mockResolvedValue({ attachments: [] }),
      downloadTaskAttachment: jest
        .fn()
        .mockResolvedValue({ data: Buffer.from('x'), contentType: 'image/png' }),
    });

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
    (utils.getProjectSlug as jest.Mock).mockReturnValue('TEST');
    (utils.resolveSlugOrExit as jest.Mock).mockResolvedValue(RESOLVED_TASK_ID);

    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
    processExitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit called');
    });
  });

  afterEach(() => {
    jest.clearAllMocks();
    consoleLogSpy.mockRestore();
    processExitSpy.mockRestore();
  });

  describe('task attachments (list)', () => {
    function createTestCommand(): Command {
      const parent = new Command('task');
      parent.addCommand(taskAttachmentsCommand);
      return parent;
    }

    it('resolves a short slug to a task ID before listing attachments', async () => {
      await createTestCommand().parseAsync(['node', 'test', 'attachments', SHORT_SLUG]);

      expect(utils.resolveSlugOrExit).toHaveBeenCalledWith(
        mockClient,
        SHORT_SLUG,
        expect.any(String)
      );
      expect(mockClient.getTaskAttachments).toHaveBeenCalledWith(RESOLVED_TASK_ID);
    });

    it('--json-schema prints the AttachmentListResponseSchema and never calls the client (gh#123)', async () => {
      await createTestCommand().parseAsync([
        'node',
        'test',
        'attachments',
        'unused-id',
        '--json-schema',
      ]);

      const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
      expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(printed.properties.attachments).toBeDefined();
      expect(mockClient.getTaskAttachments).not.toHaveBeenCalled();
    });
  });

  describe('task attachment get', () => {
    function createTestCommand(): Command {
      const parent = new Command('task');
      parent.addCommand(taskAttachmentCommand);
      return parent;
    }

    it('resolves a short slug to a task ID before downloading an attachment', async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'task-attach-get-test-'));
      const outputPath = path.join(tempDir, 'attachment-id-1.png');
      try {
        await createTestCommand().parseAsync([
          'node',
          'test',
          'attachment',
          'get',
          SHORT_SLUG,
          'attachment-id-1',
          '--output',
          outputPath,
        ]);

        expect(utils.resolveSlugOrExit).toHaveBeenCalledWith(
          mockClient,
          SHORT_SLUG,
          expect.any(String)
        );
        expect(mockClient.downloadTaskAttachment).toHaveBeenCalledWith(
          RESOLVED_TASK_ID,
          'attachment-id-1'
        );
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });
  });
});
