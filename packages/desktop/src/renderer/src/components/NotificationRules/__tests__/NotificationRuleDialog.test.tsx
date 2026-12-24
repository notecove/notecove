import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NotificationRuleDialog } from '../NotificationRuleDialog';
import type { NotificationRule } from '../../../../../main/database/notification-rule-repository';
import type { StateConfig, TypeConfig } from '@notecove/shared';

beforeEach(() => {
  Object.defineProperty(window, 'electronAPI', {
    value: { tag: { getAll: jest.fn().mockResolvedValue([]) } },
    writable: true,
    configurable: true,
  });
});

const states: StateConfig[] = [
  { id: 'todo', name: 'To Do', color: '#111', isTerminal: false, order: 0 },
  { id: 'done', name: 'Done', color: '#222', isTerminal: true, order: 1 },
];
const types: TypeConfig[] = [{ id: 'task', name: 'Task', color: '#333', order: 0 }] as never;

const existingRule: NotificationRule = {
  id: 'rule-1',
  projectId: 'proj-1',
  name: 'Done Alert',
  fromFilterJson: null,
  toFilterJson: '{"stateIds":["done"]}',
  notifyOnCatchup: false,
  enabled: true,
  broken: false,
  createdAt: 1000,
  updatedAt: 1000,
};

describe('NotificationRuleDialog', () => {
  it('does not show a Delete Rule button when creating a new rule', () => {
    render(
      <NotificationRuleDialog
        open
        onClose={jest.fn()}
        actions={{ onSave: jest.fn() }}
        projectId="proj-1"
        states={states}
        types={types}
      />
    );
    expect(screen.queryByRole('button', { name: 'Delete Rule' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create' })).toBeInTheDocument();
  });

  it('pre-fills the form when editing an existing rule', () => {
    render(
      <NotificationRuleDialog
        open
        onClose={jest.fn()}
        actions={{ onSave: jest.fn(), onDelete: jest.fn() }}
        rule={existingRule}
        projectId="proj-1"
        states={states}
        types={types}
      />
    );
    expect(screen.getByRole('textbox', { name: 'Rule Name' })).toHaveValue('Done Alert');
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete Rule' })).toBeInTheDocument();
  });

  it('saves a new rule with the entered name and default notifyOnCatchup=false', () => {
    const onSave = jest.fn();
    const onClose = jest.fn();
    render(
      <NotificationRuleDialog
        open
        onClose={onClose}
        actions={{ onSave }}
        projectId="proj-1"
        states={states}
        types={types}
      />
    );
    fireEvent.change(screen.getByRole('textbox', { name: 'Rule Name' }), {
      target: { value: 'My Rule' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'proj-1',
        name: 'My Rule',
        fromFilterJson: null,
        toFilterJson: null,
        notifyOnCatchup: false,
        enabled: true,
      })
    );
    expect(onSave.mock.calls[0][0].id).toBeUndefined();
    expect(onClose).toHaveBeenCalled();
  });

  it('toggles notifyOnCatchup and includes it when saving', () => {
    const onSave = jest.fn();
    render(
      <NotificationRuleDialog
        open
        onClose={jest.fn()}
        actions={{ onSave }}
        projectId="proj-1"
        states={states}
        types={types}
      />
    );
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Also notify for bulk catch-up/replay changes' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ notifyOnCatchup: true }));
  });

  it('disables Create when the name is blank', () => {
    render(
      <NotificationRuleDialog
        open
        onClose={jest.fn()}
        actions={{ onSave: jest.fn() }}
        projectId="proj-1"
        states={states}
        types={types}
      />
    );
    fireEvent.change(screen.getByRole('textbox', { name: 'Rule Name' }), {
      target: { value: '   ' },
    });
    expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
  });

  it('requires a second click to delete', () => {
    const onDelete = jest.fn();
    const onClose = jest.fn();
    render(
      <NotificationRuleDialog
        open
        onClose={onClose}
        actions={{ onSave: jest.fn(), onDelete }}
        rule={existingRule}
        projectId="proj-1"
        states={states}
        types={types}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Delete Rule' }));
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Confirm Delete' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm Delete' }));
    expect(onDelete).toHaveBeenCalledWith('rule-1');
    expect(onClose).toHaveBeenCalled();
  });

  it('includes the rule id when saving an edit', () => {
    const onSave = jest.fn();
    render(
      <NotificationRuleDialog
        open
        onClose={jest.fn()}
        actions={{ onSave, onDelete: jest.fn() }}
        rule={existingRule}
        projectId="proj-1"
        states={states}
        types={types}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'rule-1', toFilterJson: '{"stateIds":["done"]}' })
    );
  });
});
