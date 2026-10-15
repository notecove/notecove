/**
 * Accessibility tests for the Switch Window dialog (GH #41; WCAG 4.1.2, 2.1.2, 2.4.3).
 */

import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider } from '@mui/material';
import { createAppTheme } from '../../../theme';
import { getPresetById } from '../../../themePresets';
import { WindowSwitcherDialog } from '../WindowSwitcherDialog';
import { expectNoA11yViolations } from '../../../__tests__/a11y-test-utils';

beforeEach(() => {
  Object.defineProperty(window, 'electronAPI', {
    writable: true,
    configurable: true,
    value: {
      windows: {
        list: jest.fn().mockResolvedValue([
          { id: 1, title: 'Groceries', kind: 'main', focused: true },
          { id: 2, title: 'Roadmap', kind: 'project', focused: false },
        ]),
        raise: jest.fn().mockResolvedValue(true),
      },
    },
  });
});

const renderDialog = () =>
  render(
    <ThemeProvider theme={createAppTheme(getPresetById('light'))}>
      <WindowSwitcherDialog open onClose={jest.fn()} />
    </ThemeProvider>
  );

describe('WindowSwitcherDialog accessibility', () => {
  it('is a labelled modal dialog with a combobox driving a listbox', async () => {
    renderDialog();
    expect(await screen.findByRole('dialog', { name: 'Switch Window' })).toBeInTheDocument();
    const combobox = screen.getByRole('combobox', { name: 'Search windows' });
    const listbox = await screen.findByRole('listbox', { name: 'Open windows' });
    expect(combobox).toHaveAttribute('aria-controls', listbox.id);
  });

  it('keeps the active option referenced by aria-activedescendant', async () => {
    renderDialog();
    const combobox = await screen.findByRole('combobox');
    await waitFor(() => {
      const active = screen.getAllByRole('option')[1]!;
      expect(combobox).toHaveAttribute('aria-activedescendant', active.id);
    });
  });

  it('reports the list as collapsed when nothing matches (review 5)', async () => {
    renderDialog();
    const combobox = await screen.findByRole('combobox');
    await screen.findAllByRole('option');
    expect(combobox).toHaveAttribute('aria-expanded', 'true');
    fireEvent.change(combobox, { target: { value: 'zzz' } });
    expect(combobox).toHaveAttribute('aria-expanded', 'false');
    expect(combobox).not.toHaveAttribute('aria-controls');
  });

  it('moves focus into the dialog', async () => {
    renderDialog();
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => {
      expect(dialog.contains(document.activeElement)).toBe(true);
    });
  });

  it('has no axe violations', async () => {
    renderDialog();
    const dialog = await screen.findByRole('dialog');
    await screen.findAllByRole('option');
    await expectNoA11yViolations(dialog);
  });
});
