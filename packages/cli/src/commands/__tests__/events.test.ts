/**
 * Tests for `notecove events` command
 *
 * Covers:
 * - Default pretty-print format for incoming events
 * - --json flag outputs raw JSON per line
 * - --types flag is passed to streamEvents
 * - --detail flag is passed to streamEvents
 * - --last-event-id flag is passed to streamEvents
 * - Error handling when server is not reachable
 */

import * as utils from '../../utils/index.js';
import type { APIClient } from '../../client/api-client.js';
import { createEventsCommand, createEventsRecentCommand } from '../events.js';

// Mock dependencies
jest.mock('../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

type StreamEventsCallback = (event: { id?: string; data: string }) => void;

type MockStreamEvents = jest.MockedFunction<APIClient['streamEvents']>;

function makeMockClient(
  sseEvents: Array<{ id?: string; data: string }> = [],
  recentEvents: Array<Record<string, unknown>> = []
) {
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

  const getRecentEvents = jest.fn().mockResolvedValue({ events: recentEvents });

  return { streamEvents, getRecentEvents } as unknown as APIClient;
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

describe('notecove events command', () => {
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

  describe('output formatting', () => {
    it('prints a pretty-formatted event by default', async () => {
      const eventData = JSON.stringify({
        id: 'evt-1',
        seq: 5,
        type: 'task.created',
        timestamp: '2026-01-01T00:00:00.000Z',
        source: 'local',
        item: { type: 'task', id: 'task-abc' },
        payload: { title: 'New Task' },
      });

      const mockClient = makeMockClient([{ id: '5', data: eventData }], []);

      (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: makeConfig() });
      (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

      const cmd = createEventsCommand();
      await cmd.parseAsync([], { from: 'user' });

      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('task.created'));
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('task-abc'));
    });

    it('prints raw JSON per line with --json flag', async () => {
      const parsed = {
        id: 'evt-2',
        seq: 6,
        type: 'note.created',
        timestamp: '2026-01-01T00:00:00.000Z',
        source: 'local',
        item: { type: 'note', id: 'note-1' },
        payload: { title: 'My Note', folderId: null, sdId: 'sd-1' },
      };
      const eventData = JSON.stringify(parsed);

      const mockClient = makeMockClient([{ id: '6', data: eventData }], []);

      (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: makeConfig() });
      (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

      const cmd = createEventsCommand();
      await cmd.parseAsync(['--json'], { from: 'user' });

      // Each event should be output as JSON
      expect(consoleLogSpy).toHaveBeenCalledWith(JSON.stringify(parsed));
    });

    it('pretty-format includes the seq number', async () => {
      const parsed = {
        id: 'evt-seq',
        seq: 42,
        type: 'task.modified',
        timestamp: '2026-01-01T00:00:00.000Z',
        source: 'local',
        item: { type: 'task', id: 'task-1' },
        payload: {},
      };

      const mockClient = makeMockClient([{ id: '42', data: JSON.stringify(parsed) }], []);

      (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: makeConfig() });
      (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

      const cmd = createEventsCommand();
      await cmd.parseAsync([], { from: 'user' });

      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('42'));
    });
  });

  describe('option passthrough to streamEvents', () => {
    it('passes --types to streamEvents', async () => {
      const mockClient = makeMockClient([]);
      (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: makeConfig() });
      (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

      const cmd = createEventsCommand();
      await cmd.parseAsync(['--types', 'task.*,note.created'], { from: 'user' });

      expect(mockClient.streamEvents).toHaveBeenCalledWith(
        expect.objectContaining({ types: 'task.*,note.created' }),
        expect.any(Function),
        expect.anything()
      );
    });

    it('passes --detail to streamEvents', async () => {
      const mockClient = makeMockClient([]);
      (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: makeConfig() });
      (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

      const cmd = createEventsCommand();
      await cmd.parseAsync(['--detail', 'full'], { from: 'user' });

      expect(mockClient.streamEvents).toHaveBeenCalledWith(
        expect.objectContaining({ detail: 'full' }),
        expect.any(Function),
        expect.anything()
      );
    });

    it('passes --last-event-id to streamEvents', async () => {
      const mockClient = makeMockClient([]);
      (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: makeConfig() });
      (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

      const cmd = createEventsCommand();
      await cmd.parseAsync(['--last-event-id', '17'], { from: 'user' });

      expect(mockClient.streamEvents).toHaveBeenCalledWith(
        expect.objectContaining({ lastEventId: '17' }),
        expect.any(Function),
        expect.anything()
      );
    });
  });

  describe('error handling', () => {
    it('prints error and exits when streamEvents rejects', async () => {
      const mockClient = {
        streamEvents: jest.fn().mockRejectedValue(new Error('Connection refused')),
      } as unknown as APIClient;

      (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: makeConfig() });
      (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

      const cmd = createEventsCommand();
      await expect(cmd.parseAsync([], { from: 'user' })).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('Connection refused'));
    });
  });

  describe('--json-schema output', () => {
    it('prints the minimal-detail Event schema and never opens the stream', async () => {
      const mockClient = makeMockClient([]);
      (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: makeConfig() });
      (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

      const cmd = createEventsCommand();
      await cmd.parseAsync(['--json-schema'], { from: 'user' });

      expect(consoleLogSpy).toHaveBeenCalledTimes(1);
      const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
      expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(printed.additionalProperties).toBe(false);
      expect(printed.properties.snapshot).toBeUndefined();
      expect(mockClient.streamEvents).not.toHaveBeenCalled();
    });

    it('prints the full-detail Event schema (with snapshot) when --detail full --json-schema', async () => {
      const mockClient = makeMockClient([]);
      (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: makeConfig() });
      (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

      const cmd = createEventsCommand();
      await cmd.parseAsync(['--detail', 'full', '--json-schema'], { from: 'user' });

      const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
      expect(printed.properties.snapshot).toBeDefined();
      expect(mockClient.streamEvents).not.toHaveBeenCalled();
    });
  });
});

