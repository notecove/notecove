/**
 * Unit tests for dispatchTaskNotifications(), the shared helper that de-duplicates the
 * evaluate -> emit task.notification_matched -> feedNotificationMatches -> catch/log
 * sequence previously copy-pasted at each of the CLI and sync call sites.
 */

jest.mock('../notification-pipeline', () => ({
  feedNotificationMatches: jest.fn(),
}));

import { dispatchTaskNotifications } from '../notification-dispatch';
import { feedNotificationMatches } from '../notification-pipeline';
import type { TaskCache } from '../../database/task-repository';
import type { NotificationRule } from '../../database/notification-rule-repository';
import { LogLevel, type Logger } from '@notecove/shared';

const PROJECT_ID = 'project-1';

function buildTaskCache(overrides: Partial<TaskCache> = {}): TaskCache {
  return {
    id: 'task-1',
    title: 'Test Task',
    sdId: 'sd-1',
    folderId: 'folder-1',
    projectId: PROJECT_ID,
    projectSlugPrefix: 'TEST',
    stateId: 'state-todo',
    priority: 3,
    typeId: null,
    typeIds: [],
    parentTaskId: null,
    position: null,
    listPosition: 'a0',
    folderListPosition: null,
    assigneeId: null,
    deleted: false,
    pinned: false,
    created: 1000,
    modified: 1000,
    contentPreview: '',
    hasUncompletedBlockers: false,
    blockerCount: 0,
    isTerminal: false,
    childCount: 0,
    hasGrandchildren: false,
    hasGreatGrandchildren: false,
    stateName: 'Todo',
    stateColor: '#888888',
    typeNames: [],
    discoveredFromCount: 0,
    commentCount: 0,
    slug: {
      full: 'TEST-abc:defghijklmnopqrs',
      short: 'TEST-abc',
      uniquePrefix: 'abc',
      rest: 'defghijklmnopqrs',
    },
    ...overrides,
  } as TaskCache;
}

function buildRule(overrides: Partial<NotificationRule> = {}): NotificationRule {
  return {
    id: 'rule-1',
    projectId: PROJECT_ID,
    name: 'Test rule',
    fromFilterJson: null,
    toFilterJson: JSON.stringify({ stateIds: ['state-done'] }),
    notifyOnCatchup: false,
    enabled: true,
    broken: false,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

function buildLogger(): Logger {
  return {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    setLevel: jest.fn(),
    getLevel: jest.fn().mockReturnValue(LogLevel.Debug),
  };
}

function buildRuleRepo(rules: NotificationRule[]) {
  return { listByProject: jest.fn().mockResolvedValue(rules) };
}

describe('dispatchTaskNotifications', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('emits task.notification_matched and feeds the pipeline for a matching transition', async () => {
    const emitEvent = jest.fn();
    const rule = buildRule();
    const before = buildTaskCache({ stateId: 'state-todo' });
    const after = buildTaskCache({ stateId: 'state-done' });

    await dispatchTaskNotifications({
      ruleRepo: buildRuleRepo([rule]) as never,
      logger: buildLogger(),
      emitEvent,
      errorContext: '[Test] Failed to evaluate notification rules',
      evaluate: { taskId: 'task-1', beforeTask: before, afterTask: after, origin: 'cli' },
    });

    expect(emitEvent).toHaveBeenCalledWith(
      'task.notification_matched',
      { type: 'task', id: 'task-1' },
      { ruleId: 'rule-1', ruleName: 'Test rule', origin: 'cli' }
    );
    expect(feedNotificationMatches).toHaveBeenCalledWith([
      expect.objectContaining({ rule, taskId: 'task-1' }),
    ]);
  });

  it('does not emit or feed when no rule matches', async () => {
    const emitEvent = jest.fn();
    const before = buildTaskCache({ stateId: 'state-todo' });
    const after = buildTaskCache({ stateId: 'state-in-progress' });

    await dispatchTaskNotifications({
      ruleRepo: buildRuleRepo([buildRule()]) as never,
      logger: buildLogger(),
      emitEvent,
      errorContext: '[Test] Failed to evaluate notification rules',
      evaluate: { taskId: 'task-1', beforeTask: before, afterTask: after, origin: 'cli' },
    });

    expect(emitEvent).not.toHaveBeenCalled();
    expect(feedNotificationMatches).toHaveBeenCalledWith([]);
  });

  it('logs via errorContext and does not throw when evaluation fails', async () => {
    const emitEvent = jest.fn();
    const logger = buildLogger();
    const ruleRepo = { listByProject: jest.fn().mockRejectedValue(new Error('db unavailable')) };

    await expect(
      dispatchTaskNotifications({
        ruleRepo: ruleRepo as never,
        logger,
        emitEvent,
        errorContext: '[Test] Failed to evaluate notification rules',
        evaluate: {
          taskId: 'task-1',
          beforeTask: null,
          afterTask: buildTaskCache(),
          origin: 'sync',
        },
      })
    ).resolves.toBeUndefined();

    expect(logger.error).toHaveBeenCalledWith(
      '[Test] Failed to evaluate notification rules',
      expect.any(Error)
    );
    expect(emitEvent).not.toHaveBeenCalled();
    expect(feedNotificationMatches).not.toHaveBeenCalled();
  });
});
