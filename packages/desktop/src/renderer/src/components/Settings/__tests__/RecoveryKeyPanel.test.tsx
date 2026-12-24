import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { RecoveryKeyPanel } from '../RecoveryKeyPanel';

const Harness: React.FC = () => {
  const [saved, setSaved] = useState(false);
  return <RecoveryKeyPanel recoveryKey="AAAA-BBBB-CCCC" saved={saved} onSavedChange={setSaved} />;
};

describe('RecoveryKeyPanel', () => {
  it('shows the key and the warning', () => {
    render(<Harness />);
    expect(screen.getByText(/will not be shown again/i)).toBeInTheDocument();
    expect(document.body.textContent).toContain('AAAA-BBBB-CCCC');
  });

  it('copies to the clipboard and confirms', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<Harness />);
    fireEvent.click(screen.getByLabelText('Copy recovery key'));
    expect(writeText).toHaveBeenCalledWith('AAAA-BBBB-CCCC');
    expect(await screen.findByText('Copied to clipboard')).toBeInTheDocument();
  });

  it('reports a clipboard failure', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: jest.fn().mockRejectedValue(new Error('denied')) },
      configurable: true,
    });
    render(<Harness />);
    fireEvent.click(screen.getByLabelText('Copy recovery key'));
    expect(await screen.findByText(/could not copy to the clipboard/i)).toBeInTheDocument();
  });

  it('reports the saved checkbox', async () => {
    render(<Harness />);
    const box = screen.getByLabelText('I have saved the recovery key');
    fireEvent.click(box);
    expect(box).toBeChecked();
  });
});
