/**
 * Tests for Platform Detection Utilities
 */

import { isElectron, isBrowser } from '../index';
import {
  setWindowElectronAPI,
  clearWindowElectronAPI,
  getWindowProperty,
} from '../../__tests__/test-utils';

describe('Platform Adapter', () => {
  // Store original window.electronAPI
  const originalElectronAPI = getWindowProperty('electronAPI');

  afterEach(() => {
    // Restore original state
    if (originalElectronAPI !== undefined) {
      setWindowElectronAPI(originalElectronAPI);
    } else {
      clearWindowElectronAPI();
    }
  });

  describe('isElectron', () => {
    it('should return true when electronAPI is present', () => {
      setWindowElectronAPI({});

      expect(isElectron()).toBe(true);
    });

    it('should return false when electronAPI is not present', () => {
      clearWindowElectronAPI();

      expect(isElectron()).toBe(false);
    });
  });

  describe('isBrowser', () => {
    it('should return false when electronAPI is present', () => {
      setWindowElectronAPI({});

      expect(isBrowser()).toBe(false);
    });

    it('should return true when electronAPI is not present', () => {
      clearWindowElectronAPI();

      expect(isBrowser()).toBe(true);
    });
  });
});
