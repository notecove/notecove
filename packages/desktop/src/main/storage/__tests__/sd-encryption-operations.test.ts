/**
 * @jest-environment node
 */
import { SdEncryptionOperations } from '../sd-encryption-operations';
import { SdLockError } from '../sd-lock-operations';

describe('SdEncryptionOperations', () => {
  const rows = [
    { id: 'plain', name: 'Plain', path: '/p', encrypted: false },
    { id: 'pw', name: 'Work', path: '/w', encrypted: true },
  ];
  const keyService = {
    status: jest.fn(),
    listSlots: jest.fn(),
    removeSlot: jest.fn(),
    setUnlockMode: jest.fn(),
    changeLocalPassword: jest.fn(),
    changeSdPassphrase: jest.fn(),
    passwordlessAvailable: jest.fn(() => true),
  };
  const lifecycle = { isLocked: jest.fn(() => false) };
  const make = () =>
    new SdEncryptionOperations({
      keyService,
      lifecycle,
      db: { getAllStorageDirs: () => Promise.resolve(rows) },
    });

  beforeEach(() => jest.clearAllMocks());

  it('details() combines lock state, unlock mode, keyring availability and slots', async () => {
    keyService.status.mockResolvedValue({ mode: 'password', state: 'unlocked' });
    keyService.listSlots.mockResolvedValue([{ slotId: 'a', kind: 'passphrase', createdAt: 1 }]);
    expect(await make().details('pw')).toEqual({
      sdId: 'pw',
      name: 'Work',
      locked: false,
      mode: 'password',
      passwordlessAvailable: true,
      slots: [{ slotId: 'a', kind: 'passphrase', createdAt: 1 }],
    });
    expect(keyService.listSlots).toHaveBeenCalledWith({ id: 'pw', path: '/w' });
  });

  it('removeSlot() passes the outcome through', async () => {
    keyService.removeSlot.mockResolvedValue({ status: 'removed' });
    expect(await make().removeSlot('pw', 's1')).toEqual({ status: 'removed' });
    expect(keyService.removeSlot).toHaveBeenCalledWith({ id: 'pw', path: '/w' }, 's1');
  });

  it('rejects a local password shorter than the minimum', async () => {
    await expect(make().setUnlockMode('pw', 'password', 'short')).rejects.toMatchObject({
      kind: 'invalid',
    });
    await expect(make().changeLocalPassword('pw', 'old', 'short')).rejects.toMatchObject({
      kind: 'invalid',
    });
    expect(keyService.setUnlockMode).not.toHaveBeenCalled();
    expect(keyService.changeLocalPassword).not.toHaveBeenCalled();
  });

  it('does not require a local password when switching to passwordless', async () => {
    keyService.setUnlockMode.mockResolvedValue({ status: 'changed', mode: 'passwordless' });
    await make().setUnlockMode('pw', 'passwordless');
    expect(keyService.setUnlockMode).toHaveBeenCalled();
  });

  it('setUnlockMode() and changeLocalPassword() delegate', async () => {
    keyService.setUnlockMode.mockResolvedValue({ status: 'changed', mode: 'password' });
    expect(await make().setUnlockMode('pw', 'password', 'local-pass-1')).toEqual({
      status: 'changed',
      mode: 'password',
    });
    expect(keyService.setUnlockMode).toHaveBeenCalledWith(
      { id: 'pw', path: '/w' },
      'password',
      'local-pass-1'
    );
    keyService.changeLocalPassword.mockResolvedValue({ status: 'changed' });
    await make().changeLocalPassword('pw', 'old', 'new-local-pw');
    expect(keyService.changeLocalPassword).toHaveBeenCalledWith(
      { id: 'pw', path: '/w' },
      'old',
      'new-local-pw'
    );
  });

  it('changePassphrase() delegates', async () => {
    keyService.changeSdPassphrase.mockResolvedValue({ status: 'changed' });
    expect(await make().changePassphrase('pw', 'old passphrase', 'new passphrase')).toEqual({
      status: 'changed',
    });
  });

  it('changePassphrase() refuses a short new passphrase before touching keys', async () => {
    await expect(make().changePassphrase('pw', 'old passphrase', 'short')).rejects.toMatchObject({
      kind: 'invalid',
    });
    expect(keyService.changeSdPassphrase).not.toHaveBeenCalled();
  });

  it('refuses unknown and unencrypted storage spaces', async () => {
    await expect(make().details('nope')).rejects.toMatchObject({ kind: 'not-found' });
    await expect(make().removeSlot('plain', 's')).rejects.toBeInstanceOf(SdLockError);
    expect(keyService.removeSlot).not.toHaveBeenCalled();
  });
});
