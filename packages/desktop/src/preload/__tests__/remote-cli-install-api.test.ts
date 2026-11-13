/**
 * Tests for the remote CLI install preload API.
 */

const mockInvoke = jest.fn();
const mockOn = jest.fn();
const mockRemoveListener = jest.fn();

jest.mock('electron', () => ({
  ipcRenderer: {
    invoke: mockInvoke,
    on: mockOn,
    removeListener: mockRemoveListener,
  },
}));

import { remoteCliInstallApi } from '../api/remote-cli-install-api';

beforeEach(() => {
  jest.clearAllMocks();
});

describe('remoteCliInstallApi', () => {
  it('install invokes remoteCliInstall:install with the request and returns the result', async () => {
    mockInvoke.mockResolvedValue({ success: true });
    const request = { sshHost: 'host.example.com', sshOpts: ['-p', '2222'] };

    const result = await remoteCliInstallApi.install(request);

    expect(mockInvoke).toHaveBeenCalledWith('remoteCliInstall:install', request);
    expect(result).toEqual({ success: true });
  });

  it('onProgress registers a listener on remoteCliInstall:progress', () => {
    const cb = jest.fn();
    remoteCliInstallApi.onProgress(cb);
    expect(mockOn).toHaveBeenCalledWith('remoteCliInstall:progress', expect.any(Function));
  });

  it('onProgress forwards the payload to the callback', () => {
    const cb = jest.fn();
    remoteCliInstallApi.onProgress(cb);
    const handler = mockOn.mock.calls[0][1] as (event: unknown, data: unknown) => void;

    handler(null, { line: 'Checking for existing notecove on host…' });

    expect(cb).toHaveBeenCalledWith({ line: 'Checking for existing notecove on host…' });
  });

  it('onProgress returns an unsubscribe function', () => {
    const cb = jest.fn();
    const unsubscribe = remoteCliInstallApi.onProgress(cb);
    unsubscribe();
    expect(mockRemoveListener).toHaveBeenCalledWith(
      'remoteCliInstall:progress',
      expect.any(Function)
    );
  });
});
