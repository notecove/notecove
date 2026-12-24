/**
 * NotificationPipeline — end-to-end wiring of NotificationMatch results through
 * MatchCoalescingBuffer and NotificationDeliveryService into a click-to-navigate
 * callback (CLAU-xfkn: "Wire evaluator matches to delivery + task focus").
 */

import {
  mockNotificationShow,
  mockNotificationOn,
  MockNotification,
  buildLogger,
  buildRule,
  buildMatch,
} from './notification-test-helpers';

const mockOpenOrFocusProjectWindowForTask = jest.fn().mockResolvedValue(undefined);
jest.mock('../../ipc/handlers/project-handlers.js', () => ({
  openOrFocusProjectWindowForTask: (...args: unknown[]) =>
    mockOpenOrFocusProjectWindowForTask(...args),
}));

import {
  NotificationPipeline,
  setNotificationPipeline,
  feedNotificationMatches,
  wireNotificationPipeline,
} from '../notification-pipeline';
import type { HandlerContext } from '../../ipc/handlers/types';

describe('NotificationPipeline', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    MockNotification.mockClear();
    mockNotificationShow.mockClear();
    mockNotificationOn.mockClear();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('delivers a coalesced batch and navigates to the matched task on click', () => {
    const onNavigate = jest.fn();
    const pipeline = new NotificationPipeline({
      logger: buildLogger(),
      onNavigate,
      windowMs: 1000,
    });

    pipeline.feed([
      buildMatch({ rule: buildRule({ projectId: 'project-42' }), taskId: 'task-42' }),
    ]);

    expect(MockNotification).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1000);
    expect(MockNotification).toHaveBeenCalledTimes(1);

    const clickHandler = mockNotificationOn.mock.calls[0]?.[1] as () => void;
    clickHandler();

    expect(onNavigate).toHaveBeenCalledWith({ projectId: 'project-42', taskId: 'task-42' });
  });

  it('coalesces multiple matches fed within the window into a single notification', () => {
    const onNavigate = jest.fn();
    const pipeline = new NotificationPipeline({
      logger: buildLogger(),
      onNavigate,
      windowMs: 1000,
    });

    pipeline.feed([buildMatch({ taskId: 'task-1' })]);
    pipeline.feed([buildMatch({ taskId: 'task-2' })]);
    jest.advanceTimersByTime(1000);

    expect(MockNotification).toHaveBeenCalledTimes(1);
  });

  it('disposes cleanly without delivering a pending batch', () => {
    const onNavigate = jest.fn();
    const pipeline = new NotificationPipeline({
      logger: buildLogger(),
      onNavigate,
      windowMs: 1000,
    });

    pipeline.feed([buildMatch()]);
    pipeline.dispose();
    jest.advanceTimersByTime(1000);

    expect(MockNotification).not.toHaveBeenCalled();
  });
});

describe('setNotificationPipeline / feedNotificationMatches', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    MockNotification.mockClear();
  });

  afterEach(() => {
    jest.useRealTimers();
    setNotificationPipeline(undefined);
  });

  it('is a no-op when no pipeline has been set', () => {
    expect(() => feedNotificationMatches([buildMatch()])).not.toThrow();
    expect(MockNotification).not.toHaveBeenCalled();
  });

  it('feeds matches into the pipeline set via setNotificationPipeline', () => {
    const onNavigate = jest.fn();
    const pipeline = new NotificationPipeline({
      logger: buildLogger(),
      onNavigate,
      windowMs: 1000,
    });
    setNotificationPipeline(pipeline);

    feedNotificationMatches([buildMatch({ taskId: 'task-99' })]);
    jest.advanceTimersByTime(1000);

    expect(MockNotification).toHaveBeenCalledTimes(1);
  });

  it('disposes the outgoing pipeline when replaced by a new one', () => {
    const first = new NotificationPipeline({ logger: buildLogger(), onNavigate: jest.fn() });
    const disposeSpy = jest.spyOn(first, 'dispose');
    setNotificationPipeline(first);

    const second = new NotificationPipeline({ logger: buildLogger(), onNavigate: jest.fn() });
    setNotificationPipeline(second);

    expect(disposeSpy).toHaveBeenCalledTimes(1);
  });

  it('does not dispose the pipeline when set to the same instance again', () => {
    const pipeline = new NotificationPipeline({ logger: buildLogger(), onNavigate: jest.fn() });
    const disposeSpy = jest.spyOn(pipeline, 'dispose');
    setNotificationPipeline(pipeline);
    setNotificationPipeline(pipeline);

    expect(disposeSpy).not.toHaveBeenCalled();
  });
});

describe('wireNotificationPipeline', () => {
  beforeEach(() => {
    MockNotification.mockClear();
    mockNotificationShow.mockClear();
    mockNotificationOn.mockClear();
    mockOpenOrFocusProjectWindowForTask.mockClear();
    mockOpenOrFocusProjectWindowForTask.mockResolvedValue(undefined);
  });

  afterEach(() => {
    setNotificationPipeline(undefined);
  });

  it('navigates via openOrFocusProjectWindowForTask when a notification is clicked', async () => {
    const ctx = {} as HandlerContext;
    const logger = buildLogger();

    const pipeline = await wireNotificationPipeline(ctx, logger);

    expect(pipeline).toBeInstanceOf(NotificationPipeline);
    expect(mockOpenOrFocusProjectWindowForTask).not.toHaveBeenCalled();

    jest.useFakeTimers();
    pipeline.feed([buildMatch({ rule: buildRule({ projectId: 'project-7' }), taskId: 'task-7' })]);
    jest.advanceTimersByTime(5000);
    jest.useRealTimers();

    const clickHandler = mockNotificationOn.mock.calls[0]?.[1] as () => void;
    clickHandler();

    expect(mockOpenOrFocusProjectWindowForTask).toHaveBeenCalledWith(ctx, 'project-7', 'task-7');
  });

  it('logs and does not throw when openOrFocusProjectWindowForTask rejects', async () => {
    const ctx = {} as HandlerContext;
    const logger = buildLogger();
    mockOpenOrFocusProjectWindowForTask.mockRejectedValueOnce(new Error('window failed'));

    const pipeline = await wireNotificationPipeline(ctx, logger);

    jest.useFakeTimers();
    pipeline.feed([buildMatch({ taskId: 'task-8' })]);
    jest.advanceTimersByTime(5000);
    jest.useRealTimers();

    const clickHandler = mockNotificationOn.mock.calls[0]?.[1] as () => void;
    clickHandler();

    await Promise.resolve();
    await Promise.resolve();

    expect(logger.error).toHaveBeenCalledWith(
      '[Notifications] Failed to open/focus project window for task',
      expect.any(Error)
    );
  });
});
