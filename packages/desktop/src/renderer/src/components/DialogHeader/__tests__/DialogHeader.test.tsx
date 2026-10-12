/**
 * DialogHeader tests (WCAG 4.1.2, 2.4.6).
 *
 * A dialog's accessible name comes from its title. When the close/refresh buttons live
 * inside the title element the name becomes "Settings close"; the header keeps the heading
 * separate from the actions.
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Dialog, IconButton } from '@mui/material';
import { DialogHeader } from '../DialogHeader';

const renderDialog = (actions?: React.ReactNode) =>
  render(
    <Dialog open aria-labelledby="demo-title">
      <DialogHeader titleId="demo-title" title="Demo" actions={actions} />
    </Dialog>
  );

describe('DialogHeader', () => {
  it('names the dialog from the title only, not from its action buttons', () => {
    renderDialog(<IconButton aria-label="close">x</IconButton>);
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Demo');
  });

  it('renders the title as a level 2 heading', () => {
    renderDialog();
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Demo');
  });

  it('keeps the action buttons outside the heading', () => {
    renderDialog(<IconButton aria-label="close">x</IconButton>);
    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading).not.toContainElement(screen.getByRole('button', { name: 'close' }));
  });

  it('renders an optional leading icon outside the heading', () => {
    render(
      <Dialog open aria-labelledby="demo-title">
        <DialogHeader titleId="demo-title" title="Demo" icon={<span data-testid="icon" />} />
      </Dialog>
    );
    expect(screen.getByRole('heading', { level: 2 })).not.toContainElement(
      screen.getByTestId('icon')
    );
  });
});
