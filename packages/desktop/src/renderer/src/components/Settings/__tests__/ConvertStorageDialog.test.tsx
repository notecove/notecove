/**
 * ConvertStorageDialog: encrypt a plaintext storage space or decrypt an encrypted one.
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ConvertStorageDialog } from '../ConvertStorageDialog';
import {
  ENCRYPTION_BETA_WARNING,
  ENCRYPTION_BETA_ACK_LABEL,
  ENCRYPTION_BETA_CONVERT_NOTE,
} from '@notecove/shared';

const sd = {
  encrypted: { id: 'a', name: 'Work', path: '/p/work', encrypted: true },
  plain: { id: 'a', name: 'Work', path: '/p/work', encrypted: false },
};

const api = {
  sd: {
    selectPath: jest.fn(),
    encrypt: jest.fn(),
    decrypt: jest.fn(),
    onConversionProgress: jest.fn(() => () => undefined),
    getDefaultBackupLocation: jest.fn(),
    deletePendingSdNow: jest.fn(),
    dismissPendingDeletion: jest.fn(),
  },
  sync: {
    getStatus: jest.fn(),
    onStatusChanged: jest.fn(() => () => undefined),
  },
};

beforeAll(() => {
  (global as any).window.electronAPI = api;
});

beforeEach(() => {
  jest.clearAllMocks();
  api.sd.selectPath.mockResolvedValue('/parent');
  api.sd.onConversionProgress.mockReturnValue(() => undefined);
  api.sd.getDefaultBackupLocation.mockResolvedValue('/mock/downloads');
  api.sd.deletePendingSdNow.mockResolvedValue({ status: 'deleted' });
  api.sd.dismissPendingDeletion.mockResolvedValue(undefined);
  api.sync.getStatus.mockResolvedValue({
    pendingCount: 0,
    isSyncing: false,
    perSd: [
      { sdId: 'n', sdName: 'Work', pendingCount: 0, pendingNoteIds: [], initialSyncComplete: true },
    ],
  });
  api.sync.onStatusChanged.mockReturnValue(() => undefined);
});

const renderDialog = (target: typeof sd.plain, extra = {}) => {
  const onClose = jest.fn();
  const onConverted = jest.fn();
  render(
    <ConvertStorageDialog open sd={target} onClose={onClose} onConverted={onConverted} {...extra} />
  );
  return { onClose, onConverted };
};

const pickLocation = async () => {
  fireEvent.click(screen.getByRole('button', { name: /choose location/i }));
  await screen.findByText(/\/parent\/Work \((en|de)crypted\)/);
};

describe('encrypt beta warning', () => {
  it('warns that encryption is beta and that the original is left untouched', () => {
    renderDialog(sd.plain);
    expect(screen.getByText(ENCRYPTION_BETA_WARNING)).toBeInTheDocument();
    expect(screen.getByText(ENCRYPTION_BETA_CONVERT_NOTE)).toBeInTheDocument();
  });

  it('shows no beta warning when decrypting', () => {
    renderDialog(sd.encrypted);
    expect(screen.queryByText(ENCRYPTION_BETA_WARNING)).toBeNull();
    expect(screen.queryByLabelText(ENCRYPTION_BETA_ACK_LABEL)).toBeNull();
  });
});

describe('encrypt', () => {
  it('requires a location and a matching passphrase before enabling Encrypt', async () => {
    renderDialog(sd.plain);
    const go = screen.getByRole('button', { name: /^encrypt$/i });
    expect(go).toBeDisabled();

    await pickLocation();
    fireEvent.change(screen.getByLabelText(/^passphrase/i), {
      target: { value: 'long enough pass' },
    });
    fireEvent.change(screen.getByLabelText(/confirm passphrase/i), {
      target: { value: 'different' },
    });
    expect(go).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/confirm passphrase/i), {
      target: { value: 'long enough pass' },
    });
    // A valid passphrase alone is not enough: the beta warning must be acknowledged
    expect(go).toBeDisabled();
    fireEvent.click(screen.getByLabelText(ENCRYPTION_BETA_ACK_LABEL));
    expect(go).toBeEnabled();
  });

  it('rejects short passphrases', async () => {
    renderDialog(sd.plain);
    await pickLocation();
    fireEvent.change(screen.getByLabelText(/^passphrase/i), { target: { value: 'short' } });
    fireEvent.change(screen.getByLabelText(/confirm passphrase/i), { target: { value: 'short' } });
    expect(screen.getByRole('button', { name: /^encrypt$/i })).toBeDisabled();
  });

  it('encrypts into <location>/<name> with a distinct default name, then shows the recovery key and only finishes when acknowledged', async () => {
    api.sd.encrypt.mockResolvedValue({ newSdId: 'n', recoveryKey: 'AAAA-BBBB-CCCC' });
    const { onConverted, onClose } = renderDialog(sd.plain);
    await pickLocation();
    fireEvent.change(screen.getByLabelText(/^passphrase/i), {
      target: { value: 'long enough pass' },
    });
    fireEvent.change(screen.getByLabelText(/confirm passphrase/i), {
      target: { value: 'long enough pass' },
    });
    fireEvent.click(screen.getByLabelText(ENCRYPTION_BETA_ACK_LABEL));
    fireEvent.click(screen.getByRole('button', { name: /^encrypt$/i }));

    await screen.findByText('AAAA-BBBB-CCCC');
    expect(api.sd.encrypt).toHaveBeenCalledWith({
      sdId: 'a',
      targetPath: '/parent/Work (encrypted)',
      name: 'Work (encrypted)',
      passphrase: 'long enough pass',
    });
    const done = screen.getByRole('button', { name: /done/i });
    expect(done).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /saved/i }));
    expect(done).toBeEnabled();
    fireEvent.click(done);
    expect(onConverted).not.toHaveBeenCalled();
    await screen.findByRole('button', { name: /not now/i });
    fireEvent.click(screen.getByRole('button', { name: /not now/i }));
    expect(onConverted).toHaveBeenCalledWith('n');
    expect(onClose).toHaveBeenCalled();
  });

  it('copies the recovery key to the clipboard', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    api.sd.encrypt.mockResolvedValue({ newSdId: 'n', recoveryKey: 'AAAA-BBBB-CCCC' });
    renderDialog(sd.plain);
    await pickLocation();
    fireEvent.change(screen.getByLabelText(/^passphrase/i), {
      target: { value: 'long enough pass' },
    });
    fireEvent.change(screen.getByLabelText(/confirm passphrase/i), {
      target: { value: 'long enough pass' },
    });
    fireEvent.click(screen.getByLabelText(ENCRYPTION_BETA_ACK_LABEL));
    fireEvent.click(screen.getByRole('button', { name: /^encrypt$/i }));
    await screen.findByText('AAAA-BBBB-CCCC');

    fireEvent.click(screen.getByRole('button', { name: /copy recovery key/i }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('AAAA-BBBB-CCCC'));
    expect(await screen.findByText(/copied/i)).toBeInTheDocument();
  });

  it('shows an error when the clipboard write fails', async () => {
    const writeText = jest.fn().mockRejectedValue(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    api.sd.encrypt.mockResolvedValue({ newSdId: 'n', recoveryKey: 'AAAA-BBBB-CCCC' });
    renderDialog(sd.plain);
    await pickLocation();
    fireEvent.change(screen.getByLabelText(/^passphrase/i), {
      target: { value: 'long enough pass' },
    });
    fireEvent.change(screen.getByLabelText(/confirm passphrase/i), {
      target: { value: 'long enough pass' },
    });
    fireEvent.click(screen.getByLabelText(ENCRYPTION_BETA_ACK_LABEL));
    fireEvent.click(screen.getByRole('button', { name: /^encrypt$/i }));
    await screen.findByText('AAAA-BBBB-CCCC');

    fireEvent.click(screen.getByRole('button', { name: /copy recovery key/i }));

    expect(await screen.findByText(/could not copy to the clipboard/i)).toBeInTheDocument();
    expect(screen.queryByText(/copied to clipboard/i)).toBeNull();
  });

  it('only breaks the recovery key at the dashes', async () => {
    api.sd.encrypt.mockResolvedValue({ newSdId: 'n', recoveryKey: 'AAAA-BBBB-CCCC' });
    renderDialog(sd.plain);
    await pickLocation();
    fireEvent.change(screen.getByLabelText(/^passphrase/i), {
      target: { value: 'long enough pass' },
    });
    fireEvent.change(screen.getByLabelText(/confirm passphrase/i), {
      target: { value: 'long enough pass' },
    });
    fireEvent.click(screen.getByLabelText(ENCRYPTION_BETA_ACK_LABEL));
    fireEvent.click(screen.getByRole('button', { name: /^encrypt$/i }));
    const key = await screen.findByText('AAAA-BBBB-CCCC');
    expect(key.querySelectorAll('wbr')).toHaveLength(2);
    expect(getComputedStyle(key).overflowWrap).not.toBe('anywhere');
  });

  it('wraps the recovery key instead of overflowing the dialog', async () => {
    api.sd.encrypt.mockResolvedValue({ newSdId: 'n', recoveryKey: 'AAAA-BBBB-CCCC' });
    renderDialog(sd.plain);
    await pickLocation();
    fireEvent.change(screen.getByLabelText(/^passphrase/i), {
      target: { value: 'long enough pass' },
    });
    fireEvent.change(screen.getByLabelText(/confirm passphrase/i), {
      target: { value: 'long enough pass' },
    });
    fireEvent.click(screen.getByLabelText(ENCRYPTION_BETA_ACK_LABEL));
    fireEvent.click(screen.getByRole('button', { name: /^encrypt$/i }));
    const key = await screen.findByText('AAAA-BBBB-CCCC');
    expect(getComputedStyle(key).whiteSpace).toBe('pre-wrap');
  });

  it('shows an error and stays open when encryption fails', async () => {
    api.sd.encrypt.mockRejectedValue(new Error('The new location is not empty'));
    const { onConverted } = renderDialog(sd.plain);
    await pickLocation();
    fireEvent.change(screen.getByLabelText(/^passphrase/i), {
      target: { value: 'long enough pass' },
    });
    fireEvent.change(screen.getByLabelText(/confirm passphrase/i), {
      target: { value: 'long enough pass' },
    });
    fireEvent.click(screen.getByLabelText(ENCRYPTION_BETA_ACK_LABEL));
    fireEvent.click(screen.getByRole('button', { name: /^encrypt$/i }));
    await screen.findByText(/not empty/i);
    expect(onConverted).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /^encrypt$/i })).toBeEnabled();
  });

  it('shows copy progress while working', async () => {
    let finish: (v: unknown) => void = () => undefined;
    api.sd.encrypt.mockReturnValue(new Promise((r) => (finish = r)));
    let push: (d: { sdId: string; filesCopied: number }) => void = () => undefined;
    api.sd.onConversionProgress.mockImplementation(((cb: typeof push) => {
      push = cb;
      return () => undefined;
    }) as never);
    renderDialog(sd.plain);
    await pickLocation();
    fireEvent.change(screen.getByLabelText(/^passphrase/i), {
      target: { value: 'long enough pass' },
    });
    fireEvent.change(screen.getByLabelText(/confirm passphrase/i), {
      target: { value: 'long enough pass' },
    });
    fireEvent.click(screen.getByLabelText(ENCRYPTION_BETA_ACK_LABEL));
    fireEvent.click(screen.getByRole('button', { name: /^encrypt$/i }));
    await waitFor(() => expect(api.sd.onConversionProgress).toHaveBeenCalled());
    push({ sdId: 'a', filesCopied: 7 });
    await screen.findByText(/7 files/i);
    finish({ newSdId: 'n', recoveryKey: 'RK' });
  });
});

describe('decrypt', () => {
  it('warns that the copy will be unprotected and decrypts to the chosen location', async () => {
    api.sd.decrypt.mockResolvedValue({ newSdId: 'n' });
    const { onConverted, onClose } = renderDialog(sd.encrypted);
    expect(screen.getByText(/not be protected/i)).toBeInTheDocument();
    await pickLocation();
    fireEvent.click(screen.getByRole('button', { name: /^decrypt$/i }));
    await screen.findByRole('button', { name: /not now/i });
    expect(onConverted).not.toHaveBeenCalled();
    expect(api.sd.decrypt).toHaveBeenCalledWith({
      sdId: 'a',
      targetPath: '/parent/Work (decrypted)',
      name: 'Work (decrypted)',
    });
    fireEvent.click(screen.getByRole('button', { name: /not now/i }));
    expect(onConverted).toHaveBeenCalledWith('n');
    expect(onClose).toHaveBeenCalled();
  });

  it('needs no passphrase', async () => {
    renderDialog(sd.encrypted);
    expect(screen.queryByLabelText(/passphrase/i)).toBeNull();
  });
});

describe('delete old copy offer', () => {
  const finishEncrypt = async (): Promise<void> => {
    api.sd.encrypt.mockResolvedValue({ newSdId: 'n', recoveryKey: 'AAAA-BBBB-CCCC' });
    renderDialog(sd.plain);
    await pickLocation();
    fireEvent.change(screen.getByLabelText(/^passphrase/i), {
      target: { value: 'long enough pass' },
    });
    fireEvent.change(screen.getByLabelText(/confirm passphrase/i), {
      target: { value: 'long enough pass' },
    });
    fireEvent.click(screen.getByLabelText(ENCRYPTION_BETA_ACK_LABEL));
    fireEvent.click(screen.getByRole('button', { name: /^encrypt$/i }));
    await screen.findByText('AAAA-BBBB-CCCC');
    fireEvent.click(screen.getByRole('checkbox', { name: /saved/i }));
    fireEvent.click(screen.getByRole('button', { name: /done/i }));
    await screen.findByRole('button', { name: /not now/i });
  };

  const finishDecrypt = async (): Promise<{ onConverted: jest.Mock; onClose: jest.Mock }> => {
    api.sd.decrypt.mockResolvedValue({ newSdId: 'n' });
    const { onConverted, onClose } = renderDialog(sd.encrypted);
    await pickLocation();
    fireEvent.click(screen.getByRole('button', { name: /^decrypt$/i }));
    await screen.findByRole('button', { name: /not now/i });
    return { onConverted, onClose };
  };

  it('renders the delete-old-copy step with warning copy after encrypt completes', async () => {
    await finishEncrypt();
    expect(screen.getByRole('button', { name: /not now/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /delete now/i })).toBeInTheDocument();
    expect(screen.getByText(/still on disk/i)).toBeInTheDocument();
  });

  it('renders the delete-old-copy step with warning copy after decrypt completes', async () => {
    await finishDecrypt();
    expect(screen.getByRole('button', { name: /not now/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /delete now/i })).toBeInTheDocument();
    expect(screen.getByText(/still on disk/i)).toBeInTheDocument();
  });

  it('Delete Now opens the folder picker pre-filled with the default location and forwards the chosen destination to the delete-now IPC', async () => {
    const { onConverted, onClose } = await finishDecrypt();
    api.sd.selectPath.mockResolvedValueOnce('/dest/parent');
    await waitFor(() => expect(screen.getByRole('button', { name: /delete now/i })).toBeEnabled());

    fireEvent.click(screen.getByRole('button', { name: /delete now/i }));

    await waitFor(() => expect(api.sd.getDefaultBackupLocation).toHaveBeenCalled());
    await waitFor(() => expect(api.sd.selectPath).toHaveBeenCalledWith('/mock/downloads'));
    await waitFor(() =>
      expect(api.sd.deletePendingSdNow).toHaveBeenCalledWith('a', '/dest/parent')
    );
    await waitFor(() => expect(onConverted).toHaveBeenCalledWith('n'));
    expect(onClose).toHaveBeenCalled();
  });

  it('shows an info message and clears the stale record when the old copy is already gone', async () => {
    const { onConverted, onClose } = await finishDecrypt();
    api.sd.deletePendingSdNow.mockResolvedValue({ status: 'already-gone' });
    await waitFor(() => expect(screen.getByRole('button', { name: /delete now/i })).toBeEnabled());

    fireEvent.click(screen.getByRole('button', { name: /delete now/i }));

    await screen.findByText(/already gone from disk/i);
    expect(api.sd.dismissPendingDeletion).toHaveBeenCalledWith('a');
    expect(onConverted).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /^done$/i }));
    expect(onConverted).toHaveBeenCalledWith('n');
    expect(onClose).toHaveBeenCalled();
  });

  it('canceling the picker leaves the SD untouched', async () => {
    const { onConverted, onClose } = await finishDecrypt();
    api.sd.selectPath.mockResolvedValueOnce(null);
    await waitFor(() => expect(screen.getByRole('button', { name: /delete now/i })).toBeEnabled());

    fireEvent.click(screen.getByRole('button', { name: /delete now/i }));

    await waitFor(() => expect(api.sd.selectPath).toHaveBeenCalledWith('/mock/downloads'));
    expect(api.sd.deletePendingSdNow).not.toHaveBeenCalled();
    expect(onConverted).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /delete now/i })).toBeInTheDocument();
  });

  it('Not Now closes without deleting', async () => {
    const { onConverted, onClose } = await finishDecrypt();

    fireEvent.click(screen.getByRole('button', { name: /not now/i }));

    expect(api.sd.deletePendingSdNow).not.toHaveBeenCalled();
    expect(onConverted).toHaveBeenCalledWith('n');
    expect(onClose).toHaveBeenCalled();
  });

  it('disables Delete Now with an explanatory message when the new SD is not yet caught up', async () => {
    api.sync.getStatus.mockResolvedValue({
      pendingCount: 3,
      isSyncing: true,
      perSd: [
        {
          sdId: 'n',
          sdName: 'Work',
          pendingCount: 3,
          pendingNoteIds: ['x'],
          initialSyncComplete: true,
        },
      ],
    });
    await finishDecrypt();

    await screen.findByText(/fully synced/i);
    expect(screen.getByRole('button', { name: /delete now/i })).toBeDisabled();
  });

  it('disables Delete Now when pendingCount is 0 but the initial sync pass has not completed yet', async () => {
    // A freshly set-up SD reports 0 pending syncs before its first catch-up pass against other
    // instances has actually run — pendingCount alone must not be read as "caught up".
    api.sync.getStatus.mockResolvedValue({
      pendingCount: 0,
      isSyncing: false,
      perSd: [
        {
          sdId: 'n',
          sdName: 'Work',
          pendingCount: 0,
          pendingNoteIds: [],
          initialSyncComplete: false,
        },
      ],
    });
    await finishDecrypt();

    await screen.findByText(/fully synced/i);
    expect(screen.getByRole('button', { name: /delete now/i })).toBeDisabled();
  });
});
