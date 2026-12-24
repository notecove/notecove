// Mock chalk to avoid ANSI codes in test output
jest.mock('chalk', () => ({
  red: (s: string) => s,
  yellow: (s: string) => s,
  green: (s: string) => s,
  cyan: (s: string) => s,
}));

jest.mock('fs');
jest.mock('../../../utils/slug');

// Must import after mocks
import * as fs from 'fs';
import { validateBatchFile, executeBatch } from '../change-batch';
import type { APIClient } from '../../../client/api-client';
import * as slugUtils from '../../../utils/slug';

const mockTask = {
  id: 'task-id-abc',
  title: 'Test Task',
  slug: { full: 'NOTE-abc:123', short: 'NOTE-abc' },
  stateName: 'Done',
};

describe('validateBatchFile', () => {
  it('parses a valid batch file', () => {
    const ops = [{ slug: 'NOTE-abc', state: 'Done' }];
    (fs.readFileSync as jest.Mock).mockReturnValue(JSON.stringify(ops));
    expect(validateBatchFile('/tmp/ops.json')).toEqual(ops);
  });

  it('throws on invalid JSON', () => {
    (fs.readFileSync as jest.Mock).mockReturnValue('not json');
    expect(() => validateBatchFile('/tmp/ops.json')).toThrow();
  });

  it('throws when input is not an array', () => {
    (fs.readFileSync as jest.Mock).mockReturnValue('{}');
    expect(() => validateBatchFile('/tmp/ops.json')).toThrow(/array/);
  });

  it('throws when input is not an array (array of primitives)', () => {
    (fs.readFileSync as jest.Mock).mockReturnValue('[1, 2, 3]');
    expect(() => validateBatchFile('/tmp/ops.json')).toThrow(/slug/);
  });

  it('throws when an item is missing slug', () => {
    (fs.readFileSync as jest.Mock).mockReturnValue(JSON.stringify([{ state: 'Done' }]));
    expect(() => validateBatchFile('/tmp/ops.json')).toThrow(/slug/);
  });

  it('returns empty array for empty batch', () => {
    (fs.readFileSync as jest.Mock).mockReturnValue('[]');
    expect(validateBatchFile('/tmp/ops.json')).toEqual([]);
  });

  it('throws when file cannot be read', () => {
    (fs.readFileSync as jest.Mock).mockImplementation(() => {
      throw new Error('ENOENT: no such file or directory');
    });
    expect(() => validateBatchFile('/tmp/missing.json')).toThrow(/ENOENT/);
  });
});

