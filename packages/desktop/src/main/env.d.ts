/**
 * Vite define() constants injected at build time.
 */

import type { BuildInfo } from './app-ipc-setup';

declare global {
  const __BUILD_INFO__: BuildInfo;
}
