import { createRecentCommand } from '../recent';
import * as utils from '../../../utils/index';
import { createMockAPIClient } from '../../../__tests__/test-utils';
import type { Command } from 'commander';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

const MOCK_CONFIG = {
  version: 2,
  profileId: 'test',
  scope: {
    projects: { mode: 'all', allowedSlugs: [] },
    storage: { mode: 'all' },
  },
  sharedSecret: 'secret',
};

function makeNote(id: string, title: string, daysAgo: number) {
  return {
    id,
    title,
    modified: Date.now() - daysAgo * 24 * 60 * 60 * 1000,
    contentPreview: `Preview of ${title}`,
  };
}

describe('note recent command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let recentCommand: Command;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    recentCommand = createRecentCommand();

    mockClient = createMockAPIClient({
      recentNotes: jest.fn().mockResolvedValue({ notes: [] }),
    });

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: MOCK_CONFIG,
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

  it('calls recentNotes with default hot-mode params', async () => {
    await recentCommand.parseAsync(['node', 'test']);

    expect(mockClient.recentNotes).toHaveBeenCalledWith(
      expect.objectContaining({ days: 7, limit: 20 })
    );
  });

  it('shows recently modified notes in output', async () => {
    mockClient.recentNotes!.mockResolvedValue({
      notes: [makeNote('note-1', 'My Note', 1)],
    });

    await recentCommand.parseAsync(['node', 'test']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    expect(output).toContain('My Note');
  });

  it('uses --hot-days param', async () => {
    await recentCommand.parseAsync(['node', 'test', '--hot-days', '14']);

    expect(mockClient.recentNotes).toHaveBeenCalledWith(expect.objectContaining({ days: 14 }));
  });

  it('uses --limit param', async () => {
    await recentCommand.parseAsync(['node', 'test', '--limit', '5']);

    expect(mockClient.recentNotes).toHaveBeenCalledWith(expect.objectContaining({ limit: 5 }));
  });

  it('calls getColdNotes when --cold flag is used', async () => {
    await recentCommand.parseAsync(['node', 'test', '--cold']);

    expect(mockClient.recentNotes).toHaveBeenCalledWith(
      expect.objectContaining({ cold: true, coldDays: 30 })
    );
  });

  it('uses --cold-days param with --cold', async () => {
    await recentCommand.parseAsync(['node', 'test', '--cold', '--cold-days', '60']);

    expect(mockClient.recentNotes).toHaveBeenCalledWith(
      expect.objectContaining({ cold: true, coldDays: 60 })
    );
  });

  it('outputs JSON when --json flag is used', async () => {
    mockClient.recentNotes!.mockResolvedValue({
      notes: [makeNote('note-1', 'Recent Note', 1)],
    });

    await recentCommand.parseAsync(['node', 'test', '--json']);

    const jsonOutput = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    expect(jsonOutput).toContain('"id"');
    expect(jsonOutput).toContain('"title"');
  });

  it('prints no results message when list is empty', async () => {
    mockClient.recentNotes!.mockResolvedValue({ notes: [] });

    await recentCommand.parseAsync(['node', 'test']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    expect(output).toMatch(/no results|no notes/i);
  });

  it('handles API errors gracefully', async () => {
    mockClient.recentNotes!.mockRejectedValue(new Error('Connection refused'));

    await expect(recentCommand.parseAsync(['node', 'test'])).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Connection refused');
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('shows both hot and cold sections when --hot --cold are both used', async () => {
    mockClient
      .recentNotes!.mockResolvedValueOnce({ notes: [makeNote('hot-1', 'Hot Note', 2)] })
      .mockResolvedValueOnce({ notes: [makeNote('cold-1', 'Cold Note', 45)] });

    await recentCommand.parseAsync(['node', 'test', '--hot', '--cold']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    expect(output).toContain('Hot Note');
    expect(output).toContain('Cold Note');
  });
});
