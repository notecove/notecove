import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NotificationRuleSettings } from '../NotificationRuleSettings';
import type { NotificationRule } from '../../../../../main/database/notification-rule-repository';

const projects = [
  { id: 'proj-1', name: 'Project One', slugPrefix: 'P1', sdId: 'sd-1' },
  { id: 'proj-2', name: 'Project Two', slugPrefix: 'P2', sdId: 'sd-1' },
];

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

let listByProject: jest.Mock;
let createRule: jest.Mock;
let updateRule: jest.Mock;
let setEnabled: jest.Mock;
let removeRule: jest.Mock;
let onUpdated: jest.Mock;

beforeEach(() => {
  listByProject = jest.fn().mockImplementation((projectId: string) => {
    if (projectId === 'proj-1') return Promise.resolve([makeRule()]);
    return Promise.resolve([]);
  });
  createRule = jest.fn().mockResolvedValue(makeRule({ id: 'rule-new', name: 'New Rule' }));
  updateRule = jest.fn().mockResolvedValue(undefined);
  setEnabled = jest.fn().mockResolvedValue(undefined);
  removeRule = jest.fn().mockResolvedValue(undefined);
  onUpdated = jest.fn().mockReturnValue(() => {});

  Object.defineProperty(window, 'electronAPI', {
    value: {
      project: {
        list: jest.fn().mockResolvedValue(projects),
        getStates: jest.fn().mockResolvedValue([]),
        getTypes: jest.fn().mockResolvedValue([]),
        openWindowWithTask: jest.fn().mockResolvedValue(undefined),
      },
      notificationRule: {
        listByProject,
        create: createRule,
        update: updateRule,
        setEnabled,
        remove: removeRule,
        onUpdated,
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

describe('NotificationRuleSettings', () => {
  it('loads projects, defaults to the first, and lists its rules', async () => {
    render(<NotificationRuleSettings />);

    expect(await screen.findByText('Done Alert')).toBeInTheDocument();
    expect(listByProject).toHaveBeenCalledWith('proj-1');
  });

  it('reloads rules when the selected project changes', async () => {
    render(<NotificationRuleSettings />);
    await screen.findByText('Done Alert');

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Project' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Project Two' }));

    await waitFor(() => expect(listByProject).toHaveBeenCalledWith('proj-2'));
    expect(screen.queryByText('Done Alert')).not.toBeInTheDocument();
  });

  it('toggles a rule enabled state', async () => {
    render(<NotificationRuleSettings />);
    await screen.findByText('Done Alert');

    fireEvent.click(screen.getByRole('switch', { name: 'Enabled: Done Alert' }));
    await waitFor(() => expect(setEnabled).toHaveBeenCalledWith('rule-1', 'proj-1', false));
  });

  it('opens the editor dialog in create mode via Add Rule', async () => {
    render(<NotificationRuleSettings />);
    await screen.findByText('Done Alert');

    fireEvent.click(screen.getByRole('button', { name: 'Add Rule' }));
    expect(screen.getByRole('heading', { name: 'Create Rule' })).toBeInTheDocument();
  });

  it('creates a new rule and refreshes the list', async () => {
    render(<NotificationRuleSettings />);
    await screen.findByText('Done Alert');

    fireEvent.click(screen.getByRole('button', { name: 'Add Rule' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Rule Name' }), {
      target: { value: 'New Rule' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() =>
      expect(createRule).toHaveBeenCalledWith(
        expect.objectContaining({ projectId: 'proj-1', name: 'New Rule' })
      )
    );
    await waitFor(() => expect(listByProject).toHaveBeenCalledTimes(2));
  });

  it('opens the editor dialog pre-filled when editing an existing rule', async () => {
    render(<NotificationRuleSettings />);
    const row = (await screen.findByText('Done Alert')).closest('tr');
    if (!row) throw new Error('row not found');

    fireEvent.click(within(row).getByRole('button', { name: 'Edit rule Done Alert' }));
    expect(screen.getByRole('heading', { name: 'Edit Rule' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Rule Name' })).toHaveValue('Done Alert');
  });

  it('shows a broken-reference indicator for a rule flagged broken, and not for a healthy one', async () => {
    listByProject.mockImplementation((projectId: string) => {
      if (projectId === 'proj-1') return Promise.resolve([makeRule({ broken: true })]);
      return Promise.resolve([]);
    });

    render(<NotificationRuleSettings />);

    const row = (await screen.findByText('Done Alert')).closest('tr');
    if (!row) throw new Error('row not found');
    expect(within(row).getByText(/broken/i)).toBeInTheDocument();
  });

  it('does not show a broken-reference indicator for a healthy rule', async () => {
    render(<NotificationRuleSettings />);

    const row = (await screen.findByText('Done Alert')).closest('tr');
    if (!row) throw new Error('row not found');
    expect(within(row).queryByText(/broken/i)).not.toBeInTheDocument();
  });

  it('shows a message when the selected project has no rules', async () => {
    render(<NotificationRuleSettings />);
    await screen.findByText('Done Alert');

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Project' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Project Two' }));

    expect(await screen.findByText(/no notification rules/i)).toBeInTheDocument();
  });
});
