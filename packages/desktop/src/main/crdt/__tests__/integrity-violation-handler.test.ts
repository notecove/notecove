/**
 * @jest-environment node
 *
 * CRDTManagerImpl wires an integrity-violation handler into its delegated managers
 * (folder trees, projects, smart folders) that pops a native dialog to alert the user.
 * Under the headless daemon (ELECTRON_RUN_AS_NODE=1) there is no window to pop a dialog
 * over, and `electron`'s `dialog` export is unavailable in that mode (require('electron')
 * resolves to a path string, not the API) — calling `dialog.showMessageBox` would throw.
 * This exercises `createIntegrityViolationHandler` directly, the way CRDTManagerImpl's
 * constructor uses it, without needing to drive a real violation through the full manager
 * stack (already covered, with directly-injected mock callbacks, by
 * write-ahead-validation.test.ts).
 */

const mockShowMessageBox = jest.fn().mockResolvedValue(undefined);
jest.mock('electron', () => ({ dialog: { showMessageBox: mockShowMessageBox } }));

let mockHeadlessDaemon = false;
jest.mock('../../headless', () => ({ isHeadlessDaemon: () => mockHeadlessDaemon }));

import { createIntegrityViolationHandler } from '../crdt-manager';

describe('createIntegrityViolationHandler', () => {
  beforeEach(() => {
    mockHeadlessDaemon = false;
    jest.clearAllMocks();
  });

  it('shows the native dialog when a window could exist (not headless daemon)', () => {
    const handler = createIntegrityViolationHandler();

    handler('sd-1', 'something went wrong');

    expect(mockShowMessageBox).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'warning',
        detail: expect.stringContaining('something went wrong'),
      })
    );
  });

  it('skips the dialog and logs via console.error under the headless daemon, without throwing', () => {
    mockHeadlessDaemon = true;
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
    try {
      const handler = createIntegrityViolationHandler();

      expect(() => handler('sd-1', 'something went wrong')).not.toThrow();

      expect(mockShowMessageBox).not.toHaveBeenCalled();
      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringMatching(/^\[Headless\].*sd-1/));
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });
});
