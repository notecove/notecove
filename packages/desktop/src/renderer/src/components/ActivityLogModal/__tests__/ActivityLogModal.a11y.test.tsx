/**
 * Accessibility tests for the Activity Log overlay (WCAG 4.1.2, 2.1.2).
 *
 * It used to be a bare fixed-position div: no dialog role, no focus management.
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider } from '@mui/material';
import { createAppTheme } from '../../../theme';
import { getPresetById } from '../../../themePresets';
import { ActivityLogModal } from '../ActivityLogModal';
import { expectNoA11yViolations } from '../../../__tests__/a11y-test-utils';

beforeEach(() => {
  Object.defineProperty(window, 'electronAPI', {
    writable: true,
    configurable: true,
    value: {
      activityLog: {
        query: jest.fn().mockResolvedValue({ events: [] }),
        getStats: jest
          .fn()
          .mockResolvedValue({ totalCount: 0, oldestTimestampMs: null, newestTimestampMs: null }),
      },
    },
  });
});

const renderModal = (onClose = jest.fn()) =>
  render(
    <ThemeProvider theme={createAppTheme(getPresetById('light'))}>
      <ActivityLogModal open onClose={onClose} />
    </ThemeProvider>
  );

describe('ActivityLogModal accessibility', () => {
  it('is a labelled modal dialog', async () => {
    renderModal();
    const dialog = await screen.findByRole('dialog', { name: 'Activity Log' });
    expect(dialog).toBeInTheDocument();
    await waitFor(() => {
      expect(window.electronAPI.activityLog.getStats).toHaveBeenCalled();
    });
  });

  it('closes with Escape', async () => {
    const onClose = jest.fn();
    renderModal(onClose);
    const dialog = await screen.findByRole('dialog');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('moves focus into the dialog', async () => {
    renderModal();
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => {
      expect(dialog.contains(document.activeElement)).toBe(true);
    });
  });

  it('has no axe violations', async () => {
    renderModal();
    const dialog = await screen.findByRole('dialog');
    await expectNoA11yViolations(dialog);
  });
});
