/**
 * IPC handlers for encrypting / decrypting a storage space (thin wrappers over SdConversionService).
 */

const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>();
jest.mock('electron', () => ({
  ipcMain: {
    handle: (ch: string, fn: (...args: unknown[]) => Promise<unknown>) => handlers.set(ch, fn),
    removeHandler: (ch: string) => handlers.delete(ch),
  },
}));

const encrypt = jest.fn();
const decrypt = jest.fn();
jest.mock('../../../storage/sd-conversion-service', () => ({
  SdConversionService: jest.fn().mockImplementation(() => ({ encrypt, decrypt })),
}));
const deleteFile = jest.fn();
const unfreeze = jest.fn();
jest.mock('../../../storage/sd-file-system', () => ({
  getSdFileSystem: () => ({ deleteFile, joinPath: (...p: string[]) => p.join('/') }),
  getSdKeyRegistry: () => ({ unfreeze }),
}));
const checkOnce = jest.fn();
jest.mock('../../../sd-migration-monitor', () => ({
  getSdMigrationMonitor: () => ({ checkOnce }),
}));
const rm = jest.fn().mockResolvedValue(undefined);
jest.mock('fs/promises', () => ({ rm: (...args: unknown[]) => rm(...args) }));

import {
  registerSdConvertHandlers,
  unregisterSdConvertHandlers,
} from '../../handlers/sd-convert-handlers';
import { SdOperations } from '../../../storage/sd-operations';
import { setPendingScratchSd } from '../../../sd-scratch-cleanup';

