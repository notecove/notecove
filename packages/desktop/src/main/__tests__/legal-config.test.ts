/**
 * Tests for legal configuration
 */

import { app } from 'electron';
import { getLegalUrls, logLegal } from '../legal-config';

// Mock Electron app
jest.mock('electron', () => ({
  app: {
    isPackaged: false,
  },
}));

describe('getLegalUrls', () => {
  it('should return localhost URLs in development mode', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (app as any).isPackaged = false;

    const urls = getLegalUrls();

    expect(urls.termsOfService).toBe('http://localhost:5173/termsofservice.html');
    expect(urls.privacyPolicy).toBe('http://localhost:5173/privacypolicy.html');
  });

  it('should return production URLs when packaged', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (app as any).isPackaged = true;

    const urls = getLegalUrls();

    expect(urls.termsOfService).toBe('https://notecove.io/termsofservice.html');
    expect(urls.privacyPolicy).toBe('https://notecove.io/privacypolicy.html');
  });
});

describe('logLegal', () => {
  let consoleLogSpy: jest.SpyInstance;

  beforeEach(() => {
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
  });

  afterEach(() => {
    consoleLogSpy.mockRestore();
  });

  it('should log message without data', () => {
    logLegal('Test message');

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('[Legal'));
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('] Test message'));
  });

  it('should log message with data', () => {
    const testData = { version: '1.0.0' };
    logLegal('Test message with data', testData);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('[Legal'), testData);
    expect(consoleLogSpy).toHaveBeenCalledWith(
      expect.stringContaining('] Test message with data'),
      testData
    );
  });

  it('should include timestamp in log', () => {
    logLegal('Timestamped message');

    const callArgs = consoleLogSpy.mock.calls[0];
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    const logMessage = callArgs[0];

    // Check for ISO timestamp pattern
    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
    expect(logMessage).toMatch(/\[Legal \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
  });
});
