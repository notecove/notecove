/**
 * Legal Handlers Tests
 *
 * Tests for legal URL and open-external IPC handlers.
 * These handlers use a standalone registration pattern (no HandlerContext).
 */

import { clearHandlerRegistry, invokeHandler } from './test-utils';

// Capture ipcMain.on listeners
const onListeners = new Map<string, (...args: unknown[]) => void>();

/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('electron', () => ({
  ipcMain: {
    ...require('./test-utils').createMockIpcMain(),
    on: jest.fn((channel: string, handler: (...args: unknown[]) => void) => {
      onListeners.set(channel, handler);
    }),
    removeListener: jest.fn(),
  },
  shell: {
    openExternal: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('../../../legal-config', () => ({
  getLegalUrls: jest.fn().mockReturnValue({
    termsOfService: 'https://notecove.io/terms-of-service',
    privacyPolicy: 'https://notecove.io/privacy-policy',
  }),
}));

import { registerLegalHandlers } from '../../handlers/legal-handlers';
import { shell } from 'electron';
import { getLegalUrls } from '../../../legal-config';

describe('Legal Handlers', () => {
  beforeEach(() => {
    onListeners.clear();
    clearHandlerRegistry();
    jest.clearAllMocks();
    registerLegalHandlers();
  });

  afterEach(() => {
    clearHandlerRegistry();
  });

  describe('get-legal-urls', () => {
    it('returns legal URLs from getLegalUrls()', async () => {
      const result = await invokeHandler('get-legal-urls');

      expect(getLegalUrls).toHaveBeenCalled();
      expect(result).toEqual({
        termsOfService: 'https://notecove.io/terms-of-service',
        privacyPolicy: 'https://notecove.io/privacy-policy',
      });
    });
  });

  describe('open-external', () => {
    it('calls shell.openExternal with valid URL string', () => {
      const handler = onListeners.get('open-external');
      expect(handler).toBeDefined();

      handler!({}, 'https://example.com');

      expect(shell.openExternal).toHaveBeenCalledWith('https://example.com');
    });

    it('does not call shell.openExternal when url is empty', () => {
      const handler = onListeners.get('open-external');
      handler!({}, '');

      expect(shell.openExternal).not.toHaveBeenCalled();
    });

    it('does not call shell.openExternal when url is not a string', () => {
      const handler = onListeners.get('open-external');
      handler!({}, 123);

      expect(shell.openExternal).not.toHaveBeenCalled();
    });

    it('does not call shell.openExternal when url is null', () => {
      const handler = onListeners.get('open-external');
      handler!({}, null);

      expect(shell.openExternal).not.toHaveBeenCalled();
    });
  });
});
