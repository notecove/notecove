// Mock chalk to avoid ANSI codes in test output — must support chaining (e.g. chalk.cyan.bold.underline)
const passthrough = (s: string): string => s;
const chainable: Record<string, unknown> = {};
for (const key of ['red', 'yellow', 'cyan', 'bold', 'underline', 'green', 'gray', 'dim']) {
  chainable[key] = Object.assign(passthrough, chainable);
}
jest.mock('chalk', () => ({ __esModule: true, default: chainable, ...chainable }));

// Mock readline for interactive picker tests
const mockReadlineInterface = {
  question: jest.fn(),
  close: jest.fn(),
};
jest.mock('readline', () => ({
  createInterface: jest.fn(() => mockReadlineInterface),
}));

// Must import after mocks
import { resolveSlugOrExit, resolveTaskOrExit, tryResolveSlug } from '../slug';
import type { APIClient } from '../../client/api-client';

// Crockford Base32 IDs (26 chars, valid charset: 0-9, a-h, j, k, m, n, p-t, v-z)
// TASK_1 and TASK_2 share the same 3-char prefix 'abc' — core disambiguation test case
const TASK_1_ID = 'abcd0000000000000000000000'; // NOTE-abcd... prefix
const TASK_2_ID = 'abce0000000000000000000000'; // NOTE-abce... prefix (shares NOTE-abc)
const TASK_3_ID = 'xyz00000000000000000000000'; // Unique NOTE-xyz prefix

function makeTask(id: string, title: string) {
  return {
    id,
    title,
    slug: {
      // Simulate server returning hardcoded 3-char prefix (Bug B — both show NOTE-abc)
      short: `NOTE-${id.substring(0, 3)}`,
      full: `NOTE-${id.substring(0, 3)}:${id.substring(3)}`,
    },
    stateColor: '#6B7280',
    priority: 3,
    blockerCount: 0,
  };
}

