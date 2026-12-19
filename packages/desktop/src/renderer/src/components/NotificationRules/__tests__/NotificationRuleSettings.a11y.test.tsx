/**
 * Accessibility tests for the Notification Rules settings tab (WCAG 1.3.1, 4.1.2).
 */
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NotificationRuleSettings } from '../NotificationRuleSettings';
import { expectNoA11yViolations } from '../../../__tests__/a11y-test-utils';
import type { NotificationRule } from '../../../../../main/database/notification-rule-repository';

const projects = [{ id: 'proj-1', name: 'Project One', slugPrefix: 'P1', sdId: 'sd-1' }];

function makeRule(overrides: Partial<NotificationRule> = {}): NotificationRule {
  return {
    id: 'rule-1',
    projectId: 'proj-1',
    name: 'Done Alert',
    fromFilterJson: null,
    toFilterJson: null,
    notifyOnCatchup: false,
    enabled: true,
    broken: false,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

beforeEach(() => {
  Object.defineProperty(window, 'electronAPI', {
    value: {
      project: {
        list: jest.fn().mockResolvedValue(projects),
        getStates: jest.fn().mockResolvedValue([]),
        getTypes: jest.fn().mockResolvedValue([]),
        openWindowWithTask: jest.fn().mockResolvedValue(undefined),
      },
      notificationRule: {
        listByProject: jest.fn().mockResolvedValue([makeRule()]),
        create: jest.fn(),
        update: jest.fn(),
        setEnabled: jest.fn(),
        remove: jest.fn(),
        onUpdated: jest.fn().mockReturnValue(() => {}),
      },
      notificationMatch: {
        listRecent: jest.fn().mockResolvedValue([]),
      },
      tag: { getAll: jest.fn().mockResolvedValue([]) },
    },
    writable: true,
    configurable: true,
  });
});

describe('NotificationRuleSettings accessibility', () => {
  it('has no axe violations with a rule listed', async () => {
    const { container } = render(<NotificationRuleSettings />);
    await screen.findByText('Done Alert');
    await expectNoA11yViolations(container);
  });

  it('has no axe violations with the editor dialog open', async () => {
    const { container } = render(<NotificationRuleSettings />);
    await screen.findByText('Done Alert');
    fireEvent.click(screen.getByRole('button', { name: 'Add Rule' }));
    await expectNoA11yViolations(container);
  });
});
