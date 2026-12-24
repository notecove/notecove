/**
 * Shared fixtures for the NotificationPipeline / NotificationDeliveryService /
 * MatchCoalescingBuffer unit tests: a fake Logger, NotificationRule, and NotificationMatch
 * builder, plus the Electron Notification mock the delivery-level tests need.
 *
 * Import this file before importing any module under test that (transitively) touches
 * electron's Notification — jest.mock() below registers the mock as soon as this file is
 * required, which must happen before the first `require('electron')` in the test file.
 */
import { LogLevel, type Logger } from '@notecove/shared';
import type { NotificationRule } from '../../database/notification-rule-repository';
import type { NotificationMatch } from '../notification-evaluator';

export const mockNotificationShow = jest.fn();
export const mockNotificationOn = jest.fn();
export const MockNotification = jest.fn().mockImplementation(() => ({
  show: mockNotificationShow,
  on: mockNotificationOn,
}));
(MockNotification as unknown as { isSupported: jest.Mock }).isSupported = jest.fn(() => true);

jest.mock('electron', () => ({
  Notification: MockNotification,
}));

export function buildLogger(): Logger {
  return {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    setLevel: jest.fn(),
    getLevel: jest.fn().mockReturnValue(LogLevel.Debug),
  };
}

export function buildRule(overrides: Partial<NotificationRule> = {}): NotificationRule {
  return {
    id: 'rule-1',
    projectId: 'project-1',
    name: 'Ready for review',
    fromFilterJson: null,
    toFilterJson: null,
    notifyOnCatchup: false,
    enabled: true,
    broken: false,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

export function buildMatch(overrides: Partial<NotificationMatch> = {}): NotificationMatch {
  return {
    rule: buildRule(),
    taskId: 'task-1',
    beforeTask: null,
    afterTask: {
      stateId: 'state-done',
      typeId: null,
      priority: 3,
      hasUncompletedBlockers: false,
      blockerCount: 0,
      isTerminal: false,
    },
    origin: 'cli',
    ...overrides,
  };
}
