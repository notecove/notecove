/**
 * Tests for mainLogger initialization and NOTECOVE_LOG_LEVEL env var support
 */

import { LogLevel } from '@notecove/shared';

describe('mainLogger', () => {
  const originalEnv = process.env['NOTECOVE_LOG_LEVEL'];

  afterEach(() => {
    if (originalEnv !== undefined) {
      process.env['NOTECOVE_LOG_LEVEL'] = originalEnv;
    } else {
      delete process.env['NOTECOVE_LOG_LEVEL'];
    }
    // Clear module cache so logger re-initializes
    jest.resetModules();
  });

  it('should default to info level when NOTECOVE_LOG_LEVEL is not set', async () => {
    delete process.env['NOTECOVE_LOG_LEVEL'];
    const { mainLogger } = await import('../logger.js');
    expect(mainLogger.getLevel()).toBe(LogLevel.Info);
  });

  it('should use debug level when NOTECOVE_LOG_LEVEL=debug', async () => {
    process.env['NOTECOVE_LOG_LEVEL'] = 'debug';
    const { mainLogger } = await import('../logger.js');
    expect(mainLogger.getLevel()).toBe(LogLevel.Debug);
  });

  it('should use warn level when NOTECOVE_LOG_LEVEL=warn', async () => {
    process.env['NOTECOVE_LOG_LEVEL'] = 'warn';
    const { mainLogger } = await import('../logger.js');
    expect(mainLogger.getLevel()).toBe(LogLevel.Warn);
  });

  it('should suppress debug messages at info level', async () => {
    delete process.env['NOTECOVE_LOG_LEVEL'];
    const { mainLogger } = await import('../logger.js');

    const consoleSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    try {
      mainLogger.debug('this should be suppressed');
      expect(consoleSpy).not.toHaveBeenCalled();
    } finally {
      consoleSpy.mockRestore();
    }
  });

  it('should emit debug messages at debug level', async () => {
    process.env['NOTECOVE_LOG_LEVEL'] = 'debug';
    const { mainLogger } = await import('../logger.js');

    const consoleSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    try {
      mainLogger.debug('this should appear');
      expect(consoleSpy).toHaveBeenCalledTimes(1);
    } finally {
      consoleSpy.mockRestore();
    }
  });
});
