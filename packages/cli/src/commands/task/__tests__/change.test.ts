import { createChangeCommand } from '../change';
import * as utils from '../../../utils/index';
import * as contentSource from '../../../utils/content-source';
import type { Command } from 'commander';
import * as changeBatch from '../change-batch';
import fs from 'fs';
import path from 'path';
import os from 'os';

jest.mock('../change-batch');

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
  title: 'Updated Task',
  sdId: 'sd-1',
  folderId: 'folder-1',
  created: 1700000000000,
  modified: 1700000000000,
  deleted: false,
  pinned: false,
  projectId: 'proj-1',
  projectSlugPrefix: 'TEST',
  stateId: 'state-done',
  priority: 2,
  typeId: null,
  typeIds: [],
  parentTaskId: null,
  position: null,
  listPosition: 'a0',
  folderListPosition: null,
  assigneeId: null,
  contentPreview: '',
  slug: { full: 'TEST-abc:123', short: 'TEST-abc', uniquePrefix: 'abc', rest: '123' },
  stateName: 'Done',
  stateColor: '#22C55E',
  isTerminal: true,
  typeNames: [],
  childCount: 0,
  hasGrandchildren: false,
  hasGreatGrandchildren: false,
  hasUncompletedBlockers: false,
  blockerCount: 0,
  discoveredFromCount: 0,
  commentCount: 0,
  state: { id: 'state-done', name: 'Done', color: '#22C55E', isTerminal: true },
};

const mockMovedTask = {
  id: 'task-id-abc123',
  title: 'Moved Task',
  sdId: 'sd-1',
  folderId: 'folder-1',
  created: 1700000000000,
  modified: 1700000000000,
  deleted: false,
  pinned: false,
  projectId: 'proj-dest',
  projectSlugPrefix: 'DEST',
  stateId: 'state-todo',
  priority: 3,
  typeId: null,
  typeIds: [],
  parentTaskId: null,
  position: null,
  listPosition: 'a0',
  folderListPosition: null,
  assigneeId: null,
  contentPreview: '',
  slug: { full: 'DEST-abc:123', short: 'DEST-abc', uniquePrefix: 'abc', rest: '123' },
  stateName: 'To Do',
  stateColor: '#64748B',
  isTerminal: false,
  typeNames: [],
  childCount: 0,
  hasGrandchildren: false,
  hasGreatGrandchildren: false,
  hasUncompletedBlockers: false,
  blockerCount: 0,
  discoveredFromCount: 0,
  commentCount: 0,
  state: { id: 'state-todo', name: 'To Do', color: '#64748B', isTerminal: false },
};