describe('sd convert handlers', () => {
  const broadcast = jest.fn();
  const listProjects = jest.fn().mockResolvedValue([]);
  const getSmartFoldersBySd = jest.fn().mockResolvedValue([]);
  const getAllNotesCount = jest.fn().mockResolvedValue(0);
  const deleteStorageDir = jest.fn().mockResolvedValue(undefined);
  const ctx = {
    database: {
      getStorageDir: jest.fn(async (id: string) => (id === 'a' ? { id: 'a', path: '/old' } : null)),
      getProjectRepository: () => ({ listProjects }),
      getSmartFolderRepository: () => ({ getSmartFoldersBySd }),
      getNoteRepository: () => ({ getAllNotesCount }),
      deleteStorageDir,
    },
    sdKeyService: {},
    onStorageDirCreated: jest.fn(),
    broadcastToAll: broadcast,
  } as never;
  const event = {} as never;

  beforeEach(() => {
    handlers.clear();
    jest.clearAllMocks();
    // clearAllMocks only clears call history, not implementations set via mockResolvedValue
    // (as opposed to mockResolvedValueOnce), so encrypt/decrypt must be reset explicitly or a
    // permanent resolved value configured by one test leaks into every later test.
    encrypt.mockReset();
    decrypt.mockReset();
    listProjects.mockResolvedValue([]);
    getSmartFoldersBySd.mockResolvedValue([]);
    getAllNotesCount.mockResolvedValue(0);
    deleteStorageDir.mockResolvedValue(undefined);
    setPendingScratchSd(null);
    registerSdConvertHandlers(ctx);
  });

  it('registers and unregisters both channels', () => {
    expect([...handlers.keys()].sort()).toEqual([
      'sd:attachEncrypted',
      'sd:createEncrypted',
      'sd:decrypt',
      'sd:encrypt',
      'sd:inspectPath',
      'sd:unfreeze',
    ]);
    unregisterSdConvertHandlers();
    expect(handlers.size).toBe(0);
  });

  it('sd:encrypt forwards options, returns the recovery key and broadcasts the switch-over', async () => {
    encrypt.mockResolvedValue({ newSdId: 'n', recoveryKey: 'RK', keyId: 'k', filesCopied: 3 });
    const res = await handlers.get('sd:encrypt')!(event, {
      sdId: 'a',
      targetPath: '/t',
      name: 'N',
      passphrase: 'p',
    });
    expect(res).toEqual({ newSdId: 'n', recoveryKey: 'RK' });
    expect(encrypt).toHaveBeenCalledWith(expect.objectContaining({ sdId: 'a', passphrase: 'p' }));
    expect(broadcast).toHaveBeenCalledWith('storage_dir.updated', {
      operation: 'create',
      sdId: 'n',
    });
  });

  it('streams progress to renderers', async () => {
    encrypt.mockImplementation(async (o: { onProgress: (p: { filesCopied: number }) => void }) => {
      o.onProgress({ filesCopied: 2 });
      return { newSdId: 'n', recoveryKey: 'RK', keyId: 'k', filesCopied: 2 };
    });
    await handlers.get('sd:encrypt')!(event, {
      sdId: 'a',
      targetPath: '/t',
      name: 'N',
      passphrase: 'p',
    });
    expect(broadcast).toHaveBeenCalledWith('sd:conversionProgress', { sdId: 'a', filesCopied: 2 });
  });

  it('sd:decrypt returns the new id', async () => {
    decrypt.mockResolvedValue({ newSdId: 'n', filesCopied: 1 });
    const res = await handlers.get('sd:decrypt')!(event, {
      sdId: 'a',
      targetPath: '/t',
      name: 'N',
    });
    expect(res).toEqual({ newSdId: 'n' });
  });

  it('propagates conversion errors', async () => {
    decrypt.mockRejectedValue(new Error('locked'));
    await expect(
      handlers.get('sd:decrypt')!(event, { sdId: 'a', targetPath: '/t', name: 'N' })
    ).rejects.toThrow('locked');
    expect(broadcast).not.toHaveBeenCalledWith('storage_dir.updated', expect.anything());
  });

  describe('sd:createEncrypted', () => {
    it('creates the space, returns id + recovery key and announces it', async () => {
      const spy = jest.spyOn(SdOperations.prototype, 'createEncrypted').mockResolvedValue({
        sdId: 'n',
        path: '/p/N',
        recoveryKey: 'RK',
        keyId: 'k',
        mode: 'passwordless',
      });
      const input = { name: 'N', parentPath: '/p', passphrase: 'pp' };
      const res = await handlers.get('sd:createEncrypted')!(event, input);
      expect(res).toEqual({ sdId: 'n', recoveryKey: 'RK' });
      expect(spy).toHaveBeenCalledWith(input);
      expect(broadcast).toHaveBeenCalledWith('storage_dir.updated', {
        operation: 'create',
        sdId: 'n',
      });
      spy.mockRestore();
    });
  });

  describe('sd:attachEncrypted', () => {
    const input = { name: 'N', path: '/p', secret: { passphrase: 'pp' } };

    it('announces the new space when attached', async () => {
      const spy = jest.spyOn(SdOperations.prototype, 'attachEncrypted').mockResolvedValue({
        status: 'attached',
        sdId: 'n',
        keyId: 'k',
        mode: 'passwordless',
      });
      const res = await handlers.get('sd:attachEncrypted')!(event, input);
      expect(res).toMatchObject({ status: 'attached', sdId: 'n' });
      expect(spy).toHaveBeenCalledWith(input);
      expect(broadcast).toHaveBeenCalledWith('storage_dir.updated', {
        operation: 'create',
        sdId: 'n',
      });
      spy.mockRestore();
    });

    it('returns a wrong secret to the caller without announcing anything', async () => {
      const spy = jest
        .spyOn(SdOperations.prototype, 'attachEncrypted')
        .mockResolvedValue({ status: 'wrong-secret' });
      expect(await handlers.get('sd:attachEncrypted')!(event, input)).toEqual({
        status: 'wrong-secret',
      });
      expect(broadcast).not.toHaveBeenCalled();
      spy.mockRestore();
    });

    it('cleans up a still-empty pending scratch SD once attach succeeds', async () => {
      setPendingScratchSd({ sdId: 'scratch-1', path: '/vol/.scratch-123' });
      const spy = jest.spyOn(SdOperations.prototype, 'attachEncrypted').mockResolvedValue({
        status: 'attached',
        sdId: 'n',
        keyId: 'k',
        mode: 'passwordless',
      });
      await handlers.get('sd:attachEncrypted')!(event, input);
      expect(deleteStorageDir).toHaveBeenCalledWith('scratch-1');
      expect(rm).toHaveBeenCalledWith('/vol/.scratch-123', { recursive: true, force: true });
      spy.mockRestore();
    });

    it('leaves a pending scratch SD alone if it is no longer empty', async () => {
      setPendingScratchSd({ sdId: 'scratch-1', path: '/vol/.scratch-123' });
      listProjects.mockResolvedValue([{ id: 'p1' }]);
      const spy = jest.spyOn(SdOperations.prototype, 'attachEncrypted').mockResolvedValue({
        status: 'attached',
        sdId: 'n',
        keyId: 'k',
        mode: 'passwordless',
      });
      await handlers.get('sd:attachEncrypted')!(event, input);
      expect(deleteStorageDir).not.toHaveBeenCalled();
      expect(rm).not.toHaveBeenCalled();
      spy.mockRestore();
    });
  });

  describe('sd:unfreeze', () => {
    it('removes the MIGRATED_TO marker, thaws the SD and refreshes the monitor', async () => {
      await handlers.get('sd:unfreeze')!(event, 'a');
      expect(deleteFile).toHaveBeenCalledWith('/old/MIGRATED_TO');
      expect(unfreeze).toHaveBeenCalledWith('/old');
      expect(checkOnce).toHaveBeenCalled();
    });

    it('rejects unknown storage spaces', async () => {
      await expect(handlers.get('sd:unfreeze')!(event, 'zzz')).rejects.toThrow(/not found/i);
      expect(deleteFile).not.toHaveBeenCalled();
    });

    it('succeeds when the marker is already gone', async () => {
      deleteFile.mockRejectedValueOnce(Object.assign(new Error('nope'), { code: 'ENOENT' }));
      await expect(handlers.get('sd:unfreeze')!(event, 'a')).resolves.toBeUndefined();
      expect(unfreeze).toHaveBeenCalledWith('/old');
    });

    it('propagates other deletion errors and keeps the SD frozen', async () => {
      deleteFile.mockRejectedValueOnce(Object.assign(new Error('EROFS'), { code: 'EROFS' }));
      await expect(handlers.get('sd:unfreeze')!(event, 'a')).rejects.toThrow('EROFS');
      expect(unfreeze).not.toHaveBeenCalled();
    });
  });

  it('fails clearly when the key service is unavailable', async () => {
    handlers.clear();
    registerSdConvertHandlers({ ...(ctx as object), sdKeyService: undefined } as never);
    await expect(
      handlers.get('sd:encrypt')!(event, {
        sdId: 'a',
        targetPath: '/t',
        name: 'N',
        passphrase: 'p',
      })
    ).rejects.toThrow(/not available/i);
  });
});
