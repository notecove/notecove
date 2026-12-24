/**
 * Splash Window Module Tests
 *
 * Tests for the startup splash BrowserWindow that shows progress
 * during application initialization.
 */

import { BrowserWindow } from 'electron';
import { SplashWindow, SHOW_THRESHOLD_MS } from '../splash-window';
import type { StartupState } from '../startup-stage-tracker';

// Mock Electron
const mockWebContents = {
  send: jest.fn(),
};

const mockBrowserWindowInstance = {
  loadFile: jest.fn().mockResolvedValue(undefined),
  loadURL: jest.fn().mockResolvedValue(undefined),
  show: jest.fn(),
  close: jest.fn(),
  isDestroyed: jest.fn(() => false),
  webContents: mockWebContents,
  on: jest.fn(),
  once: jest.fn(),
};

jest.mock('electron', () => ({
  BrowserWindow: jest.fn(() => mockBrowserWindowInstance),
  screen: {
    getPrimaryDisplay: jest.fn(() => ({
      workAreaSize: { width: 1920, height: 1080 },
    })),
  },
  app: {
    getAppPath: jest.fn(() => '/mock/app'),
  },
}));

describe('SplashWindow', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    mockBrowserWindowInstance.isDestroyed.mockReturnValue(false);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('should create a frameless BrowserWindow sized to 1/3 of display', () => {
    const splash = new SplashWindow('/mock/splash.html');
    splash.create();

    expect(BrowserWindow).toHaveBeenCalledWith(
      expect.objectContaining({
        width: 480, // min(480, 1920/3) = 480
        height: 360, // min(360, 1080/3) = 360
        frame: false,
        resizable: false,
        show: false, // hidden initially for 500ms threshold
        transparent: false,
        alwaysOnTop: true,
      })
    );
  });

  it('should not show window before 500ms threshold', () => {
    const splash = new SplashWindow('/mock/splash.html');
    splash.create();

    // Advance to just under the threshold (500ms on macOS, 100ms elsewhere)
    jest.advanceTimersByTime(SHOW_THRESHOLD_MS - 1);

    expect(mockBrowserWindowInstance.show).not.toHaveBeenCalled();
  });

  it('should show window after 500ms if startup not yet complete', () => {
    const splash = new SplashWindow('/mock/splash.html');
    splash.create();

    // Advance past 500ms
    jest.advanceTimersByTime(501);

    expect(mockBrowserWindowInstance.show).toHaveBeenCalledTimes(1);
  });

  it('should never show window if startup completes before 500ms', () => {
    const splash = new SplashWindow('/mock/splash.html');
    splash.create();

    // Complete before threshold
    splash.close();

    // Advance past threshold
    jest.advanceTimersByTime(600);

    expect(mockBrowserWindowInstance.show).not.toHaveBeenCalled();
  });

  it('should forward stage updates to webContents', () => {
    const splash = new SplashWindow('/mock/splash.html');
    splash.create();

    const state: StartupState = {
      stages: [
        { id: 'profile', label: 'Profile loaded', status: 'done' },
        { id: 'storage', label: 'Storage ready', status: 'active' },
      ],
      complete: false,
    };

    splash.updateStages(state);

    expect(mockWebContents.send).toHaveBeenCalledWith('splash:update', state);
  });

  it('should not send updates after close', () => {
    const splash = new SplashWindow('/mock/splash.html');
    splash.create();
    splash.close();

    const state: StartupState = {
      stages: [],
      complete: true,
    };

    splash.updateStages(state);

    // After close, no updates should be sent
    expect(mockWebContents.send).not.toHaveBeenCalled();
  });

  it('should close the window on close()', () => {
    const splash = new SplashWindow('/mock/splash.html');
    splash.create();

    // Show the window first
    jest.advanceTimersByTime(501);

    splash.close();

    expect(mockBrowserWindowInstance.close).toHaveBeenCalled();
  });

  it('should handle close when window is already destroyed', () => {
    const splash = new SplashWindow('/mock/splash.html');
    splash.create();
    mockBrowserWindowInstance.isDestroyed.mockReturnValue(true);

    // Should not throw
    expect(() => splash.close()).not.toThrow();
    expect(mockBrowserWindowInstance.close).not.toHaveBeenCalled();
  });

  it('should not create window if already created', () => {
    const splash = new SplashWindow('/mock/splash.html');
    splash.create();
    splash.create(); // second call

    expect(BrowserWindow).toHaveBeenCalledTimes(1);
  });

  it('should skip creation in test mode', () => {
    const splash = new SplashWindow('/mock/splash.html', { testMode: true });
    splash.create();

    expect(BrowserWindow).not.toHaveBeenCalled();
  });
});