describe('resolveSlugOrExit', () => {
  let mockClient: { listTasks: jest.Mock; getTask: jest.Mock };
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    mockClient = {
      listTasks: jest
        .fn()
        .mockResolvedValue([
          makeTask(TASK_1_ID, 'Task Alpha'),
          makeTask(TASK_2_ID, 'Task Beta'),
          makeTask(TASK_3_ID, 'Task Gamma'),
        ]),
      getTask: jest.fn().mockRejectedValue(new Error('not found')),
    };

    // Default to non-TTY so ambiguous-slug tests don't hang waiting for input
    Object.defineProperty(process.stdin, 'isTTY', { value: false, configurable: true });

    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
    processExitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit called');
    });
  });

  afterEach(() => {
    jest.clearAllMocks();
    consoleErrorSpy.mockRestore();
    processExitSpy.mockRestore();
  });

  describe('partial slug resolution', () => {
    it('resolves a 4-char prefix that uniquely identifies a task', async () => {
      // BUG: currently fails because slug.full has colon: "NOTE-abc:d000..." which does not
      // startsWith "NOTE-abcd" — the colon breaks prefix matching
      const taskId = await resolveSlugOrExit(
        mockClient as unknown as APIClient,
        'NOTE-abcd',
        'NOTE'
      );
      expect(taskId).toBe(TASK_1_ID);
    });

    it('resolves a 4-char prefix for the second colliding task', async () => {
      const taskId = await resolveSlugOrExit(
        mockClient as unknown as APIClient,
        'NOTE-abce',
        'NOTE'
      );
      expect(taskId).toBe(TASK_2_ID);
    });

    it('resolves a unique 3-char prefix directly', async () => {
      const taskId = await resolveSlugOrExit(
        mockClient as unknown as APIClient,
        'NOTE-xyz',
        'NOTE'
      );
      expect(taskId).toBe(TASK_3_ID);
    });

    it('errors on ambiguous 3-char prefix matching multiple tasks', async () => {
      await expect(
        resolveSlugOrExit(mockClient as unknown as APIClient, 'NOTE-abc', 'NOTE')
      ).rejects.toThrow('process.exit called');
      expect(processExitSpy).toHaveBeenCalledWith(1);
    });

    it('errors when no task matches the prefix', async () => {
      await expect(
        resolveSlugOrExit(mockClient as unknown as APIClient, 'NOTE-zzz', 'NOTE')
      ).rejects.toThrow('process.exit called');
      expect(processExitSpy).toHaveBeenCalledWith(1);
      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('Task not found'));
    });
  });

  describe('complete slug resolution (fast path)', () => {
    it('resolves a full 26-char slug with colon separator via getTask', async () => {
      mockClient.getTask.mockResolvedValueOnce({ id: TASK_1_ID });
      const taskId = await resolveSlugOrExit(
        mockClient as unknown as APIClient,
        `NOTE-abcd:0000000000000000000000`,
        'NOTE'
      );
      expect(taskId).toBe(TASK_1_ID);
      expect(mockClient.getTask).toHaveBeenCalledWith(TASK_1_ID);
    });

    it('resolves a full 26-char slug WITHOUT colon separator via getTask', async () => {
      mockClient.getTask.mockResolvedValueOnce({ id: TASK_1_ID });
      const taskId = await resolveSlugOrExit(
        mockClient as unknown as APIClient,
        `NOTE-abcd0000000000000000000000`,
        'NOTE'
      );
      expect(taskId).toBe(TASK_1_ID);
      expect(mockClient.getTask).toHaveBeenCalledWith(TASK_1_ID);
    });
  });

  describe('raw task ID fallback', () => {
    it('falls through to raw ID lookup when input is not a slug pattern', async () => {
      mockClient.getTask.mockResolvedValueOnce({ id: TASK_1_ID });
      const taskId = await resolveSlugOrExit(mockClient as unknown as APIClient, TASK_1_ID, 'NOTE');
      expect(taskId).toBe(TASK_1_ID);
    });
  });

  describe('bare colon-embedded ID (no project prefix)', () => {
    it('strips the colon and resolves via getTask', async () => {
      mockClient.getTask.mockResolvedValueOnce({ id: TASK_1_ID });
      const uniquePrefix = TASK_1_ID.substring(0, 3);
      const rest = TASK_1_ID.substring(3);

      const taskId = await resolveSlugOrExit(
        mockClient as unknown as APIClient,
        `${uniquePrefix}:${rest}`,
        'NOTE'
      );

      expect(taskId).toBe(TASK_1_ID);
      expect(mockClient.getTask).toHaveBeenCalledWith(TASK_1_ID);
    });
  });

  describe('interactive picker (TTY mode)', () => {
    let originalIsTTY: boolean | undefined;

    beforeEach(() => {
      originalIsTTY = process.stdin.isTTY;
    });

    afterEach(() => {
      Object.defineProperty(process.stdin, 'isTTY', { value: originalIsTTY, configurable: true });
      mockReadlineInterface.question.mockReset();
      mockReadlineInterface.close.mockReset();
    });

    it('shows a numbered picker when stdin is a TTY and prefix is ambiguous', async () => {
      Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });

      // Simulate user entering "1" to pick Task Alpha
      mockReadlineInterface.question.mockImplementation(
        (_prompt: string, cb: (answer: string) => void) => {
          cb('1');
        }
      );

      const taskId = await resolveSlugOrExit(
        mockClient as unknown as APIClient,
        'NOTE-abc',
        'NOTE'
      );
      expect(taskId).toBe(TASK_1_ID);
      expect(mockReadlineInterface.close).toHaveBeenCalled();
      expect(processExitSpy).not.toHaveBeenCalled();
    });

    it('resolves to the second choice when user picks 2', async () => {
      Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });

      mockReadlineInterface.question.mockImplementation(
        (_prompt: string, cb: (answer: string) => void) => {
          cb('2');
        }
      );

      const taskId = await resolveSlugOrExit(
        mockClient as unknown as APIClient,
        'NOTE-abc',
        'NOTE'
      );
      expect(taskId).toBe(TASK_2_ID);
    });

    it('exits with error when user enters an invalid choice', async () => {
      Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });

      mockReadlineInterface.question.mockImplementation(
        (_prompt: string, cb: (answer: string) => void) => {
          cb('99');
        }
      );

      await expect(
        resolveSlugOrExit(mockClient as unknown as APIClient, 'NOTE-abc', 'NOTE')
      ).rejects.toThrow('process.exit called');
      expect(processExitSpy).toHaveBeenCalledWith(1);
    });

    it('exits with error (no picker) when stdin is not a TTY', async () => {
      Object.defineProperty(process.stdin, 'isTTY', { value: false, configurable: true });

      await expect(
        resolveSlugOrExit(mockClient as unknown as APIClient, 'NOTE-abc', 'NOTE')
      ).rejects.toThrow('process.exit called');
      expect(processExitSpy).toHaveBeenCalledWith(1);
      expect(mockReadlineInterface.question).not.toHaveBeenCalled();
    });
  });
});

describe('resolveTaskOrExit', () => {
  let mockClient: { listTasks: jest.Mock; getTask: jest.Mock };
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    mockClient = {
      listTasks: jest
        .fn()
        .mockResolvedValue([
          makeTask(TASK_1_ID, 'Task Alpha'),
          makeTask(TASK_2_ID, 'Task Beta'),
          makeTask(TASK_3_ID, 'Task Gamma'),
        ]),
      getTask: jest.fn().mockRejectedValue(new Error('not found')),
    };

    Object.defineProperty(process.stdin, 'isTTY', { value: false, configurable: true });
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
    processExitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit called');
    });
  });

  afterEach(() => {
    jest.clearAllMocks();
    consoleErrorSpy.mockRestore();
    processExitSpy.mockRestore();
  });

  it('resolves a raw task ID to the full TaskResponse', async () => {
    mockClient.getTask.mockResolvedValueOnce({ id: TASK_1_ID, title: 'Task Alpha' });
    const task = await resolveTaskOrExit(mockClient as unknown as APIClient, TASK_1_ID, 'NOTE');
    expect(task).toEqual({ id: TASK_1_ID, title: 'Task Alpha' });
  });

  it('strips the colon from a bare uniquePrefix:rest ID and resolves via getTask', async () => {
    mockClient.getTask.mockResolvedValueOnce({ id: TASK_1_ID, title: 'Task Alpha' });
    const uniquePrefix = TASK_1_ID.substring(0, 3);
    const rest = TASK_1_ID.substring(3);

    const task = await resolveTaskOrExit(
      mockClient as unknown as APIClient,
      `${uniquePrefix}:${rest}`,
      'NOTE'
    );

    expect(task).toEqual({ id: TASK_1_ID, title: 'Task Alpha' });
    expect(mockClient.getTask).toHaveBeenCalledWith(TASK_1_ID);
  });

  it('errors when the raw ID does not resolve to any task', async () => {
    await expect(
      resolveTaskOrExit(mockClient as unknown as APIClient, 'zzzznotfound12345', 'NOTE')
    ).rejects.toThrow('process.exit called');
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });
});

