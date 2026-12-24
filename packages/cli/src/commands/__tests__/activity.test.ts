/**
 * Tests for `notecove activity search` and `notecove activity tail`
 *
 * Covers:
 * - Default pretty-print format for events
 * - --json flag outputs raw JSON per line, runtime-validated against EventSchema
 * - --json-schema prints the Event schema and never touches the network
 * - Option passthrough to the client
 */

import * as utils from '../../utils/index.js';
import type { APIClient } from '../../client/api-client.js';
import { createActivitySearchCommand, createActivityTailCommand } from '../activity.js';

jest.mock('../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

type StreamEventsCallback = (event: { id?: string; data: string }) => void;
type MockStreamEvents = jest.MockedFunction<APIClient['streamEvents']>;

function makeMockClient(
  searchEvents: Array<Record<string, unknown>> = [],
  sseEvents: Array<{ id?: string; data: string }> = []
) {
  const searchActivityLog = jest.fn().mockResolvedValue({ events: searchEvents });
  const streamEvents: MockStreamEvents = jest.fn(
    (_opts, callback: StreamEventsCallback, _signal?: AbortSignal) => {
      return new Promise<void>((resolve) => {
        for (const event of sseEvents) {
          callback(event);
        }
        resolve();
      });
    }
  );

  return { searchActivityLog, streamEvents } as unknown as APIClient;
}

function makeConfig() {
  return {
    version: 2,
    profileId: 'test',
    scope: {
      projects: { mode: 'allowlist', allowedSlugs: ['TEST'] },
      storage: { mode: 'none' },
    },
    sharedSecret: 'secret',
    projectSlugPrefix: 'TEST',
  };
}

function validEvent(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'evt-1',
    seq: 5,
    type: 'task.created',
    timestamp: '2026-01-01T00:00:00.000Z',
    source: 'local',
    item: { type: 'task', id: 'task-abc' },
    payload: { title: 'New Task' },
    ...overrides,
  };
}

describe('notecove activity search command', () => {
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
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

  it('prints a pretty-formatted event by default', async () => {
    const mockClient = makeMockClient([validEvent()]);
    (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: makeConfig() });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

    const cmd = createActivitySearchCommand();
    await cmd.parseAsync([], { from: 'user' });

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('task.created'));
  });

  it('prints raw JSON per line with --json, runtime-validated against EventSchema', async () => {
    const event = validEvent();
    const mockClient = makeMockClient([event]);
    (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: makeConfig() });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

    const cmd = createActivitySearchCommand();
    await cmd.parseAsync(['--json'], { from: 'user' });

    expect(consoleLogSpy).toHaveBeenCalledWith(JSON.stringify(event));
  });

  it('throws instead of printing when a returned event fails schema validation', async () => {
    const badEvent = validEvent();
    delete badEvent.timestamp;
    const mockClient = makeMockClient([badEvent]);
    (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: makeConfig() });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

    const cmd = createActivitySearchCommand();
    await expect(cmd.parseAsync(['--json'], { from: 'user' })).rejects.toThrow();
  });

  it('passes --type-pattern to searchActivityLog', async () => {
    const mockClient = makeMockClient([]);
    (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: makeConfig() });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

    const cmd = createActivitySearchCommand();
    await cmd.parseAsync(['--type-pattern', 'task.*'], { from: 'user' });

    expect(mockClient.searchActivityLog).toHaveBeenCalledWith(
      expect.objectContaining({ typePattern: 'task.*' })
    );
  });

  describe('--json-schema output', () => {
    it('prints the Event schema and never calls searchActivityLog', async () => {
      const mockClient = makeMockClient([]);
      (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: makeConfig() });
      (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

      const cmd = createActivitySearchCommand();
      await cmd.parseAsync(['--json-schema'], { from: 'user' });

      expect(consoleLogSpy).toHaveBeenCalledTimes(1);
      const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
      expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(printed.additionalProperties).toBe(false);
      expect(mockClient.searchActivityLog).not.toHaveBeenCalled();
    });
  });
});

describe('notecove activity tail command', () => {
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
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

  it('prints a pretty-formatted event by default', async () => {
    const event = validEvent();
    const mockClient = makeMockClient([], [{ id: '5', data: JSON.stringify(event) }]);
    (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: makeConfig() });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

    const cmd = createActivityTailCommand();
    await cmd.parseAsync([], { from: 'user' });

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('task.created'));
  });

  it('prints raw JSON per line with --json, runtime-validated against EventSchema', async () => {
    const event = validEvent();
    const mockClient = makeMockClient([], [{ id: '5', data: JSON.stringify(event) }]);
    (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: makeConfig() });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

    const cmd = createActivityTailCommand();
    await cmd.parseAsync(['--json'], { from: 'user' });

    expect(consoleLogSpy).toHaveBeenCalledWith(JSON.stringify(event));
  });

  it('passes --types to streamEvents', async () => {
    const mockClient = makeMockClient([], []);
    (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: makeConfig() });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

    const cmd = createActivityTailCommand();
    await cmd.parseAsync(['--types', 'note.*'], { from: 'user' });

    expect(mockClient.streamEvents).toHaveBeenCalledWith(
      expect.objectContaining({ types: 'note.*' }),
      expect.any(Function),
      expect.anything()
    );
  });

  describe('--json-schema output', () => {
    it('prints the Event schema and never opens the stream', async () => {
      const mockClient = makeMockClient([], []);
      (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: makeConfig() });
      (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

      const cmd = createActivityTailCommand();
      await cmd.parseAsync(['--json-schema'], { from: 'user' });

      expect(consoleLogSpy).toHaveBeenCalledTimes(1);
      const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
      expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(printed.additionalProperties).toBe(false);
      expect(mockClient.streamEvents).not.toHaveBeenCalled();
    });
  });
});
