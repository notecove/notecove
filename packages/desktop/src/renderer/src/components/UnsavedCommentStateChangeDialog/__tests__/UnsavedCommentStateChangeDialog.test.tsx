import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { UnsavedCommentStateChangeDialog } from '../UnsavedCommentStateChangeDialog';

describe('UnsavedCommentStateChangeDialog', () => {
  it('is not rendered when closed', () => {
    render(
      <UnsavedCommentStateChangeDialog
        open={false}
        onCancel={jest.fn()}
        onChangeAnyway={jest.fn()}
      />
    );
    expect(screen.queryByText(/Unsaved Comment/)).not.toBeInTheDocument();
  });

  it('renders the title and explanation when open', async () => {
    render(
      <UnsavedCommentStateChangeDialog open onCancel={jest.fn()} onChangeAnyway={jest.fn()} />
    );
    expect(screen.getByText('Unsaved Comment')).toBeInTheDocument();
    const cancelButton = screen.getByRole('button', { name: 'Cancel' });
    expect(cancelButton).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change State Anyway' })).toBeInTheDocument();

    // The autoFocus'd Cancel button's focus-ripple effect updates state on a later
    // tick; flush it before the test ends so it doesn't warn during a later test.
    await waitFor(() => {
      expect(cancelButton).toHaveFocus();
    });
  });

  it('calls onCancel when Cancel is clicked', async () => {
    const onCancel = jest.fn();
    render(<UnsavedCommentStateChangeDialog open onCancel={onCancel} onChangeAnyway={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(onCancel).toHaveBeenCalledTimes(1);
    });
  });

  it('calls onChangeAnyway when Change State Anyway is clicked', async () => {
    const onChangeAnyway = jest.fn();
    render(
      <UnsavedCommentStateChangeDialog open onCancel={jest.fn()} onChangeAnyway={onChangeAnyway} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Change State Anyway' }));
    await waitFor(() => {
      expect(onChangeAnyway).toHaveBeenCalledTimes(1);
    });
  });
});
