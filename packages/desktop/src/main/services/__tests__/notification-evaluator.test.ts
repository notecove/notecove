import { NotificationEvaluator } from '../notification-evaluator';
import type { FilterableTask, Logger } from '@notecove/shared';
import { LogLevel } from '@notecove/shared';
import type { NotificationRule } from '../../database/notification-rule-repository';

function buildTask(overrides: Partial<FilterableTask> = {}): FilterableTask {
  return {
    stateId: 'state-todo',
    typeId: null,
    priority: 3,
    hasUncompletedBlockers: false,
    blockerCount: 0,
    isTerminal: false,
    ...overrides,
  };
}

function buildRule(overrides: Partial<NotificationRule> = {}): NotificationRule {
  return {
    id: 'rule-1',
    projectId: 'project-1',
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

describe('NotificationEvaluator', () => {
  it('fires for a CLI-originated transition matching an enabled rule', () => {
    const evaluator = new NotificationEvaluator(buildLogger());
    const before = buildTask({ stateId: 'state-todo' });
    const after = buildTask({ stateId: 'state-done' });
    const rule = buildRule();

    const matches = evaluator.evaluate({
      taskId: 'task-1',
      beforeTask: before,
      afterTask: after,
      origin: 'cli',
      rules: [rule],
    });

    expect(matches).toHaveLength(1);
    expect(matches[0]?.rule.id).toBe('rule-1');
  });

  it('fires for a sync-replicated (live) transition matching a rule', () => {
    const evaluator = new NotificationEvaluator(buildLogger());
    const before = buildTask({ stateId: 'state-todo' });
    const after = buildTask({ stateId: 'state-done' });
    const rule = buildRule();

    const matches = evaluator.evaluate({
      taskId: 'task-1',
      beforeTask: before,
      afterTask: after,
      origin: 'sync',
      rules: [rule],
    });

    expect(matches).toHaveLength(1);
  });

  it('does NOT fire for a UI-originated transition', () => {
    const evaluator = new NotificationEvaluator(buildLogger());
    const before = buildTask({ stateId: 'state-todo' });
    const after = buildTask({ stateId: 'state-done' });
    const rule = buildRule();

    const matches = evaluator.evaluate({
      taskId: 'task-1',
      beforeTask: before,
      afterTask: after,
      origin: 'ui',
      rules: [rule],
    });

    expect(matches).toHaveLength(0);
  });

  it('fires once, not per redundant CRDT event, for a single semantic transition', () => {
    const evaluator = new NotificationEvaluator(buildLogger());
    const before = buildTask({ stateId: 'state-todo' });
    const after = buildTask({ stateId: 'state-done' });
    const rule = buildRule();
    const input = {
      taskId: 'task-1',
      beforeTask: before,
      afterTask: after,
      origin: 'cli' as const,
      rules: [rule],
    };

    const first = evaluator.evaluate(input);
    const second = evaluator.evaluate(input);

    expect(first).toHaveLength(1);
    expect(second).toHaveLength(0);
  });

  it('fires on task creation when the created task already matches to-filter and from is unset', () => {
    const evaluator = new NotificationEvaluator(buildLogger());
    const after = buildTask({ stateId: 'state-done' });
    const rule = buildRule({ fromFilterJson: null });

    const matches = evaluator.evaluate({
      taskId: 'task-1',
      beforeTask: null,
      afterTask: after,
      origin: 'cli',
      rules: [rule],
    });

    expect(matches).toHaveLength(1);
  });

  it('does NOT fire for a catchup-origin transition when notifyOnCatchup is false (default)', () => {
    const evaluator = new NotificationEvaluator(buildLogger());
    const before = buildTask({ stateId: 'state-todo' });
    const after = buildTask({ stateId: 'state-done' });
    const rule = buildRule({ notifyOnCatchup: false });

    const matches = evaluator.evaluate({
      taskId: 'task-1',
      beforeTask: before,
      afterTask: after,
      origin: 'catchup',
      rules: [rule],
    });

    expect(matches).toHaveLength(0);
  });

  it('DOES fire for a catchup-origin transition when notifyOnCatchup is true', () => {
    const evaluator = new NotificationEvaluator(buildLogger());
    const before = buildTask({ stateId: 'state-todo' });
    const after = buildTask({ stateId: 'state-done' });
    const rule = buildRule({ notifyOnCatchup: true });

    const matches = evaluator.evaluate({
      taskId: 'task-1',
      beforeTask: before,
      afterTask: after,
      origin: 'catchup',
      rules: [rule],
    });

    expect(matches).toHaveLength(1);
  });

  it('does not fire for a disabled rule', () => {
    const evaluator = new NotificationEvaluator(buildLogger());
    const before = buildTask({ stateId: 'state-todo' });
    const after = buildTask({ stateId: 'state-done' });
    const rule = buildRule({ enabled: false });

    const matches = evaluator.evaluate({
      taskId: 'task-1',
      beforeTask: before,
      afterTask: after,
      origin: 'cli',
      rules: [rule],
    });

    expect(matches).toHaveLength(0);
  });

  it('does not fire when the after-task does not match the to-filter', () => {
    const evaluator = new NotificationEvaluator(buildLogger());
    const before = buildTask({ stateId: 'state-todo' });
    const after = buildTask({ stateId: 'state-in-progress' });
    const rule = buildRule();

    const matches = evaluator.evaluate({
      taskId: 'task-1',
      beforeTask: before,
      afterTask: after,
      origin: 'cli',
      rules: [rule],
    });

    expect(matches).toHaveLength(0);
  });
});
