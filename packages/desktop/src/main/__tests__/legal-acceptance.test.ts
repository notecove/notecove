/**
 * Tests for legal acceptance startup behaviour.
 *
 * The legal dialog closes itself when the user accepts, briefly leaving zero
 * windows open. On Linux/Windows the window-all-closed handler quits the app
 * unless the startup-transition guard is already on, so the guard must be
 * enabled before the dialog is shown (not after it resolves).
 */

const callOrder: string[] = [];

jest.mock('electron', () => {
  const mockWindow = {
    webContents: {
      on: jest.fn((_evt: string, cb: (e: unknown, channel: string) => void) => {
        callOrder.push('dialog-shown');
        setTimeout(() => {
          callOrder.push('dialog-accepted');
          cb({}, 'legal-accept');
        }, 0);
      }),
    },
    on: jest.fn(),
    close: jest.fn(() => callOrder.push('dialog-closed')),
    loadFile: jest.fn(),
    loadURL: jest.fn(),
  };
  return {
    BrowserWindow: jest.fn(() => mockWindow),
    app: { getAppPath: () => '/app', isPackaged: true },
  };
});

jest.mock('../app-lifecycle', () => ({
  setStartupTransition: jest.fn((value: boolean) => callOrder.push(`transition-${value}`)),
}));

jest.mock('../legal-config', () => ({ logLegal: jest.fn() }));

import { ensureLegalAcceptance } from '../legal-acceptance';
import type { ConfigManager } from '../config/manager';

describe('ensureLegalAcceptance', () => {
  beforeEach(() => {
    callOrder.length = 0;
  });

  it('enables the startup-transition guard before the legal dialog can close', async () => {
    const config: Record<string, unknown> = {};
    const configManager = {
      load: jest.fn().mockResolvedValue(config),
      save: jest.fn().mockResolvedValue(undefined),
    } as unknown as ConfigManager;

    const accepted = await ensureLegalAcceptance(configManager);

    expect(accepted).toBe(true);
    expect(callOrder.indexOf('transition-true')).toBeGreaterThanOrEqual(0);
    expect(callOrder.indexOf('transition-true')).toBeLessThan(callOrder.indexOf('dialog-closed'));
  });

  it('creates the dialog unsandboxed so its chunked preload can load', async () => {
    // The bundler splits shared code into a chunk, so dist-electron/preload/legal-dialog.js
    // does `require("./index.js")`. A sandboxed preload can't require local files, which
    // leaves window.electron undefined and makes Accept/Decline silently do nothing.
    const { BrowserWindow } = await import('electron');
    const configManager = {
      load: jest.fn().mockResolvedValue({}),
      save: jest.fn().mockResolvedValue(undefined),
    } as unknown as ConfigManager;

    await ensureLegalAcceptance(configManager);

    expect(BrowserWindow).toHaveBeenCalledWith(
      expect.objectContaining({
        webPreferences: expect.objectContaining({ sandbox: false }),
      })
    );
  });

  it('does not touch the guard when terms are already accepted', async () => {
    const { getCurrentLegalVersion } = await import('@notecove/shared/constants/legal');
    const configManager = {
      load: jest.fn().mockResolvedValue({ acceptedTermsVersion: getCurrentLegalVersion() }),
      save: jest.fn(),
    } as unknown as ConfigManager;

    await expect(ensureLegalAcceptance(configManager)).resolves.toBe(true);
    expect(callOrder).toEqual([]);
  });
});
