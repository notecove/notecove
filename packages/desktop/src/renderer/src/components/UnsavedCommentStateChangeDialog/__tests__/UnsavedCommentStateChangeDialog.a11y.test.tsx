/**
 * This dialog is action-triggered (typing a draft + changing state), not menu-triggered, so
 * it's not covered by the centralized e2e/a11y-audit.spec.ts SURFACES enumeration or the
 * generic dialog test in e2e/a11y-keyboard.spec.ts -- same situation as the existing
 * delete-confirmation dialogs. Component-level axe + a dedicated keyboard test cover it here.
 */

import { useState } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Button } from '@mui/material';
import { UnsavedCommentStateChangeDialog } from '../UnsavedCommentStateChangeDialog';
import { expectNoA11yViolations } from '../../../__tests__/a11y-test-utils';

describe('UnsavedCommentStateChangeDialog accessibility', () => {
  it('has no axe violations', async () => {
    const { container } = render(
      <UnsavedCommentStateChangeDialog open onCancel={jest.fn()} onChangeAnyway={jest.fn()} />
    );
    const cancelButton = await screen.findByRole('button', { name: 'Cancel' });
    await waitFor(() => {
      expect(cancelButton).toHaveFocus();
    });
    await expectNoA11yViolations(container);
  });

  it('is named by its heading', async () => {
    render(
      <UnsavedCommentStateChangeDialog open onCancel={jest.fn()} onChangeAnyway={jest.fn()} />
    );
    const cancelButton = await screen.findByRole('button', { name: 'Cancel' });
    await waitFor(() => {
      expect(cancelButton).toHaveFocus();
    });
    expect(screen.getByRole('dialog', { name: 'Unsaved Comment' })).toBeInTheDocument();
  });

  function Harness(): React.JSX.Element {
    const [open, setOpen] = useState(false);
    return (
      <>
        <Button onClick={() => setOpen(true)}>Open Dialog</Button>
        <UnsavedCommentStateChangeDialog
          open={open}
          onCancel={() => setOpen(false)}
          onChangeAnyway={() => setOpen(false)}
        />
      </>
    );
  }

  it('wraps Tab from the last button back to the first, trapping focus inside', async () => {
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Open Dialog' });
    trigger.focus();
    fireEvent.click(trigger);

    const cancelButton = await screen.findByRole('button', { name: 'Cancel' });
    await waitFor(() => {
      expect(cancelButton).toHaveFocus();
    });

    // jsdom doesn't move focus on a raw Tab keydown the way a real browser does; MUI's
    // FocusTrap instead relies on that native traversal landing on its sentinel node,
    // whose focus handler loops back to the first tabbable element. Focusing the
    // sentinel directly simulates that same browser behavior.
    const sentinelEnd = screen.getByTestId('sentinelEnd');
    fireEvent.focusIn(sentinelEnd);
    await waitFor(() => {
      expect(cancelButton).toHaveFocus();
    });
  });

  it('closes on Escape and returns focus to the trigger that opened it', async () => {
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Open Dialog' });
    // A real click focuses the target first; fireEvent.click alone doesn't, and MUI's
    // Modal needs that to know what to restore focus to on close.
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = await screen.findByRole('dialog', { name: 'Unsaved Comment' });
    fireEvent.keyDown(dialog, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(trigger).toHaveFocus();
    });
  });

  it('closes on Cancel and returns focus to the trigger that opened it', async () => {
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Open Dialog' });
    trigger.focus();
    fireEvent.click(trigger);

    const cancelButton = await screen.findByRole('button', { name: 'Cancel' });
    fireEvent.click(cancelButton);

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(trigger).toHaveFocus();
    });
  });
});
