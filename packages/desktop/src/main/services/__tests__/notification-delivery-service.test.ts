import {
  mockNotificationShow,
  mockNotificationOn,
  MockNotification,
  buildLogger,
  buildRule,
  buildMatch,
} from './notification-test-helpers';
import { NotificationDeliveryService } from '../notification-delivery-service';
import type { CoalescedBatch } from '../match-coalescing-buffer';

describe('NotificationDeliveryService', () => {
  beforeEach(() => {
    MockNotification.mockClear();
    mockNotificationShow.mockClear();
    mockNotificationOn.mockClear();
    (MockNotification as unknown as { isSupported: jest.Mock }).isSupported.mockClear();
    (MockNotification as unknown as { isSupported: jest.Mock }).isSupported.mockReturnValue(true);
  });

  it('does nothing for an empty batch', () => {
    const onNavigate = jest.fn();
    const service = new NotificationDeliveryService({ logger: buildLogger(), onNavigate });

    service.deliver({ matches: [] });

    expect(MockNotification).not.toHaveBeenCalled();
  });

  it('does nothing when Notification.isSupported() returns false', () => {
    (MockNotification as unknown as { isSupported: jest.Mock }).isSupported.mockReturnValue(false);
    const onNavigate = jest.fn();
    const service = new NotificationDeliveryService({ logger: buildLogger(), onNavigate });

    service.deliver({ matches: [buildMatch()] });

    expect(MockNotification).not.toHaveBeenCalled();
  });

  it('shows one notification titled with the rule name for a single match', () => {
    const onNavigate = jest.fn();
    const service = new NotificationDeliveryService({ logger: buildLogger(), onNavigate });
    const batch: CoalescedBatch = {
      matches: [buildMatch({ rule: buildRule({ name: 'Ready for review' }) })],
    };

    service.deliver(batch);

    expect(MockNotification).toHaveBeenCalledTimes(1);
    expect(MockNotification).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Ready for review' })
    );
    expect(mockNotificationShow).toHaveBeenCalledTimes(1);
  });

  it('shows one summarizing notification for multiple matches of the same rule', () => {
    const onNavigate = jest.fn();
    const service = new NotificationDeliveryService({ logger: buildLogger(), onNavigate });
    const rule = buildRule({ name: 'Ready for review' });
    const batch: CoalescedBatch = {
      matches: [
        buildMatch({ rule, taskId: 'task-1' }),
        buildMatch({ rule, taskId: 'task-2' }),
        buildMatch({ rule, taskId: 'task-3' }),
      ],
    };

    service.deliver(batch);

    expect(MockNotification).toHaveBeenCalledTimes(1);
    const [[call]] = MockNotification.mock.calls;
    expect(call.title).toBe('Ready for review');
    expect(call.body).toBe('3 tasks matched');
  });

  it('shows one summarizing notification for matches across different rules', () => {
    const onNavigate = jest.fn();
    const service = new NotificationDeliveryService({ logger: buildLogger(), onNavigate });
    const batch: CoalescedBatch = {
      matches: [
        buildMatch({
          rule: buildRule({ id: 'rule-1', name: 'Ready for review' }),
          taskId: 'task-1',
        }),
        buildMatch({ rule: buildRule({ id: 'rule-2', name: 'Blocked' }), taskId: 'task-2' }),
        buildMatch({ rule: buildRule({ id: 'rule-3', name: 'Escalated' }), taskId: 'task-3' }),
      ],
    };

    service.deliver(batch);

    expect(MockNotification).toHaveBeenCalledTimes(1);
    const [[call]] = MockNotification.mock.calls;
    expect(call.title).toBe('NoteCove notifications');
    expect(call.body).toBe('3 tasks matched 3 rules');
  });

  it('invokes onNavigate with the first match project id and task id when the notification is clicked', () => {
    const onNavigate = jest.fn();
    const service = new NotificationDeliveryService({ logger: buildLogger(), onNavigate });
    const batch: CoalescedBatch = {
      matches: [buildMatch({ rule: buildRule({ projectId: 'project-42' }), taskId: 'task-42' })],
    };

    service.deliver(batch);

    expect(mockNotificationOn).toHaveBeenCalledWith('click', expect.any(Function));
    const clickHandler = mockNotificationOn.mock.calls[0]?.[1] as () => void;
    clickHandler();

    expect(onNavigate).toHaveBeenCalledWith({ projectId: 'project-42', taskId: 'task-42' });
  });

  describe('deliverBrokenRuleAlert', () => {
    it('shows a notification naming the broken rule', () => {
      const onNavigate = jest.fn();
      const service = new NotificationDeliveryService({ logger: buildLogger(), onNavigate });

      service.deliverBrokenRuleAlert('Ready for review');

      expect(MockNotification).toHaveBeenCalledTimes(1);
      const [[call]] = MockNotification.mock.calls;
      expect(call.title).toBe('Ready for review');
      expect(call.body).toContain('no longer match');
      expect(mockNotificationShow).toHaveBeenCalledTimes(1);
    });

    it('does nothing when Notification.isSupported() returns false', () => {
      (MockNotification as unknown as { isSupported: jest.Mock }).isSupported.mockReturnValue(
        false
      );
      const onNavigate = jest.fn();
      const service = new NotificationDeliveryService({ logger: buildLogger(), onNavigate });

      service.deliverBrokenRuleAlert('Ready for review');

      expect(MockNotification).not.toHaveBeenCalled();
    });
  });
});
