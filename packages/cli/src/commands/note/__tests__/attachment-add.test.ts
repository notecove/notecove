import * as utils from '../../../utils/index';
import { createMockAPIClient } from '../../../__tests__/test-utils';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { createAttachmentAddCommand } from '../attachment-add';
import type { Command } from 'commander';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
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

describe('note attachment add command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let cmd: Command;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let tempDir: string;
  let testFile: string;

  beforeEach(() => {
    cmd = createAttachmentAddCommand('note');
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'attach-add-test-'));
    testFile = path.join(tempDir, 'photo.png');
    fs.writeFileSync(testFile, Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    mockClient = createMockAPIClient({
      uploadNoteAttachment: jest.fn().mockResolvedValue({
        attachmentId: 'abc123def456ghi789jkl012mn',
        filename: 'photo.png',
        mimeType: 'image/png',
        size: 4,
        sdId: 'sd-test-123',
      }),
    });

    (utils.getConfigOrFail as jest.Mock).mockReturnValue(mockConfig);
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
    jest.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit called');
    });
  });

  afterEach(() => {
    jest.clearAllMocks();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('uploads the file and outputs a markdown image reference', async () => {
    await cmd.parseAsync(['note-id-1', testFile], { from: 'user' });

    expect(mockClient.uploadNoteAttachment).toHaveBeenCalledWith(
      'note-id-1',
      testFile,
      'image/png'
    );
    expect(consoleLogSpy).toHaveBeenCalledWith('![photo.png](abc123def456ghi789jkl012mn)');
  });

  it('uses --mime-type override when provided', async () => {
    await cmd.parseAsync(['note-id-1', testFile, '--mime-type', 'image/webp'], { from: 'user' });

    expect(mockClient.uploadNoteAttachment).toHaveBeenCalledWith(
      'note-id-1',
      testFile,
      'image/webp'
    );
  });

  it('outputs JSON with full shape including sdId when --json flag is given', async () => {
    await cmd.parseAsync(['note-id-1', testFile, '--json'], { from: 'user' });

    const output = JSON.parse(consoleLogSpy.mock.calls[0][0] as string) as Record<string, unknown>;
    expect(output).toMatchObject({
      attachmentId: 'abc123def456ghi789jkl012mn',
      filename: 'photo.png',
      mimeType: 'image/png',
      size: 4,
      sdId: 'sd-test-123',
    });
    expect(typeof output['markdownRef']).toBe('string');
  });

  it('exits with error when file does not exist', async () => {
    await expect(
      cmd.parseAsync(['note-id-1', '/nonexistent/file.png'], { from: 'user' })
    ).rejects.toThrow('process.exit called');
    expect(consoleErrorSpy).toHaveBeenCalled();
  });

  it('prints a clean error and exits non-zero when the upload is rejected (e.g. too large)', async () => {
    mockClient.uploadNoteAttachment.mockRejectedValue(
      new Error('FILE_TOO_LARGE: File exceeds the 1 MB limit (2.0 MB)')
    );

    await expect(cmd.parseAsync(['note-id-1', testFile], { from: 'user' })).rejects.toThrow(
      'process.exit called'
    );

    const printed = consoleErrorSpy.mock.calls.map((c) => String(c[0])).join('\n');
    expect(printed).toContain('FILE_TOO_LARGE');
  });

  it('detects MIME type from .pdf extension', async () => {
    const pdfFile = path.join(tempDir, 'doc.pdf');
    fs.writeFileSync(pdfFile, '%PDF-1.4');

    mockClient.uploadNoteAttachment.mockResolvedValue({
      attachmentId: 'abc123def456ghi789jkl012mn',
      filename: 'doc.pdf',
      mimeType: 'application/pdf',
      size: 8,
      sdId: 'sd-test-123',
    });

    await cmd.parseAsync(['note-id-1', pdfFile], { from: 'user' });

    expect(mockClient.uploadNoteAttachment).toHaveBeenCalledWith(
      'note-id-1',
      pdfFile,
      'application/pdf'
    );
    // PDF uses link syntax, not image syntax
    expect(consoleLogSpy).toHaveBeenCalledWith('[doc.pdf](abc123def456ghi789jkl012mn)');
  });

  it('--json-schema prints the AttachmentAddResultSchema and never calls the client (gh#123)', async () => {
    await cmd.parseAsync(['note-id-1', 'unused-file.png', '--json-schema'], { from: 'user' });

    const printed = JSON.parse(consoleLogSpy.mock.calls[0][0] as string) as {
      $schema: string;
      properties: Record<string, unknown>;
    };
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.properties.markdownRef).toBeDefined();
    expect(mockClient.uploadNoteAttachment).not.toHaveBeenCalled();
  });

  it('outputs link ref for non-image files', async () => {
    const csvFile = path.join(tempDir, 'data.csv');
    fs.writeFileSync(csvFile, 'a,b,c');

    mockClient.uploadNoteAttachment.mockResolvedValue({
      attachmentId: 'abc123def456ghi789jkl012mn',
      filename: 'data.csv',
      mimeType: 'text/csv',
      size: 5,
      sdId: 'sd-test-123',
    });

    await cmd.parseAsync(['note-id-1', csvFile], { from: 'user' });

    expect(consoleLogSpy).toHaveBeenCalledWith('[data.csv](abc123def456ghi789jkl012mn)');
  });
});
