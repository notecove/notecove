import { createCreateCommand } from '../create';
import * as utils from '../../../utils/index';
import * as contentSource from '../../../utils/content-source';
import type { Command } from 'commander';
import fs from 'fs';
import path from 'path';
import os from 'os';

jest.mock('../../../utils/content-source', () => {
  const actual = jest.requireActual('../../../utils/content-source');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
  return { readContentFromPath: jest.fn(actual.readContentFromPath) };
});

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
  getProjectSlug: jest.fn(),
  resolveSlugOrExit: jest.fn(),
  resolveSlugsOrExit: jest.fn(),
}));

const mockConfig = {
  version: 2,
  profileId: 'test',
  scope: {
    projects: { mode: 'allowlist', allowedSlugs: ['TEST'] },
    storage: { mode: 'none' },
  },
  sharedSecret: 'secret',
  projectSlugPrefix: 'TEST',
};

const mockTask = {
  id: 'task-id-abc123',
  title: 'Test Task',
  sdId: 'sd-1',
  folderId: null,
  created: 1700000000000,
  modified: 1700000000000,
  deleted: false,
  pinned: false,
  projectId: 'proj-1',
  projectSlugPrefix: 'TEST',
  stateId: 'state-1',
  priority: 3,
  typeId: null,
  typeIds: [],
  parentTaskId: null,
  position: null,
  listPosition: 'a0',
  folderListPosition: null,
  assigneeId: null,
  contentPreview: '',
  slug: { full: 'TEST-abc:123', short: 'TEST-abc', uniquePrefix: 'abc', rest: '123' },
  stateName: 'Todo',
  stateColor: '#22C55E',
  isTerminal: false,
  typeNames: [],
  childCount: 0,
  hasGrandchildren: false,
  hasGreatGrandchildren: false,
  hasUncompletedBlockers: false,
  blockerCount: 0,
  discoveredFromCount: 0,
  commentCount: 0,
  state: { id: 'state-1', name: 'Todo', color: '#22C55E', isTerminal: false },
};

