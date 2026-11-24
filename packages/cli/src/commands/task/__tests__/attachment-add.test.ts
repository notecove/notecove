import * as utils from '../../../utils/index';
import { createMockAPIClient } from '../../../__tests__/test-utils';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { createAttachmentAddCommand } from '../../note/attachment-add';
import type { Command } from 'commander';

// gh#103-adjacent gap: task attachment add currently passes the raw CLI
// argument straight through to uploadTaskAttachment instead of resolving a
// short slug to a real task ID first (the way task show does).
jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
  getProjectSlug: jest.fn(),
  resolveSlugOrExit: jest.fn(),
}));

const mockConfig = {
  config: {
    version: 2,
    profileId: 'test',
    scope: { projects: { mode: 'allowlist', allowedSlugs: ['TEST'] }, storage: { mode: 'none' } },
    sharedSecret: 'secret',
    projectSlugPrefix: 'TEST',
  },
  path: '/path/to/.notecove',
};

const SHORT_SLUG = 'TEST-1';
const RESOLVED_TASK_ID = 'task-id-abc123';

describe('task attachment add command (gh#103 slug resolution)', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let cmd: Command;
  let consoleLogSpy: jest.SpyInstance;
  let tempDir: string;
  let testFile: string;

  beforeEach(() => {
    cmd = createAttachmentAddCommand('task');
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'task-attach-add-test-'));
    testFile = path.join(tempDir, 'photo.png');
    fs.writeFileSync(testFile, Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    mockClient = createMockAPIClient({
      uploadTaskAttachment: jest.fn().mockResolvedValue({
        attachmentId: 'abc123def456ghi789jkl012mn',
        filename: 'photo.png',
        mimeType: 'image/png',
        size: 4,
        sdId: 'sd-test-123',
      }),
    });

    (utils.getConfigOrFail as jest.Mock).mockReturnValue(mockConfig);
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);
    (utils.getProjectSlug as jest.Mock).mockReturnValue('TEST');
    (utils.resolveSlugOrExit as jest.Mock).mockResolvedValue(RESOLVED_TASK_ID);

    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
    jest.spyOn(console, 'error').mockImplementation();
    jest.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit called');
    });
  });

  afterEach(() => {
    jest.clearAllMocks();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('resolves a short slug to a task ID before uploading', async () => {
    await cmd.parseAsync([SHORT_SLUG, testFile], { from: 'user' });

    expect(utils.resolveSlugOrExit).toHaveBeenCalledWith(
      mockClient,
      SHORT_SLUG,
      expect.any(String)
    );
    expect(mockClient.uploadTaskAttachment).toHaveBeenCalledWith(
      RESOLVED_TASK_ID,
      testFile,
      'image/png'
    );
    expect(consoleLogSpy).toHaveBeenCalledWith('![photo.png](abc123def456ghi789jkl012mn)');
  });
});
