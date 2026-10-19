/**
 * Tests for the prompt shown when no storage directory is left to open (GH #42)
 */

import { chooseReplacementSdFolder } from '../sd-no-storage-prompt';

const info = (over: Partial<{ isSd: boolean; encrypted: boolean }> = {}) =>
  Promise.resolve({ isSd: false, encrypted: false, ...over });

function deps(over: Partial<Parameters<typeof chooseReplacementSdFolder>[0]> = {}) {
  return {
    showMessageBox: jest.fn().mockResolvedValue({ response: 0 }),
    showOpenDialog: jest.fn().mockResolvedValue({ canceled: false, filePaths: ['/vol/New'] }),
    inspect: jest.fn(() => info()),
    ...over,
  };
}

describe('chooseReplacementSdFolder', () => {
  it('returns the folder the user picks', async () => {
    expect(await chooseReplacementSdFolder(deps())).toBe('/vol/New');
  });

  it('returns null when the user quits', async () => {
    const d = deps({ showMessageBox: jest.fn().mockResolvedValue({ response: 1 }) });
    expect(await chooseReplacementSdFolder(d)).toBeNull();
    expect(d.showOpenDialog).not.toHaveBeenCalled();
  });

  it('asks again when the folder picker is cancelled', async () => {
    const d = deps({
      showOpenDialog: jest
        .fn()
        .mockResolvedValueOnce({ canceled: true, filePaths: [] })
        .mockResolvedValueOnce({ canceled: false, filePaths: ['/vol/New'] }),
    });
    expect(await chooseReplacementSdFolder(d)).toBe('/vol/New');
    expect(d.showMessageBox).toHaveBeenCalledTimes(2);
  });

  it('refuses an encrypted storage directory (it needs a passphrase) and asks again', async () => {
    const d = deps({
      showOpenDialog: jest
        .fn()
        .mockResolvedValueOnce({ canceled: false, filePaths: ['/vol/Enc'] })
        .mockResolvedValueOnce({ canceled: false, filePaths: ['/vol/New'] }),
      inspect: jest.fn((p: string) =>
        info(p === '/vol/Enc' ? { isSd: true, encrypted: true } : {})
      ),
    });
    expect(await chooseReplacementSdFolder(d)).toBe('/vol/New');
    const showMessageBox = d.showMessageBox as jest.Mock;
    const messages = showMessageBox.mock.calls.map((c: unknown[]) => JSON.stringify(c[0]));
    expect(messages.some((m) => m.includes('encrypted'))).toBe(true);
  });

  it('mentions the encrypted copy the user chose and starts the picker next to it', async () => {
    const d = deps({ suggestions: [{ name: 'Work (encrypted)', path: '/vol/Work (encrypted)' }] });
    await chooseReplacementSdFolder(d);
    const shown = (d.showMessageBox as jest.Mock).mock.calls[0][0];
    expect(shown.detail).toContain('Work (encrypted)');
    expect(shown.detail).toContain('passphrase');
    expect((d.showOpenDialog as jest.Mock).mock.calls[0][0].defaultPath).toBe('/vol');
  });

  it('has no encrypted-copy wording without a suggestion', async () => {
    const d = deps();
    await chooseReplacementSdFolder(d);
    expect((d.showMessageBox as jest.Mock).mock.calls[0][0].detail).not.toContain('passphrase');
    expect((d.showOpenDialog as jest.Mock).mock.calls[0][0].defaultPath).toBeUndefined();
  });
});
