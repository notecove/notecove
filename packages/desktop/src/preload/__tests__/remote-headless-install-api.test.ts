/**
 * Tests for the remote headless install preload API.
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

import { remoteHeadlessInstallApi } from '../api/remote-headless-install-api';

beforeEach(() => {
  jest.clearAllMocks();
});

describe('remoteHeadlessInstallApi', () => {
  it('install invokes remoteHeadlessInstall:install with the request and returns the result', async () => {
    mockInvoke.mockResolvedValue({ success: true });
    const request = { sshHost: 'host.example.com', sshOpts: ['-p', '2222'], profile: 'work' };

    const result = await remoteHeadlessInstallApi.install(request);

    expect(mockInvoke).toHaveBeenCalledWith('remoteHeadlessInstall:install', request);
    expect(result).toEqual({ success: true });
  });

  it('onProgress registers a listener on remoteHeadlessInstall:progress', () => {
    const cb = jest.fn();
    remoteHeadlessInstallApi.onProgress(cb);
    expect(mockOn).toHaveBeenCalledWith('remoteHeadlessInstall:progress', expect.any(Function));
  });

  it('onProgress forwards the payload to the callback', () => {
    const cb = jest.fn();
    remoteHeadlessInstallApi.onProgress(cb);
    const handler = mockOn.mock.calls[0][1] as (event: unknown, data: unknown) => void;

    handler(null, { line: 'Detecting remote platform for host…' });

    expect(cb).toHaveBeenCalledWith({ line: 'Detecting remote platform for host…' });
  });

  it('onProgress returns an unsubscribe function', () => {
    const cb = jest.fn();
    const unsubscribe = remoteHeadlessInstallApi.onProgress(cb);
    unsubscribe();
    expect(mockRemoveListener).toHaveBeenCalledWith(
      'remoteHeadlessInstall:progress',
      expect.any(Function)
    );
  });
});
