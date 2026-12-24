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
    expect(await chooseReplacementSdFolder(deps())).toEqual({
      folder: '/vol/New',
      scratch: false,
    });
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
    expect(await chooseReplacementSdFolder(d)).toEqual({ folder: '/vol/New', scratch: false });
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
    expect(await chooseReplacementSdFolder(d)).toEqual({ folder: '/vol/New', scratch: false });
    const showMessageBox = d.showMessageBox as jest.Mock;
    const messages = showMessageBox.mock.calls.map((c: unknown[]) => JSON.stringify(c[0]));
    expect(messages.some((m) => m.includes('encrypted'))).toBe(true);
  });

  it('mentions the encrypted copy the user chose and, if they pick a folder, starts next to it', async () => {
    const d = deps({
      suggestions: [{ name: 'Work (encrypted)', path: '/vol/Work (encrypted)' }],
      // With a suggestion, "Choose Folder..." is button index 1 (index 0 is the new shortcut)
      showMessageBox: jest.fn().mockResolvedValue({ response: 1 }),
    });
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

  it('boots straight into a scratch folder when the user picks the encrypted-copy shortcut', async () => {
    const makeScratchFolder = jest.fn().mockResolvedValue('/vol/.scratch-123');
    const d = deps({
      suggestions: [{ name: 'Work (encrypted)', path: '/vol/Work (encrypted)' }],
      // Button index 0 is the new "Use the Encrypted Copy" shortcut
      showMessageBox: jest.fn().mockResolvedValue({ response: 0 }),
      makeScratchFolder,
    });
    expect(await chooseReplacementSdFolder(d)).toEqual({
      folder: '/vol/.scratch-123',
      scratch: true,
    });
    expect(makeScratchFolder).toHaveBeenCalledTimes(1);
    expect(d.showOpenDialog).not.toHaveBeenCalled();
  });

  it('quits on the last button even when the encrypted-copy shortcut is offered', async () => {
    const d = deps({
      suggestions: [{ name: 'Work (encrypted)', path: '/vol/Work (encrypted)' }],
      showMessageBox: jest.fn().mockResolvedValue({ response: 2 }),
    });
    expect(await chooseReplacementSdFolder(d)).toBeNull();
    expect(d.showOpenDialog).not.toHaveBeenCalled();
  });
});
