import { exportCommand } from '../export.js';
import * as utils from '../../../utils/index.js';
import { createMockAPIClient } from '../../../__tests__/test-utils.js';
import fs from 'fs';
import os from 'os';
import path from 'path';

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
  },
  path: '/path/to/.notecove',
};

const FAKE_DOCX = Buffer.from('PK\x03\x04fake-docx-bytes');
const DOCX_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

describe('note export command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;
  let stdoutWriteSpy: jest.SpyInstance;
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'note-export-test-'));

    mockClient = createMockAPIClient({
      requestBinary: jest
        .fn()
        .mockResolvedValue({ data: FAKE_DOCX, contentType: DOCX_CONTENT_TYPE }),
      listNotes: jest.fn().mockResolvedValue({ notes: [] }),
    });

    (utils.getConfigOrFail as jest.Mock).mockReturnValue(mockConfig);
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
    processExitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit called');
    });
    stdoutWriteSpy = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    jest.clearAllMocks();
    consoleLogSpy.mockRestore();
    consoleErrorSpy.mockRestore();
    processExitSpy.mockRestore();
    stdoutWriteSpy.mockRestore();
    fs.rmSync(tempDir, { recursive: true, force: true });
    // Reset commander option state
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (exportCommand as any)._optionValues = {};
  });

  // ---------------------------------------------------------------------------
  // Single note — stdout
  // ---------------------------------------------------------------------------

  it('streams DOCX bytes to stdout when no --output given', async () => {
    await exportCommand.parseAsync(['node', 'test', '--format', 'docx', 'note-abc']);

    expect(mockClient.requestBinary).toHaveBeenCalledWith('/cli/notes/note-abc/export/docx');
    expect(stdoutWriteSpy).toHaveBeenCalledWith(FAKE_DOCX);
    expect(consoleLogSpy).not.toHaveBeenCalled();
  });

  // ---------------------------------------------------------------------------
  // Single note — --output file
  // ---------------------------------------------------------------------------

  it('writes to file and prints JSON {"saved": path} when --output is given', async () => {
    const outputPath = path.join(tempDir, 'out.docx');

    await exportCommand.parseAsync([
      'node',
      'test',
      '--format',
      'docx',
      'note-abc',
      '--output',
      outputPath,
    ]);

    expect(mockClient.requestBinary).toHaveBeenCalledWith('/cli/notes/note-abc/export/docx');
    expect(stdoutWriteSpy).not.toHaveBeenCalled();

    const written = fs.readFileSync(outputPath);
    expect(written).toEqual(FAKE_DOCX);

    const output = consoleLogSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(output) as { saved: string };
    expect(parsed.saved).toBe(path.resolve(outputPath));
  });

  // ---------------------------------------------------------------------------
  // Format validation
  // ---------------------------------------------------------------------------

  it('errors on unsupported --format value', async () => {
    await expect(
      exportCommand.parseAsync(['node', 'test', '--format', 'pdf', 'note-abc'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('unsupported format'));
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  // ---------------------------------------------------------------------------
  // Missing ID (single mode)
  // ---------------------------------------------------------------------------

  it('errors when note ID is missing and --folder not provided', async () => {
    await expect(exportCommand.parseAsync(['node', 'test', '--format', 'docx'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('id'));
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  // ---------------------------------------------------------------------------
  // Batch — --folder + --output-dir
  // ---------------------------------------------------------------------------

  it('batch: exports each note in folder and prints JSON summary', async () => {
    mockClient.listNotes.mockResolvedValue({
      notes: [
        { id: 'note-1', title: 'Note One' },
        { id: 'note-2', title: 'Note Two' },
      ],
    });

    await exportCommand.parseAsync([
      'node',
      'test',
      '--format',
      'docx',
      '--folder',
      'folder-xyz',
      '--output-dir',
      tempDir,
    ]);

    expect(mockClient.listNotes).toHaveBeenCalledWith({ folderId: 'folder-xyz' });
    expect(mockClient.requestBinary).toHaveBeenCalledTimes(2);
    expect(mockClient.requestBinary).toHaveBeenCalledWith('/cli/notes/note-1/export/docx');
    expect(mockClient.requestBinary).toHaveBeenCalledWith('/cli/notes/note-2/export/docx');

    const files = fs.readdirSync(tempDir);
    expect(files).toHaveLength(2);
    expect(files.some((f) => f.endsWith('.docx'))).toBe(true);

    const summary = JSON.parse(consoleLogSpy.mock.calls[0][0] as string) as {
      exported: number;
      errors: string[];
    };
    expect(summary.exported).toBe(2);
    expect(summary.errors).toHaveLength(0);
  });

  it('batch: errors when --folder given without --output-dir', async () => {
    await expect(
      exportCommand.parseAsync(['node', 'test', '--format', 'docx', '--folder', 'folder-xyz'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('--output-dir'));
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('batch: continues on individual note failure and reports errors in summary', async () => {
    mockClient.listNotes.mockResolvedValue({
      notes: [
        { id: 'note-fail', title: 'Failing Note' },
        { id: 'note-ok', title: 'Good Note' },
      ],
    });
    mockClient.requestBinary
      .mockRejectedValueOnce(new Error('note conversion failed'))
      .mockResolvedValueOnce({ data: FAKE_DOCX, contentType: DOCX_CONTENT_TYPE });

    await exportCommand.parseAsync([
      'node',
      'test',
      '--format',
      'docx',
      '--folder',
      'f',
      '--output-dir',
      tempDir,
    ]);

    const summary = JSON.parse(consoleLogSpy.mock.calls[0][0] as string) as {
      exported: number;
      errors: string[];
    };
    expect(summary.exported).toBe(1);
    expect(summary.errors).toHaveLength(1);
    expect(summary.errors[0]).toContain('note-fail');
  });

  // ---------------------------------------------------------------------------
  // API error (single note)
  // ---------------------------------------------------------------------------

  it('prints error and exits when requestBinary fails', async () => {
    mockClient.requestBinary.mockRejectedValue(new Error('note not found'));

    await expect(
      exportCommand.parseAsync(['node', 'test', '--format', 'docx', 'note-missing'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('note not found')
    );
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });
});
