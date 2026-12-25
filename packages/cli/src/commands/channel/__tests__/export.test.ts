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

const FAKE_MARKDOWN = Buffer.from('# general\n\n**alice** (2024-01-01T00:00:00.000Z):\nhello\n');
const MARKDOWN_CONTENT_TYPE = 'text/markdown';
const FAKE_JSON = Buffer.from(JSON.stringify({ channel: { id: 'chan-1' }, messages: [] }));
const JSON_CONTENT_TYPE = 'application/json';

describe('channel export command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;
  let stdoutWriteSpy: jest.SpyInstance;
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'channel-export-test-'));

    mockClient = createMockAPIClient({
      requestBinary: jest
        .fn()
        .mockResolvedValue({ data: FAKE_MARKDOWN, contentType: MARKDOWN_CONTENT_TYPE }),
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
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (exportCommand as any)._optionValues = {};
  });

  it('streams markdown transcript bytes to stdout when no --output given', async () => {
    await exportCommand.parseAsync(['node', 'test', '--format', 'markdown', 'chan-1']);

    expect(mockClient.requestBinary).toHaveBeenCalledWith('/cli/channels/chan-1/export/markdown');
    expect(stdoutWriteSpy).toHaveBeenCalledWith(FAKE_MARKDOWN);
    expect(consoleLogSpy).not.toHaveBeenCalled();
  });

  it('streams json transcript bytes to stdout for --format json', async () => {
    mockClient.requestBinary.mockResolvedValue({ data: FAKE_JSON, contentType: JSON_CONTENT_TYPE });

    await exportCommand.parseAsync(['node', 'test', '--format', 'json', 'chan-1']);

    expect(mockClient.requestBinary).toHaveBeenCalledWith('/cli/channels/chan-1/export/json');
    expect(stdoutWriteSpy).toHaveBeenCalledWith(FAKE_JSON);
  });

  it('writes to file and prints JSON {"saved": path} when --output is given', async () => {
    const outputPath = path.join(tempDir, 'out.md');

    await exportCommand.parseAsync([
      'node',
      'test',
      '--format',
      'markdown',
      'chan-1',
      '--output',
      outputPath,
    ]);

    expect(mockClient.requestBinary).toHaveBeenCalledWith('/cli/channels/chan-1/export/markdown');
    expect(stdoutWriteSpy).not.toHaveBeenCalled();

    const written = fs.readFileSync(outputPath);
    expect(written).toEqual(FAKE_MARKDOWN);

    const output = consoleLogSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(output) as { saved: string };
    expect(parsed.saved).toBe(path.resolve(outputPath));
  });

  it('errors on unsupported --format value', async () => {
    await expect(
      exportCommand.parseAsync(['node', 'test', '--format', 'docx', 'chan-1'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('unsupported format'));
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('prints error and exits when requestBinary fails', async () => {
    mockClient.requestBinary.mockRejectedValue(new Error('channel not found'));

    await expect(
      exportCommand.parseAsync(['node', 'test', '--format', 'markdown', 'chan-missing'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('channel not found')
    );
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });
});
