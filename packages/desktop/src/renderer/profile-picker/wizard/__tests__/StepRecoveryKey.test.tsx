import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { StepRecoveryKey } from '../StepRecoveryKey';

describe('StepRecoveryKey', () => {
  it('shows the key and gates Continue on the saved checkbox', () => {
    const onContinue = jest.fn();
    render(<StepRecoveryKey recoveryKey="AAAA-BBBB-CCCC" onContinue={onContinue} />);
    expect(document.body.textContent).toContain('AAAA-BBBB-CCCC');
    const cont = screen.getByText('Continue');
    expect(cont).toBeDisabled();
    fireEvent.click(screen.getByLabelText('I have saved the recovery key'));
    expect(cont).toBeEnabled();
    fireEvent.click(cont);
    expect(onContinue).toHaveBeenCalled();
  });

  it('copies to the clipboard', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<StepRecoveryKey recoveryKey="AAAA-BBBB" onContinue={jest.fn()} />);
    fireEvent.click(screen.getByLabelText('Copy recovery key'));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('AAAA-BBBB');
    });
    expect(await screen.findByText('Copied')).toBeInTheDocument();
  });

  it('reports a clipboard failure', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: jest.fn().mockRejectedValue(new Error('no')) },
      configurable: true,
    });
    render(<StepRecoveryKey recoveryKey="AAAA-BBBB" onContinue={jest.fn()} />);
    fireEvent.click(screen.getByLabelText('Copy recovery key'));
    expect(await screen.findByText(/could not copy/i)).toBeInTheDocument();
  });
});