describe('tryResolveSlug', () => {
  let mockClient: { listTasks: jest.Mock; getTask: jest.Mock };
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    mockClient = {
      listTasks: jest
        .fn()
        .mockResolvedValue([
          makeTask(TASK_1_ID, 'Task Alpha'),
          makeTask(TASK_2_ID, 'Task Beta'),
          makeTask(TASK_3_ID, 'Task Gamma'),
        ]),
      getTask: jest.fn().mockRejectedValue(new Error('not found')),
    };

    Object.defineProperty(process.stdin, 'isTTY', { value: false, configurable: true });
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
  });

  afterEach(() => {
    jest.clearAllMocks();
    consoleErrorSpy.mockRestore();
  });

  it('returns { taskId } for a unique slug', async () => {
    const result = await tryResolveSlug(mockClient as unknown as APIClient, 'NOTE-xyz');
    expect(result).toEqual({ taskId: TASK_3_ID });
  });

  it('returns { taskId } for a 4-char unique prefix', async () => {
    const result = await tryResolveSlug(mockClient as unknown as APIClient, 'NOTE-abcd');
    expect(result).toEqual({ taskId: TASK_1_ID });
  });

  it('returns { taskId } for a raw task ID', async () => {
    mockClient.getTask.mockResolvedValueOnce({ id: TASK_1_ID });
    const result = await tryResolveSlug(mockClient as unknown as APIClient, TASK_1_ID);
    expect(result).toEqual({ taskId: TASK_1_ID });
  });

  it('returns { taskId } for a full 26-char slug with colon separator', async () => {
    mockClient.getTask.mockResolvedValueOnce({ id: TASK_1_ID });
    const result = await tryResolveSlug(
      mockClient as unknown as APIClient,
      `NOTE-abcd:0000000000000000000000`
    );
    expect(result).toEqual({ taskId: TASK_1_ID });
    expect(mockClient.getTask).toHaveBeenCalledWith(TASK_1_ID);
  });

  it('returns { taskId } for a full 26-char slug WITHOUT colon separator', async () => {
    mockClient.getTask.mockResolvedValueOnce({ id: TASK_1_ID });
    const result = await tryResolveSlug(
      mockClient as unknown as APIClient,
      `NOTE-abcd0000000000000000000000`
    );
    expect(result).toEqual({ taskId: TASK_1_ID });
    expect(mockClient.getTask).toHaveBeenCalledWith(TASK_1_ID);
  });

  it('returns { error } when task not found', async () => {
    const result = await tryResolveSlug(mockClient as unknown as APIClient, 'NOTE-zzz');
    expect('error' in result).toBe(true);
    expect((result as { error: string }).error).toContain('NOTE-zzz');
  });

  it('strips the colon from a bare uniquePrefix:rest ID and resolves via getTask', async () => {
    mockClient.getTask.mockResolvedValueOnce({ id: TASK_1_ID });
    const uniquePrefix = TASK_1_ID.substring(0, 3);
    const rest = TASK_1_ID.substring(3);

    const result = await tryResolveSlug(
      mockClient as unknown as APIClient,
      `${uniquePrefix}:${rest}`
    );

    expect(result).toEqual({ taskId: TASK_1_ID });
    expect(mockClient.getTask).toHaveBeenCalledWith(TASK_1_ID);
  });

  it('returns { error } on ambiguous slug in non-TTY mode', async () => {
    const result = await tryResolveSlug(mockClient as unknown as APIClient, 'NOTE-abc');
    expect('error' in result).toBe(true);
    expect((result as { error: string }).error).toContain('Ambiguous');
  });

  it('does not call process.exit', async () => {
    const processExitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit called');
    });

    // Should NOT throw even for not-found or ambiguous slugs
    await expect(
      tryResolveSlug(mockClient as unknown as APIClient, 'NOTE-zzz')
    ).resolves.toBeDefined();
    await expect(
      tryResolveSlug(mockClient as unknown as APIClient, 'NOTE-abc')
    ).resolves.toBeDefined();

    expect(processExitSpy).not.toHaveBeenCalled();
    processExitSpy.mockRestore();
  });
});
