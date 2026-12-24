/**
 * SdEncryptionDialog: unlock mode, local password, SD passphrase and key slots of one encrypted SD.
 */

import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { SdEncryptionDialog } from '../SdEncryptionDialog';

const details = (over = {}) => ({
  sdId: 'a',
  name: 'Work',
  locked: false,
  mode: 'password',
  passwordlessAvailable: true,
  slots: [
    { slotId: 'p1', kind: 'passphrase', createdAt: 1 },
    { slotId: 'p2', kind: 'passphrase', createdAt: 2 },
    { slotId: 'r1', kind: 'recovery', createdAt: 3 },
  ],
  ...over,
});

const enc = {
  details: jest.fn(),
  setUnlockMode: jest.fn(),
  changeLocalPassword: jest.fn(),
  changePassphrase: jest.fn(),
  removeSlot: jest.fn(),
};
const api = { sd: { encryption: enc, lock: jest.fn() } };

beforeAll(() => {
  (global as any).window.electronAPI = api;
});

beforeEach(() => {
  jest.clearAllMocks();
  enc.details.mockResolvedValue(details());
});

const open = async () => {
  const onClose = jest.fn();
  render(<SdEncryptionDialog open sd={{ id: 'a', name: 'Work' }} onClose={onClose} />);
  await screen.findByText(/unlock mode/i);
  return { onClose };
};

const type = (label: RegExp | string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};

describe('unlock mode', () => {
  it('switches to passwordless', async () => {
    enc.setUnlockMode.mockResolvedValue({ status: 'changed', mode: 'passwordless' });
    await open();
    fireEvent.click(screen.getByRole('radio', { name: /automatically/i }));
    await waitFor(() => {
      expect(enc.setUnlockMode).toHaveBeenCalledWith('a', 'passwordless');
    });
  });

  it('disables passwordless when the OS keyring is unavailable', async () => {
    enc.details.mockResolvedValue(details({ passwordlessAvailable: false }));
    await open();
    expect(screen.getByRole('radio', { name: /automatically/i })).toBeDisabled();
  });

  it('needs a new local password to switch to password mode', async () => {
    enc.details.mockResolvedValue(details({ mode: 'passwordless' }));
    enc.setUnlockMode.mockResolvedValue({ status: 'changed', mode: 'password' });
    await open();
    fireEvent.click(screen.getByRole('radio', { name: /ask for a password/i }));
    const go = screen.getByRole('button', { name: /use password/i });
    expect(go).toBeDisabled();
    type(/new local password/i, 'short');
    expect(go).toBeDisabled();
    type(/new local password/i, 'hunter2hunter2');
    fireEvent.click(go);
    await waitFor(() => {
      expect(enc.setUnlockMode).toHaveBeenCalledWith('a', 'password', 'hunter2hunter2');
    });
  });
});

describe('local password', () => {
  it('changes it', async () => {
    enc.changeLocalPassword.mockResolvedValue({ status: 'changed' });
    await open();
    type(/current local password/i, 'old');
    type(/^new local password/i, 'brand-new-pw');
    fireEvent.click(screen.getByRole('button', { name: /change local password/i }));
    await waitFor(() => {
      expect(enc.changeLocalPassword).toHaveBeenCalledWith('a', 'old', 'brand-new-pw');
    });
    expect(await screen.findByText(/local password changed/i)).toBeInTheDocument();
  });

  it('needs a new local password of at least 8 characters', async () => {
    await open();
    type(/current local password/i, 'old');
    type(/^new local password/i, 'short');
    expect(screen.getByRole('button', { name: /change local password/i })).toBeDisabled();
  });

  it('reports a wrong current password', async () => {
    enc.changeLocalPassword.mockResolvedValue({ status: 'wrong-secret' });
    await open();
    type(/current local password/i, 'nope');
    type(/^new local password/i, 'brand-new-pw');
    fireEvent.click(screen.getByRole('button', { name: /change local password/i }));
    expect(await screen.findByText(/current local password is wrong/i)).toBeInTheDocument();
  });

  it('is hidden in passwordless mode', async () => {
    enc.details.mockResolvedValue(details({ mode: 'passwordless' }));
    await open();
    expect(screen.queryByLabelText(/current local password/i)).not.toBeInTheDocument();
  });
});

describe('storage passphrase', () => {
  it('warns that changing it does not revoke access already granted', async () => {
    await open();
    expect(screen.getByText(/already unlocked.*keep access|keep access/i)).toBeInTheDocument();
  });

  it('requires 8+ characters that match, then changes it', async () => {
    enc.changePassphrase.mockResolvedValue({ status: 'changed' });
    await open();
    const go = screen.getByRole('button', { name: /change passphrase/i });
    type(/current passphrase/i, 'old passphrase');
    type(/^new passphrase/i, 'short');
    type(/confirm new passphrase/i, 'short');
    expect(go).toBeDisabled();
    type(/^new passphrase/i, 'a longer passphrase');
    type(/confirm new passphrase/i, 'different one!!');
    expect(go).toBeDisabled();
    type(/confirm new passphrase/i, 'a longer passphrase');
    fireEvent.click(go);
    await waitFor(() => {
      expect(enc.changePassphrase).toHaveBeenCalledWith(
        'a',
        'old passphrase',
        'a longer passphrase'
      );
    });
    expect(await screen.findByText(/passphrase changed/i)).toBeInTheDocument();
  });

  it('reports a wrong current passphrase', async () => {
    enc.changePassphrase.mockResolvedValue({ status: 'wrong-secret' });
    await open();
    type(/current passphrase/i, 'old passphrase');
    type(/^new passphrase/i, 'a longer passphrase');
    type(/confirm new passphrase/i, 'a longer passphrase');
    fireEvent.click(screen.getByRole('button', { name: /change passphrase/i }));
    expect(await screen.findByText(/current passphrase is wrong/i)).toBeInTheDocument();
  });
});

describe('key slots', () => {
  it('lists slots and removes an extra passphrase slot', async () => {
    enc.removeSlot.mockResolvedValue({ status: 'removed' });
    await open();
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    fireEvent.click(within(rows[1]!).getByRole('button', { name: /remove/i }));
    await waitFor(() => {
      expect(enc.removeSlot).toHaveBeenCalledWith('a', 'p2');
    });
    expect(enc.details).toHaveBeenCalledTimes(2);
  });

  it('does not offer removal of the recovery key or the only passphrase', async () => {
    enc.details.mockResolvedValue(
      details({
        slots: [
          { slotId: 'p1', kind: 'passphrase', createdAt: 1 },
          { slotId: 'r1', kind: 'recovery', createdAt: 3 },
        ],
      })
    );
    await open();
    expect(screen.queryByRole('button', { name: /^remove/i })).not.toBeInTheDocument();
  });

  it('explains that removing a slot does not revoke an already-unlocked device', async () => {
    await open();
    expect(screen.getByText(/removing a passphrase.*does not/i)).toBeInTheDocument();
  });
});

describe('lock now', () => {
  it('locks the space and closes', async () => {
    api.sd.lock.mockResolvedValue({ status: 'locked' });
    const { onClose } = await open();
    fireEvent.click(screen.getByRole('button', { name: /lock now/i }));
    await waitFor(() => {
      expect(api.sd.lock).toHaveBeenCalledWith('a');
    });
    expect(enc.details).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
  });

  it('is not offered in passwordless mode', async () => {
    enc.details.mockResolvedValue(details({ mode: 'passwordless' }));
    await open();
    expect(screen.queryByRole('button', { name: /lock now/i })).not.toBeInTheDocument();
  });
});