describe('task create command', () => {
  let createCommand: Command;
  let mockClient: {
    createTask: jest.Mock;
    addBlockingTask: jest.Mock;
    addDiscoveredFrom: jest.Mock;
  };
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;
  let tempDir: string;

  beforeEach(() => {
    createCommand = createCreateCommand();

    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'task-create-test-'));

    mockClient = {
      createTask: jest.fn().mockResolvedValue(mockTask),
      addBlockingTask: jest.fn().mockResolvedValue({}),
      addDiscoveredFrom: jest.fn().mockResolvedValue({}),
    };

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: mockConfig,
      path: '/path/to/.notecove',
    });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);
    (utils.getProjectSlug as jest.Mock).mockReturnValue('TEST');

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

    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  });

  it('should create a task with human-readable output by default', async () => {
    await createCommand.parseAsync(['node', 'test', 'Test Task']);

    expect(mockClient.createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Test Task',
        projectSlugPrefix: 'TEST',
      })
    );
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Task created'));
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Test Task'));
  });

  it('should output JSON when --json flag is used', async () => {
    await createCommand.parseAsync(['node', 'test', 'Test Task', '--json']);

    expect(mockClient.createTask).toHaveBeenCalled();
    const jsonOutput = consoleLogSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(jsonOutput) as Record<string, unknown>;
    expect(parsed.id).toBe('task-id-abc123');
    expect((parsed.slug as Record<string, unknown>).full).toBe('TEST-abc:123');
    expect(parsed.title).toBe('Test Task');
  });

  it('should not output human-readable text when --json is used', async () => {
    await createCommand.parseAsync(['node', 'test', 'Test Task', '--json']);

    // Should only have one console.log call (the JSON output)
    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    // The single call should be valid JSON
    expect(() => {
      JSON.parse(consoleLogSpy.mock.calls[0][0] as string);
    }).not.toThrow();
  });

  it('should handle API errors gracefully', async () => {
    mockClient.createTask.mockRejectedValue(new Error('Server error'));

    await expect(createCommand.parseAsync(['node', 'test', 'Failing Task'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Server error');
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should create a task with content from file', async () => {
    const testFile = path.join(tempDir, 'task-content.md');
    fs.writeFileSync(testFile, '# Task Description\n\nContent from file', 'utf-8');

    await createCommand.parseAsync(['node', 'test', 'File Task', '--content-file', testFile]);

    expect(mockClient.createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'File Task',
        content: '# Task Description\n\nContent from file',
      })
    );
  });

  it('should respect --content-format when using --content-file', async () => {
    const testFile = path.join(tempDir, 'task-content.md');
    fs.writeFileSync(testFile, '# Markdown content', 'utf-8');

    await createCommand.parseAsync([
      'node',
      'test',
      'Formatted Task',
      '--content-file',
      testFile,
      '--content-format',
      'markdown',
    ]);

    expect(mockClient.createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        content: '# Markdown content',
        contentFormat: 'markdown',
      })
    );
  });

  it('should error when both --content and --content-file are specified', async () => {
    const testFile = path.join(tempDir, 'test.md');
    fs.writeFileSync(testFile, 'File content', 'utf-8');

    await expect(
      createCommand.parseAsync([
        'node',
        'test',
        'My Task',
        '--content',
        'Inline content',
        '--content-file',
        testFile,
      ])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining('Cannot specify both --content and --content-file')
    );
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should pass --assignee to createTask', async () => {
    await createCommand.parseAsync(['node', 'test', 'My Task', '--assignee', '@drew']);

    expect(mockClient.createTask).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'My Task', assigneeId: '@drew' })
    );
  });

  it('should error when --content-file points to a nonexistent file', async () => {
    await expect(
      createCommand.parseAsync([
        'node',
        'test',
        'My Task',
        '--content-file',
        '/nonexistent/file.md',
      ])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining('Failed to read file'),
      expect.anything()
    );
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should create task with stdin content when --content-file is -', async () => {
    (contentSource.readContentFromPath as jest.Mock).mockResolvedValueOnce('Content from stdin');

    await createCommand.parseAsync(['node', 'test', 'Stdin Task', '--content-file', '-']);

    expect(contentSource.readContentFromPath).toHaveBeenCalledWith('-');
    expect(mockClient.createTask).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'Content from stdin' })
    );
  });

  it('should print the Type line using typeNames', async () => {
    mockClient.createTask.mockResolvedValue({ ...mockTask, typeNames: ['Bug', 'Feature'] });

    await createCommand.parseAsync(['node', 'test', 'Test Task']);

    const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join(' ')).join('\n');
    expect(output).toContain('Type: Bug, Feature');
  });

  it('should document the real field set in --json-format output', async () => {
    const cmd = createCreateCommand();
    await cmd.parseAsync(['node', 'test', '--json-format']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    // task create returns the exact same shape as task list --json-format's TaskSummary
    // (formatOneSingleTask on the server) — the doc should say so explicitly rather than
    // enumerate a stale subset of fields.
    expect(output).toMatch(/task list --json-format/i);
    // typeName (singular) doesn't exist on TaskCache — the real field is typeNames (array).
    expect(output).not.toMatch(/^\s*typeName\s/m);
  });

  it('should emit a valid JSON Schema when --json-schema flag is used', async () => {
    const cmd = createCreateCommand();
    await cmd.parseAsync(['node', 'test', '--json-schema']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.additionalProperties).toBe(false);
    expect(printed.properties).toHaveProperty('slug');
  });

  it('should print --json output validated through printJson() with no data loss for a full realistic TaskCache-shaped fixture', async () => {
    await createCommand.parseAsync(['node', 'test', 'Test Task', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
    expect(printed).toEqual(mockTask);
  });
});
