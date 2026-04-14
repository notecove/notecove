/**
 * OCR Backends Tests
 *
 * Tests platform-fallback selection and binary path resolution.
 * Does NOT test actual OCR output (subprocess/WASM not available in unit tests).
 */

// Mock electron before importing the module under test
jest.mock('electron', () => ({
  app: {
    isPackaged: false,
  },
}));

import { getPlatformOcrFallback } from '../ocr-backends';

describe('getPlatformOcrFallback', () => {
  it('returns a function for darwin', () => {
    const fallback = getPlatformOcrFallback('darwin');
    expect(fallback).toBeInstanceOf(Function);
  });

  it('returns a function for win32', () => {
    const fallback = getPlatformOcrFallback('win32');
    expect(fallback).toBeInstanceOf(Function);
  });

  it('returns a function for linux', () => {
    const fallback = getPlatformOcrFallback('linux');
    expect(fallback).toBeInstanceOf(Function);
  });

  it('returns undefined for unknown platform', () => {
    const fallback = getPlatformOcrFallback('freebsd' as NodeJS.Platform);
    expect(fallback).toBeUndefined();
  });

  it('uses process.platform when no argument is given', () => {
    const fallback = getPlatformOcrFallback();
    // process.platform in test environment should return something
    if (
      process.platform === 'darwin' ||
      process.platform === 'win32' ||
      process.platform === 'linux'
    ) {
      expect(fallback).toBeInstanceOf(Function);
    } else {
      expect(fallback).toBeUndefined();
    }
  });

  it('darwin fallback is a different function from win32/linux fallback', () => {
    const darwinFallback = getPlatformOcrFallback('darwin');
    const win32Fallback = getPlatformOcrFallback('win32');
    expect(darwinFallback).not.toBe(win32Fallback);
  });
});