describe('notecove events recent subcommand', () => {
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

  it('prints recent events in pretty format', async () => {
    const recentEvents = [
      {
        id: 'recent-1',
        seq: 10,
        type: 'task.created',
        timestamp: '2026-01-01T00:00:00.000Z',
        source: 'local',
        item: { type: 'task', id: 'task-10' },
        payload: {},
      },
    ];

    const mockClient = makeMockClient([], recentEvents);
    (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: makeConfig() });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

    const cmd = createEventsRecentCommand();
    await cmd.parseAsync([], { from: 'user' });

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('task.created'));
  });

  it('prints recent events as JSON with --json flag', async () => {
    const event = {
      id: 'recent-json',
      seq: 11,
      type: 'note.created',
      timestamp: '2026-01-01T00:00:00.000Z',
      source: 'local',
      item: { type: 'note', id: 'note-11' },
      payload: {},
    };

    const mockClient = makeMockClient([], [event]);
    (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: makeConfig() });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

    const cmd = createEventsRecentCommand();
    await cmd.parseAsync(['--json'], { from: 'user' });

    expect(consoleLogSpy).toHaveBeenCalledWith(JSON.stringify(event));
  });

  it('passes --since to getRecentEvents', async () => {
    const mockClient = makeMockClient([], []);
    (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: makeConfig() });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

    const cmd = createEventsRecentCommand();
    await cmd.parseAsync(['--since', '42'], { from: 'user' });

    expect(mockClient.getRecentEvents).toHaveBeenCalledWith(expect.objectContaining({ since: 42 }));
  });

  it('passes --limit to getRecentEvents', async () => {
    const mockClient = makeMockClient([], []);
    (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: makeConfig() });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

    const cmd = createEventsRecentCommand();
    await cmd.parseAsync(['--limit', '10'], { from: 'user' });

    expect(mockClient.getRecentEvents).toHaveBeenCalledWith(expect.objectContaining({ limit: 10 }));
  });

  it('passes --types to getRecentEvents', async () => {
    const mockClient = makeMockClient([], []);
    (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: makeConfig() });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

    const cmd = createEventsRecentCommand();
    await cmd.parseAsync(['--types', 'task.*'], { from: 'user' });

    expect(mockClient.getRecentEvents).toHaveBeenCalledWith(
      expect.objectContaining({ types: 'task.*' })
    );
  });

  describe('--json-schema output', () => {
    it('prints the Event schema and never calls getRecentEvents', async () => {
      const mockClient = makeMockClient([], []);
      (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: makeConfig() });
      (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

      const cmd = createEventsRecentCommand();
      await cmd.parseAsync(['--json-schema'], { from: 'user' });

      expect(consoleLogSpy).toHaveBeenCalledTimes(1);
      const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
      expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(printed.additionalProperties).toBe(false);
      expect(mockClient.getRecentEvents).not.toHaveBeenCalled();
    });
  });
});
