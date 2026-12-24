/**
 * Side-effect module: makes `process.platform` read 'darwin'.
 *
 * Import it BEFORE a module that decides at load time whether it is running on macOS, and import
 * `./restore-platform` right after, so the pin only covers that module's load:
 *
 *   import './helpers/pretend-darwin';
 *   import { thing } from '../macos-only-module';
 *   import './helpers/restore-platform';
 *
 * Static imports are evaluated in source order, so this holds on every host OS.
 */
const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform');

if (realPlatform) {
  (globalThis as { __realPlatformDescriptor?: PropertyDescriptor }).__realPlatformDescriptor =
    realPlatform;
  Object.defineProperty(process, 'platform', { ...realPlatform, value: 'darwin' });
}
