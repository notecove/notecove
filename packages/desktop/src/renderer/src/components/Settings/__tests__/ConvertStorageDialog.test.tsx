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
  },
};

beforeAll(() => {
  (global as any).window.electronAPI = api;
});

beforeEach(() => {
  jest.clearAllMocks();
  api.sd.selectPath.mockResolvedValue('/parent');
  api.sd.onConversionProgress.mockReturnValue(() => undefined);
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
    await waitFor(() => expect(onConverted).toHaveBeenCalledWith('n'));
    expect(api.sd.decrypt).toHaveBeenCalledWith({
      sdId: 'a',
      targetPath: '/parent/Work (decrypted)',
      name: 'Work (decrypted)',
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('needs no passphrase', async () => {
    renderDialog(sd.encrypted);
    expect(screen.queryByLabelText(/passphrase/i)).toBeNull();
  });
});