describe('executeBatch', () => {
  let mockClient: {
    updateTask: jest.Mock;
    addBlockingTask: jest.Mock;
    removeBlockingTask: jest.Mock;
    addDiscoveredFrom: jest.Mock;
    getTask: jest.Mock;
  };

  beforeEach(() => {
    mockClient = {
      updateTask: jest.fn().mockResolvedValue(undefined),
      addBlockingTask: jest.fn().mockResolvedValue({}),
      removeBlockingTask: jest.fn().mockResolvedValue({}),
      addDiscoveredFrom: jest.fn().mockResolvedValue({}),
      getTask: jest.fn().mockResolvedValue(mockTask),
    };
    (slugUtils.tryResolveSlug as jest.Mock).mockResolvedValue({ taskId: 'task-id-abc' });
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('returns empty results for empty operations', async () => {
    const results = await executeBatch(mockClient as unknown as APIClient, []);
    expect(results).toEqual([]);
  });

  it('applies a state change and returns success result', async () => {
    const results = await executeBatch(mockClient as unknown as APIClient, [
      { slug: 'NOTE-abc', state: 'Done' },
    ]);
    expect(results).toHaveLength(1);
    expect(results[0].success).toBe(true);
    expect(results[0].slug).toBe('NOTE-abc');
    expect(mockClient.updateTask).toHaveBeenCalledWith('task-id-abc', { stateId: 'Done' });
  });

  it('applies a title change', async () => {
    await executeBatch(mockClient as unknown as APIClient, [
      { slug: 'NOTE-abc', title: 'New Title' },
    ]);
    expect(mockClient.updateTask).toHaveBeenCalledWith('task-id-abc', { title: 'New Title' });
  });

  it('applies a priority change', async () => {
    await executeBatch(mockClient as unknown as APIClient, [{ slug: 'NOTE-abc', priority: 1 }]);
    expect(mockClient.updateTask).toHaveBeenCalledWith('task-id-abc', { priority: 1 });
  });

  it('applies a type change', async () => {
    await executeBatch(mockClient as unknown as APIClient, [{ slug: 'NOTE-abc', type: 'cli' }]);
    expect(mockClient.updateTask).toHaveBeenCalledWith('task-id-abc', { typeId: 'cli' });
  });

  it('clears type when type is null', async () => {
    await executeBatch(mockClient as unknown as APIClient, [{ slug: 'NOTE-abc', type: null }]);
    expect(mockClient.updateTask).toHaveBeenCalledWith('task-id-abc', { typeId: null });
  });

  it('applies a parent change', async () => {
    (slugUtils.tryResolveSlug as jest.Mock)
      .mockResolvedValueOnce({ taskId: 'task-id-abc' })
      .mockResolvedValueOnce({ taskId: 'parent-id-xyz' });

    const results = await executeBatch(mockClient as unknown as APIClient, [
      { slug: 'NOTE-abc', parent: 'NOTE-xyz' },
    ]);
    expect(results[0].success).toBe(true);
    expect(mockClient.updateTask).toHaveBeenCalledWith('task-id-abc', {
      parentTaskId: 'parent-id-xyz',
    });
  });

  it('clears parent when parent is null', async () => {
    const results = await executeBatch(mockClient as unknown as APIClient, [
      { slug: 'NOTE-abc', parent: null },
    ]);
    expect(results[0].success).toBe(true);
    expect(mockClient.updateTask).toHaveBeenCalledWith('task-id-abc', { parentTaskId: null });
  });

  it('adds blockers', async () => {
    (slugUtils.tryResolveSlug as jest.Mock)
      .mockResolvedValueOnce({ taskId: 'task-id-abc' })
      .mockResolvedValueOnce({ taskId: 'blocker-id-xyz' });

    const results = await executeBatch(mockClient as unknown as APIClient, [
      { slug: 'NOTE-abc', block: ['NOTE-xyz'] },
    ]);
    expect(results[0].success).toBe(true);
    expect(mockClient.addBlockingTask).toHaveBeenCalledWith('task-id-abc', 'blocker-id-xyz');
  });

  it('removes blockers', async () => {
    (slugUtils.tryResolveSlug as jest.Mock)
      .mockResolvedValueOnce({ taskId: 'task-id-abc' })
      .mockResolvedValueOnce({ taskId: 'blocker-id-xyz' });

    const results = await executeBatch(mockClient as unknown as APIClient, [
      { slug: 'NOTE-abc', unblock: ['NOTE-xyz'] },
    ]);
    expect(results[0].success).toBe(true);
    expect(mockClient.removeBlockingTask).toHaveBeenCalledWith('task-id-abc', 'blocker-id-xyz');
  });

  it('adds discovered-from relationship', async () => {
    (slugUtils.tryResolveSlug as jest.Mock)
      .mockResolvedValueOnce({ taskId: 'task-id-abc' })
      .mockResolvedValueOnce({ taskId: 'source-id-xyz' });

    const results = await executeBatch(mockClient as unknown as APIClient, [
      { slug: 'NOTE-abc', discoveredFrom: 'NOTE-xyz' },
    ]);
    expect(results[0].success).toBe(true);
    expect(mockClient.addDiscoveredFrom).toHaveBeenCalledWith('task-id-abc', 'source-id-xyz');
  });

  it('applies multiple fields in one operation', async () => {
    await executeBatch(mockClient as unknown as APIClient, [
      { slug: 'NOTE-abc', state: 'Done', title: 'Updated', priority: 2 },
    ]);
    expect(mockClient.updateTask).toHaveBeenCalledWith('task-id-abc', {
      stateId: 'Done',
      title: 'Updated',
      priority: 2,
    });
  });

  it('partial-applies: continues after slug resolution failure', async () => {
    (slugUtils.tryResolveSlug as jest.Mock)
      .mockResolvedValueOnce({ error: 'Task not found: NOTE-bad' })
      .mockResolvedValueOnce({ taskId: 'task-id-abc' });

    const results = await executeBatch(mockClient as unknown as APIClient, [
      { slug: 'NOTE-bad', state: 'Done' },
      { slug: 'NOTE-abc', state: 'Doing' },
    ]);

    expect(results).toHaveLength(2);
    expect(results[0].success).toBe(false);
    expect(results[0].error).toContain('Task not found');
    expect(results[1].success).toBe(true);
    expect(mockClient.updateTask).toHaveBeenCalledTimes(1);
  });

  it('partial-applies: continues after API error', async () => {
    (slugUtils.tryResolveSlug as jest.Mock)
      .mockResolvedValueOnce({ taskId: 'task-id-abc' })
      .mockResolvedValueOnce({ taskId: 'task-id-abc' });

    mockClient.updateTask
      .mockRejectedValueOnce(new Error('Server error'))
      .mockResolvedValueOnce(undefined);

    const results = await executeBatch(mockClient as unknown as APIClient, [
      { slug: 'NOTE-abc', state: 'Done' },
      { slug: 'NOTE-abc', state: 'Doing' },
    ]);

    expect(results[0].success).toBe(false);
    expect(results[0].error).toContain('Server error');
    expect(results[1].success).toBe(true);
  });

  it('includes task in result on success', async () => {
    const results = await executeBatch(mockClient as unknown as APIClient, [
      { slug: 'NOTE-abc', state: 'Done' },
    ]);
    expect(results[0].task).toEqual(mockTask);
  });

  it('captures warning from addBlockingTask', async () => {
    (slugUtils.tryResolveSlug as jest.Mock)
      .mockResolvedValueOnce({ taskId: 'task-id-abc' })
      .mockResolvedValueOnce({ taskId: 'blocker-id-xyz' });
    mockClient.addBlockingTask.mockResolvedValue({ warning: 'Already a blocker' });

    const results = await executeBatch(mockClient as unknown as APIClient, [
      { slug: 'NOTE-abc', block: ['NOTE-xyz'] },
    ]);
    expect(results[0].success).toBe(true);
    expect(results[0].warnings).toContain('Already a blocker');
  });

  it('does not call updateTask when no field updates', async () => {
    (slugUtils.tryResolveSlug as jest.Mock)
      .mockResolvedValueOnce({ taskId: 'task-id-abc' })
      .mockResolvedValueOnce({ taskId: 'blocker-id-xyz' });

    await executeBatch(mockClient as unknown as APIClient, [
      { slug: 'NOTE-abc', block: ['NOTE-xyz'] },
    ]);
    expect(mockClient.updateTask).not.toHaveBeenCalled();
  });
});
