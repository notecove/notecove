/**
 * Tests for CloudSyncPinner
 *
 * Verifies that the correct shell commands are issued per provider,
 * and that Dropbox/OneDrive return manual-action results without shell calls.
 * child_process.execFile is mocked throughout.
 */

const mockExecFile = jest.fn();

jest.mock('child_process', () => ({
  execFile: mockExecFile,
}));

import { pinSDOffline } from '../cloud-sync-pinner';

const SD_PATH = '/Users/testuser/Library/Mobile Documents/com~apple~CloudDocs/NoteCove';

/** Helper that makes mockExecFile behave like util.promisify(execFile) would resolve */
function setupExecFileSuccess() {
  mockExecFile.mockImplementation(
    (
      _cmd: string,
      _args: string[],
      callback: (err: Error | null, stdout: string, stderr: string) => void
    ) => {
      callback(null, '', '');
    }
  );
}

/** Helper that makes mockExecFile reject with an error */
function setupExecFileFailure(message: string) {
  mockExecFile.mockImplementation(
    (
      _cmd: string,
      _args: string[],
      callback: (err: Error | null, stdout: string, stderr: string) => void
    ) => {
      callback(new Error(message), '', '');
    }
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  setupExecFileSuccess();
});

describe('pinSDOffline', () => {
  describe('iCloud', () => {
    it('calls brctl download then sets com.apple.fileprovider.pinning xattr', async () => {
      const result = await pinSDOffline(SD_PATH, 'icloud');
      expect(result.success).toBe(true);
      expect(result.needsManualAction).toBe(false);

      const calls = mockExecFile.mock.calls;
      // First call: brctl download
      expect(calls[0][0]).toBe('brctl');
      expect(calls[0][1]).toEqual(['download', SD_PATH]);

      // Second call: xattr pin
      expect(calls[1][0]).toBe('xattr');
      expect(calls[1][1]).toEqual(['-w', 'com.apple.fileprovider.pinning', '1', SD_PATH]);
    });

    it('returns success=false if brctl fails but still attempts xattr', async () => {
      let callCount = 0;
      mockExecFile.mockImplementation(
        (
          _cmd: string,
          _args: string[],
          callback: (err: Error | null, stdout: string, stderr: string) => void
        ) => {
          callCount++;
          if (callCount === 1) {
            callback(new Error('brctl failed'), '', '');
          } else {
            callback(null, '', '');
          }
        }
      );

      const result = await pinSDOffline(SD_PATH, 'icloud');
      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
      // xattr should still have been attempted
      const xattrCall = mockExecFile.mock.calls.find((c) => c[0] === 'xattr');
      expect(xattrCall).toBeDefined();
    });

    it('returns success=false if xattr fails', async () => {
      let callCount = 0;
      mockExecFile.mockImplementation(
        (
          _cmd: string,
          _args: string[],
          callback: (err: Error | null, stdout: string, stderr: string) => void
        ) => {
          callCount++;
          if (callCount === 2) {
            callback(new Error('xattr failed'), '', '');
          } else {
            callback(null, '', '');
          }
        }
      );

      const result = await pinSDOffline(SD_PATH, 'icloud');
      expect(result.success).toBe(false);
    });
  });

  describe('Google Drive', () => {
    it('sets com.google.drivefs.pinned xattr', async () => {
      const gdrivePath = '/Users/testuser/Library/CloudStorage/GoogleDrive-user@g.com/NoteCove';
      const result = await pinSDOffline(gdrivePath, 'gdrive');

      expect(result.success).toBe(true);
      expect(result.needsManualAction).toBe(false);

      expect(mockExecFile).toHaveBeenCalledTimes(1);
      const [cmd, args] = mockExecFile.mock.calls[0];
      expect(cmd).toBe('xattr');
      expect(args).toEqual(['-w', 'com.google.drivefs.pinned', '1', gdrivePath]);
    });

    it('returns success=false if xattr fails', async () => {
      setupExecFileFailure('xattr failed');
      const result = await pinSDOffline(SD_PATH, 'gdrive');
      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });
  });

  describe('Dropbox', () => {
    it('returns needsManualAction=true without any shell calls', async () => {
      const dropboxPath = '/Users/testuser/Dropbox/NoteCove';
      const result = await pinSDOffline(dropboxPath, 'dropbox');

      expect(result.needsManualAction).toBe(true);
      expect(result.instructions).toBeDefined();
      expect(typeof result.instructions).toBe('string');
      expect(result.instructions!.length).toBeGreaterThan(0);
      expect(mockExecFile).not.toHaveBeenCalled();
    });
  });

  describe('OneDrive', () => {
    it('returns needsManualAction=true without any shell calls', async () => {
      const onedrivePath = '/Users/testuser/OneDrive/NoteCove';
      const result = await pinSDOffline(onedrivePath, 'onedrive');

      expect(result.needsManualAction).toBe(true);
      expect(result.instructions).toBeDefined();
      expect(typeof result.instructions).toBe('string');
      expect(result.instructions!.length).toBeGreaterThan(0);
      expect(mockExecFile).not.toHaveBeenCalled();
    });
  });
});