describe('task change command', () => {
  let changeCommand: Command;
  let mockClient: {
    updateTask: jest.Mock;
    updateTaskContent: jest.Mock;
    getTask: jest.Mock;
    addBlockingTask: jest.Mock;
    removeBlockingTask: jest.Mock;
    addDiscoveredFrom: jest.Mock;
    moveTaskToProject: jest.Mock;
  };
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;
  let tempDir: string;

  beforeEach(() => {
    changeCommand = createChangeCommand();

    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'task-change-test-'));

    mockClient = {
      updateTask: jest.fn().mockResolvedValue(undefined),
      updateTaskContent: jest.fn().mockResolvedValue(undefined),
      getTask: jest.fn().mockResolvedValue(mockTask),
      addBlockingTask: jest.fn().mockResolvedValue({}),
      removeBlockingTask: jest.fn().mockResolvedValue({}),
      addDiscoveredFrom: jest.fn().mockResolvedValue({}),
      moveTaskToProject: jest.fn().mockResolvedValue(mockMovedTask),
    };

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: mockConfig,
      path: '/path/to/.notecove',
    });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);
    (utils.getProjectSlug as jest.Mock).mockReturnValue('TEST');
    (utils.resolveSlugOrExit as jest.Mock).mockResolvedValue('task-id-abc123');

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

  it('should update a task with human-readable output by default', async () => {
    await changeCommand.parseAsync(['node', 'test', 'TEST-abc', '--title', 'Updated Task']);

    expect(mockClient.updateTask).toHaveBeenCalled();
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Task updated'));
  });

  it('should output JSON when --json flag is used', async () => {
    await changeCommand.parseAsync([
      'node',
      'test',
      'TEST-abc',
      '--title',
      'Updated Task',
      '--json',
    ]);

    expect(mockClient.updateTask).toHaveBeenCalled();
    const jsonOutput = consoleLogSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(jsonOutput) as Record<string, unknown>;
    expect(parsed.id).toBe('task-id-abc123');
    expect((parsed.slug as Record<string, unknown>).full).toBe('TEST-abc:123');
    expect(parsed.title).toBe('Updated Task');
  });

  it('should not output human-readable text when --json is used', async () => {
    await changeCommand.parseAsync(['node', 'test', 'TEST-abc', '--state', 'Done', '--json']);

    // Should only have one console.log call (the JSON output)
    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    expect(() => {
      JSON.parse(consoleLogSpy.mock.calls[0][0] as string);
    }).not.toThrow();
  });

  it('should error when no options are provided', async () => {
    await expect(changeCommand.parseAsync(['node', 'test', 'TEST-abc'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining('At least one option must be provided')
    );
  });

  it('should print the Type line using typeNames when --type is used', async () => {
    mockClient.getTask.mockResolvedValue({ ...mockTask, typeNames: ['Bug', 'Feature'] });

    await changeCommand.parseAsync(['node', 'test', 'TEST-abc', '--type', 'Bug']);

    const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join(' ')).join('\n');
    expect(output).toContain('Type: Bug, Feature');
  });

  it('should emit the TaskSummary JSON Schema when --json-schema flag is used (default mode)', async () => {
    await changeCommand.parseAsync(['node', 'test', 'TEST-abc', '--json-schema']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    const printed = JSON.parse(consoleLogSpy.mock.calls[0][0] as string);
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.additionalProperties).toBe(false);
    expect(printed.properties).toHaveProperty('slug');
  });

  it('should emit the batch-result JSON Schema when --json-schema is combined with --batch', async () => {
    await changeCommand.parseAsync(['node', 'test', '--batch', '/tmp/ops.json', '--json-schema']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    const printed = JSON.parse(consoleLogSpy.mock.calls[0][0] as string);
    expect(printed.properties).toHaveProperty('results');
    expect(printed.properties).toHaveProperty('summary');
  });

  it('should handle API errors gracefully', async () => {
    (utils.resolveSlugOrExit as jest.Mock).mockRejectedValue(new Error('Task not found'));

    await expect(
      changeCommand.parseAsync(['node', 'test', 'TEST-abc', '--title', 'Fail'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Task not found');
  });

  it('should surface a rich "State not found" error from the server, including valid state names', async () => {
    mockClient.updateTask.mockRejectedValue(
      new Error(
        'State not found: "Bogus" for project task-id-abc123. Valid states: To Do, Doing, Done'
      )
    );

    await expect(
      changeCommand.parseAsync(['node', 'test', 'TEST-abc', '--state', 'Bogus'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('Valid states: To Do, Doing, Done')
    );
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  describe('--move-to-project', () => {
    it('should call moveTaskToProject with the target project slug', async () => {
      await changeCommand.parseAsync(['node', 'test', 'TEST-abc', '--move-to-project', 'DEST']);

      expect(mockClient.moveTaskToProject).toHaveBeenCalledWith('task-id-abc123', 'DEST', {
        moveToDefaultFolder: false,
      });
    });

    it('should pass moveToDefaultFolder=true when --move-to-default-folder is set', async () => {
      await changeCommand.parseAsync([
        'node',
        'test',
        'TEST-abc',
        '--move-to-project',
        'DEST',
        '--move-to-default-folder',
      ]);

      expect(mockClient.moveTaskToProject).toHaveBeenCalledWith('task-id-abc123', 'DEST', {
        moveToDefaultFolder: true,
      });
    });

    it('should pass confirmPlaintext=true when --allow-plaintext is set', async () => {
      await changeCommand.parseAsync([
        'node',
        'test',
        'TEST-abc',
        '--move-to-project',
        'DEST',
        '--allow-plaintext',
      ]);

      expect(mockClient.moveTaskToProject).toHaveBeenCalledWith('task-id-abc123', 'DEST', {
        moveToDefaultFolder: false,
        confirmPlaintext: true,
      });
    });

    it('should output old slug → new slug on success', async () => {
      await changeCommand.parseAsync(['node', 'test', 'TEST-abc', '--move-to-project', 'DEST']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join(' ')).join('\n');
      expect(output).toContain('TEST-abc');
      expect(output).toContain('DEST-abc');
    });

    it('should output JSON with new slug when --json is used', async () => {
      await changeCommand.parseAsync([
        'node',
        'test',
        'TEST-abc',
        '--move-to-project',
        'DEST',
        '--json',
      ]);

      expect(mockClient.moveTaskToProject).toHaveBeenCalled();
      const jsonOutput = consoleLogSpy.mock.calls[0][0] as string;
      const parsed = JSON.parse(jsonOutput) as Record<string, unknown>;
      expect((parsed.slug as Record<string, unknown>).full).toBe('DEST-abc:123');
    });

    it('should be accepted as a valid option without other flags (not trigger "no options" error)', async () => {
      await changeCommand.parseAsync(['node', 'test', 'TEST-abc', '--move-to-project', 'DEST']);

      expect(consoleErrorSpy).not.toHaveBeenCalledWith(
        expect.stringContaining('At least one option must be provided')
      );
    });

    it('should not call updateTask when --move-to-project is used', async () => {
      await changeCommand.parseAsync(['node', 'test', 'TEST-abc', '--move-to-project', 'DEST']);

      expect(mockClient.updateTask).not.toHaveBeenCalled();
    });

    it('should forward --state to moveTaskToProject as stateId override', async () => {
      await changeCommand.parseAsync([
        'node',
        'test',
        'TEST-abc',
        '--move-to-project',
        'DEST',
        '--state',
        'Doing',
      ]);

      expect(mockClient.moveTaskToProject).toHaveBeenCalledWith(
        'task-id-abc123',
        'DEST',
        expect.objectContaining({ stateId: 'Doing' })
      );
    });

    it('should forward --type to moveTaskToProject as typeId override', async () => {
      await changeCommand.parseAsync([
        'node',
        'test',
        'TEST-abc',
        '--move-to-project',
        'DEST',
        '--type',
        'Bug',
      ]);

      expect(mockClient.moveTaskToProject).toHaveBeenCalledWith(
        'task-id-abc123',
        'DEST',
        expect.objectContaining({ typeId: 'Bug' })
      );
    });
  });

  describe('--batch flag', () => {
    const mockBatchResults = [
      { slug: 'NOTE-abc', success: true, task: mockTask },
      { slug: 'NOTE-bad', success: false, error: 'Task not found: NOTE-bad' },
    ];

    beforeEach(() => {
      (changeBatch.validateBatchFile as jest.Mock).mockReturnValue([
        { slug: 'NOTE-abc', state: 'Done' },
        { slug: 'NOTE-bad', state: 'Done' },
      ]);
      (changeBatch.executeBatch as jest.Mock).mockResolvedValue(mockBatchResults);
    });

    it('should error when --batch and a slug arg are both provided', async () => {
      await expect(
        changeCommand.parseAsync(['node', 'test', 'TEST-abc', '--batch', '/tmp/ops.json'])
      ).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('cannot be used together')
      );
    });

    it('should call validateBatchFile and executeBatch', async () => {
      (changeBatch.executeBatch as jest.Mock).mockResolvedValue([
        { slug: 'NOTE-abc', success: true, task: mockTask },
      ]);

      await changeCommand.parseAsync(['node', 'test', '--batch', '/tmp/ops.json']);

      expect(changeBatch.validateBatchFile).toHaveBeenCalledWith('/tmp/ops.json');
      expect(changeBatch.executeBatch).toHaveBeenCalled();
    });

    it('should print per-item results in human-readable mode', async () => {
      await expect(
        changeCommand.parseAsync(['node', 'test', '--batch', '/tmp/ops.json'])
      ).rejects.toThrow('process.exit called'); // exits 1 due to failed item

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join(' ')).join('\n');
      expect(output).toContain('NOTE-abc');
      expect(output).toContain('NOTE-bad');
    });

    it('should output JSON with results and summary when --json is used', async () => {
      await expect(
        changeCommand.parseAsync(['node', 'test', '--batch', '/tmp/ops.json', '--json'])
      ).rejects.toThrow('process.exit called'); // exits 1 due to failed item

      const jsonOutput = consoleLogSpy.mock.calls[0][0] as string;
      const parsed = JSON.parse(jsonOutput) as {
        results: unknown[];
        summary: { total: number; succeeded: number; failed: number };
      };
      expect(parsed.results).toHaveLength(2);
      expect(parsed.summary.total).toBe(2);
      expect(parsed.summary.succeeded).toBe(1);
      expect(parsed.summary.failed).toBe(1);
    });

    it('should exit 0 when all operations succeed', async () => {
      (changeBatch.executeBatch as jest.Mock).mockResolvedValue([
        { slug: 'NOTE-abc', success: true, task: mockTask },
      ]);

      await changeCommand.parseAsync(['node', 'test', '--batch', '/tmp/ops.json']);

      expect(processExitSpy).not.toHaveBeenCalled();
    });

    it('should exit 1 when any operation fails', async () => {
      await expect(
        changeCommand.parseAsync(['node', 'test', '--batch', '/tmp/ops.json'])
      ).rejects.toThrow('process.exit called');

      expect(processExitSpy).toHaveBeenCalledWith(1);
    });
  });

  describe('--content-file', () => {
    it('should update task content from file', async () => {
      const testFile = path.join(tempDir, 'content.md');
      fs.writeFileSync(testFile, '# Updated content from file', 'utf-8');

      await changeCommand.parseAsync(['node', 'test', 'TEST-abc', '--content-file', testFile]);

      expect(mockClient.updateTaskContent).toHaveBeenCalledWith(
        'task-id-abc123',
        '# Updated content from file',
        'text',
        undefined
      );
    });

    it('should update task content from stdin when --content-file is -', async () => {
      (contentSource.readContentFromPath as jest.Mock).mockResolvedValueOnce('Content from stdin');

      await changeCommand.parseAsync(['node', 'test', 'TEST-abc', '--content-file', '-']);

      expect(contentSource.readContentFromPath).toHaveBeenCalledWith('-');
      expect(mockClient.updateTaskContent).toHaveBeenCalledWith(
        'task-id-abc123',
        'Content from stdin',
        'text',
        undefined
      );
    });

    it('should respect --content-format with --content-file', async () => {
      const testFile = path.join(tempDir, 'content.md');
      fs.writeFileSync(testFile, '# Markdown', 'utf-8');

      await changeCommand.parseAsync([
        'node',
        'test',
        'TEST-abc',
        '--content-file',
        testFile,
        '--content-format',
        'markdown',
      ]);

      expect(mockClient.updateTaskContent).toHaveBeenCalledWith(
        'task-id-abc123',
        '# Markdown',
        'markdown',
        undefined
      );
    });

    it('should pass replace:true when --replace flag is set', async () => {
      await changeCommand.parseAsync([
        'node',
        'test',
        'TEST-abc',
        '--content',
        'New content',
        '--replace',
      ]);

      expect(mockClient.updateTaskContent).toHaveBeenCalledWith(
        'task-id-abc123',
        'New content',
        'text',
        true
      );
    });

    it('should error when both --content and --content-file are specified', async () => {
      const testFile = path.join(tempDir, 'content.md');
      fs.writeFileSync(testFile, 'File content', 'utf-8');

      await expect(
        changeCommand.parseAsync([
          'node',
          'test',
          'TEST-abc',
          '--content',
          'Inline',
          '--content-file',
          testFile,
        ])
      ).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Cannot specify both --content and --content-file')
      );
      expect(processExitSpy).toHaveBeenCalledWith(1);
    });
  });

  describe('--assignee flag', () => {
    it('should pass --assignee to updateTask', async () => {
      await changeCommand.parseAsync(['node', 'test', 'TEST-abc', '--assignee', '@drew']);

      expect(mockClient.updateTask).toHaveBeenCalledWith(
        'task-id-abc123',
        expect.objectContaining({ assigneeId: '@drew' })
      );
    });

    it('should pass --no-assignee (null) to updateTask', async () => {
      await changeCommand.parseAsync(['node', 'test', 'TEST-abc', '--no-assignee']);

      expect(mockClient.updateTask).toHaveBeenCalledWith(
        'task-id-abc123',
        expect.objectContaining({ assigneeId: null })
      );
    });
  });

  it('should claim the same fields as task create --json-format (regression against drift)', async () => {
    const cmd = createChangeCommand();
    await cmd.parseAsync(['node', 'test', '--json-format']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    expect(output).toMatch(/task create --json-format/i);
  });
});
