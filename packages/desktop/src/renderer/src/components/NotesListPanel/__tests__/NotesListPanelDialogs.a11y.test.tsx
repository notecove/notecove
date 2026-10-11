/**
 * Destructive confirmation dialogs must not put initial focus on the destructive button,
 * so an accidental Enter/Space cannot delete (WCAG 3.3.4 error prevention, good practice).
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { DeleteNoteDialog } from '../NotesListPanelDialogs';

describe('DeleteNoteDialog focus', () => {
  it('does not focus the destructive Delete button on open', () => {
    render(<DeleteNoteDialog open noteCount={0} onCancel={jest.fn()} onConfirm={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Delete' })).not.toHaveFocus();
  });
});
